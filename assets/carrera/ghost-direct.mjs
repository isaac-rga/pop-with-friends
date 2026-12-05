import { GHOST_FRESH_MS } from "./race-time.mjs";
import { createDirectIdentity, decodeDirectBytes } from "./rtc-crypto.mjs";

const PROTOCOL = "carrera-signal-v1";
const CHANNEL = "carrera-ghost";
const STUN = "stun:stun.cloudflare.com:3478";
const POLL_MS = 1000;
const FRESH_MS = 4000;
const SIGNAL_MS = 15000;
const MESSAGE_BYTES = 1024;
const SIGNAL_FRAME_BYTES = 12 * 1024;
const messageEncoder = new TextEncoder();
const scopedId = (id) => typeof id === "string" && /^[A-Za-z0-9_-]{22}$/.test(id);

function validatePermission({ capability, context, endpoint }, race, revision, role, publicKey) {
  const url = new URL(endpoint);
  if (url.protocol !== "wss:" || url.href !== url.origin + "/signal" || typeof capability !== "string" ||
      capability.length > 2048 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{86}$/.test(capability)) throw new Error();
  // The HTTPS response is authenticated by the same origin that issued the
  // credential. Match the opaque relay scope to the authority's key context.
  const claims = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(decodeDirectBytes(capability.split(".")[0])));
  const { site, room, attempt, epoch, exp, seats } = context;
  if (site !== window.location.origin || !scopedId(room) || !scopedId(attempt) || context.race !== race ||
      context.revision !== revision || !Number.isSafeInteger(exp) ||
      typeof epoch !== "string" || !/^[0-9a-f-]{36}$/.test(epoch) || claims.v !== 1 ||
      claims.aud !== "carrera-cloudflare-relay-v1" || claims.kind !== "join" || claims.role !== role ||
      claims.room !== room || claims.race !== race || claims.attempt !== attempt || claims.epoch !== epoch ||
      claims.exp !== exp || claims.revision !== revision || claims.seat !== seats[role]?.id ||
      seats[role]?.publicKey !== publicKey || !scopedId(seats.host?.id) || !scopedId(seats.guest?.id) ||
      seats.host.id === seats.guest.id) throw new Error();
}

function startedNow() {
  return { monotonic: performance.now(), wall: Date.now() };
}

function remaining({ started, duration }) {
  return duration - Math.max(performance.now() - started.monotonic, Date.now() - started.wall);
}

async function gatherDescription(peer, type, signal) {
  const description = type === "offer" ? await peer.createOffer() : await peer.createAnswer();
  signal.throwIfAborted();
  await peer.setLocalDescription(description);
  signal.throwIfAborted();
  if (peer.iceGatheringState !== "complete") {
    await new Promise((resolve, reject) => {
      function cleanup() {
        peer.removeEventListener("icegatheringstatechange", check);
        signal.removeEventListener("abort", cancel);
      }
      function check() {
        if (peer.iceGatheringState === "complete") {
          cleanup();
          resolve();
        }
      }
      function cancel() {
        cleanup();
        reject(signal.reason);
      }
      peer.addEventListener("icegatheringstatechange", check);
      signal.addEventListener("abort", cancel, { once: true });
      check();
    });
  }
  signal.throwIfAborted();
  return peer.localDescription.sdp;
}

export function createDirectGhost({ role, request, onState, onSample }) {
  let session;
  let terminal = false;

  function stop(notify = true) {
    const active = session;
    if (!active) return;
    terminal = true;
    session = undefined;
    active.abort.abort();
    active.identity = undefined;
    clearTimeout(active.pollTimer);
    clearTimeout(active.deadlineTimer);
    active.socket?.close();
    active.peer?.close();
    active.channel?.close();
    if (notify) request("consent", { raceId: active.raceId, enabled: false }, { keepalive: true }).catch(() => {});
    onState("fallback");
  }

  function verify(active, signaling = false) {
    if (session !== active) return false;
    if (document.visibilityState !== "visible" ||
        (active.lease && remaining(active.lease) <= 0) ||
        (active.authorityConnected && active.channel?.readyState !== "open") ||
        (!active.authorityConnected && remaining(active.setupLimit) <= 0) ||
        (signaling && (!active.signalLimit || remaining(active.signalLimit) <= 0)) ||
        (active.poseLimit && remaining(active.poseLimit) <= 0)) {
      stop();
      return false;
    }
    return true;
  }

  function check(active, signaling = false) {
    if (!verify(active, signaling)) throw new Error();
  }

  function scheduleExpiry(active) {
    clearTimeout(active.deadlineTimer);
    const limits = [active.lease, active.poseLimit, active.authorityConnected ? null : active.setupLimit].filter(Boolean);
    active.deadlineTimer = setTimeout(() => {
      if (verify(active)) scheduleExpiry(active);
    }, Math.max(0, Math.ceil(Math.min(...limits.map(remaining)))));
  }

  function acceptLease(active, reply, started) {
    if (!["signaling", "connected"].includes(reply.state) ||
        (active.authorityConnected && reply.state !== "connected") ||
        !Number.isFinite(reply.validForMs) || reply.validForMs <= 0 || reply.validForMs > FRESH_MS) throw new Error();
    active.lease = { started, duration: reply.validForMs };
    check(active);
    if (reply.state === "connected") {
      if (!active.declared || active.channel?.readyState !== "open") throw new Error();
      if (!active.authorityConnected) {
        active.authorityConnected = true;
        active.poseLimit = { started: startedNow(), duration: GHOST_FRESH_MS };
        onState("open");
      }
    }
    scheduleExpiry(active);
  }

  function attachChannel(active, channel) {
    if (!verify(active) || active.channel || channel.label !== CHANNEL || channel.ordered || channel.maxRetransmits !== 0) {
      channel.close();
      if (session === active) stop();
      return;
    }
    active.channel = channel;
    const options = { signal: active.abort.signal };
    for (const event of ["error", "close"]) channel.addEventListener(event, () => stop(), options);
    channel.addEventListener("message", ({ data }) => {
      if (!verify(active) || !active.authorityConnected || typeof data !== "string" || data.length > MESSAGE_BYTES ||
          messageEncoder.encode(data).length > MESSAGE_BYTES) return;
      let message;
      try {
        message = JSON.parse(data);
      } catch {
        return;
      }
      if (message?.raceId !== active.raceId || message.room !== active.context.room ||
          message.attemptId !== active.context.attempt || Object.keys(message).length !== 4) return;
      const validUntil = onSample(message.sample);
      if (Number.isFinite(validUntil)) {
        const now = startedNow();
        active.poseLimit = { started: now, duration: Math.min(GHOST_FRESH_MS, validUntil - now.monotonic) };
        scheduleExpiry(active);
      }
    }, options);
  }

  function maybeDeclare(active) {
    if (!verify(active) || active.declared || !active.signaled || active.channel?.readyState !== "open") return;
    // Queue the declaration behind the single in-flight authority request.
    clearTimeout(active.pollTimer);
    if (!active.polling) void poll(active, "connected");
  }

  function createPeer(active) {
    const peer = new RTCPeerConnection({ iceServers: [{ urls: STUN }] });
    active.peer = peer;
    const options = { signal: active.abort.signal };
    const disconnected = () => {
      if (["disconnected", "failed", "closed"].includes(peer.connectionState) ||
          ["disconnected", "failed", "closed"].includes(peer.iceConnectionState)) stop();
    };
    peer.addEventListener("connectionstatechange", disconnected, options);
    peer.addEventListener("iceconnectionstatechange", disconnected, options);
    peer.addEventListener("datachannel", ({ channel }) => {
      attachChannel(active, channel);
      if (active.channel !== channel) return;
      if (channel.readyState === "open") maybeDeclare(active);
      else channel.addEventListener("open", () => maybeDeclare(active), options);
    }, options);
    if (role === "host") {
      const channel = peer.createDataChannel(CHANNEL, { ordered: false, maxRetransmits: 0 });
      attachChannel(active, channel);
      channel.addEventListener("open", () => maybeDeclare(active), options);
    }
    return peer;
  }

  function startRelay(active, { endpoint, capability }, cipher) {
    check(active, true);
    const socket = new WebSocket(endpoint, [PROTOCOL, "cap." + capability]);
    active.socket = socket;
    const options = { signal: active.abort.signal };
    let pending = Promise.resolve();
    let ready = false;
    let received = false;

    function send(frame) {
      check(active, true);
      socket.send(JSON.stringify(frame));
    }

    async function describe(peer, type) {
      const sdp = await gatherDescription(peer, type, active.abort.signal);
      check(active, true);
      send({ type, ciphertext: await cipher.seal(sdp) });
    }

    async function receive(data) {
      check(active, true);
      if (typeof data !== "string" || data.length > SIGNAL_FRAME_BYTES) throw new Error();
      const frame = JSON.parse(data);
      if (frame?.type === "ready" && Object.keys(frame).length === 1 && !ready && socket.protocol === PROTOCOL) {
        ready = true;
        const peer = createPeer(active);
        if (role === "host") await describe(peer, "offer");
        return;
      }
      const type = role === "host" ? "answer" : "offer";
      if (!ready || received || frame?.type !== type || Object.keys(frame).length !== 2) throw new Error();
      const sdp = await cipher.open(frame.ciphertext);
      check(active, true);
      await active.peer.setRemoteDescription({ type, sdp });
      check(active, true);
      if (role === "guest") await describe(active.peer, "answer");
      received = true;
      send({ type: "received" });
    }

    socket.addEventListener("message", ({ data }) => {
      pending = pending.then(() => receive(data)).catch(() => stop());
    }, options);
    socket.addEventListener("error", () => stop(), options);
    socket.addEventListener("close", ({ code, reason }) => {
      if (!verify(active)) return;
      if (code !== 1000 || reason !== "complete" || !received || !verify(active, true)) {
        stop();
        return;
      }
      active.socket = undefined;
      active.signaled = true;
      cipher = undefined;
      maybeDeclare(active);
    }, options);
  }

  async function ask(active, action, fields = {}) {
    check(active);
    const started = startedNow();
    const reply = await request(action, { raceId: active.raceId, ...fields }, { signal: active.abort.signal });
    check(active);
    if (remaining({ started, duration: FRESH_MS }) <= 0 || reply.state === "closed") throw new Error();
    return { reply, started };
  }

  async function getPermission(active) {
    const { reply, started } = await ask(active, "permission");
    validatePermission(reply, active.raceId, active.revision, role, active.identity.publicKey);
    if (!Number.isFinite(reply.signalForMs) || reply.signalForMs <= 0 || reply.signalForMs > SIGNAL_MS) throw new Error();
    active.setupLimit = active.signalLimit = { started, duration: reply.signalForMs };
    if (reply.state !== "signaling") throw new Error();
    acceptLease(active, reply, started);
    const { room, attempt } = reply.context;
    active.context = { room, attempt };
    const cipher = await active.identity.signaling(reply.context, role);
    active.identity = undefined;
    startRelay(active, reply, cipher);
  }

  async function poll(active, action) {
    if (!verify(active)) return;
    active.polling = true;
    try {
      const began = performance.now();
      const attempt = active.context?.attempt;
      let fields = attempt ? { attemptId: attempt } : {};
      if (action === "register") fields = { publicKey: active.identity.publicKey };
      if (action === "connected") active.declared = true;
      const { reply, started } = await ask(active, action, fields);
      if (attempt) {
        acceptLease(active, reply, started);
      } else if ((role === "host" && reply.state === "waiting" && reply.ready === true) ||
                 (role === "guest" && reply.state === "signaling")) {
        await getPermission(active);
      } else if (!["waiting", "arming"].includes(reply.state)) {
        throw new Error();
      }
      if (verify(active)) {
        const next = !active.declared && active.signaled && active.channel?.readyState === "open" ? "connected" : "status";
        const delay = next === "connected" ? 0 : Math.max(0, POLL_MS - (performance.now() - began));
        active.pollTimer = setTimeout(() => void poll(active, next), delay);
      }
    } catch {
      if (session === active) stop();
    } finally {
      active.polling = false;
    }
  }

  async function start(active) {
    try {
      active.identity = await createDirectIdentity();
      if (verify(active)) void poll(active, "register");
    } catch {
      if (session === active) stop();
    }
  }

  return {
    watch(raceId, revision) {
      if (terminal) return;
      if (session) {
        if (session.raceId !== raceId || session.revision !== revision) stop();
        return;
      }
      if (!window.isSecureContext || !globalThis.RTCPeerConnection || !globalThis.crypto?.subtle) {
        terminal = true;
        return;
      }
      const active = { raceId, revision, abort: new AbortController(), setupLimit: { started: startedNow(), duration: SIGNAL_MS } };
      session = active;
      if (!verify(active)) return;
      const options = { signal: active.abort.signal };
      document.addEventListener("visibilitychange", () => verify(active), options);
      document.addEventListener("freeze", () => stop(), options);
      window.addEventListener("offline", () => stop(), options);
      onState("connecting");
      scheduleExpiry(active);
      void start(active);
    },
    send(sample) {
      const active = session;
      if (!active || !verify(active) || !active.authorityConnected || active.channel?.readyState !== "open" ||
          active.channel.bufferedAmount !== 0) return false;
      const data = JSON.stringify({ raceId: active.raceId, room: active.context.room, attemptId: active.context.attempt, sample });
      if (data.length > MESSAGE_BYTES) return false;
      try {
        active.channel.send(data);
        return true;
      } catch {
        stop();
        return false;
      }
    },
    isOpen() {
      return Boolean(session?.authorityConnected && verify(session));
    },
    optOut() {
      terminal = true;
      stop(false);
      request("opt-out", {}, { keepalive: true }).catch(() => {});
    },
    stop
  };
}
