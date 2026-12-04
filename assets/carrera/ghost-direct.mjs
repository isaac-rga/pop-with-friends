import { GHOST_FRESH_MS } from "./race-time.mjs";

const CHANNEL = "carrera-ghost";
const MESSAGE_LIMIT = 1024;
const POLL_MS = 250;
const CONNECT_MS = 8000;

async function gatherSdp(peer, description, signal) {
  await peer.setLocalDescription(description);
  signal.throwIfAborted();
  if (peer.iceGatheringState !== "complete") {
    await new Promise((resolve, reject) => {
      function cleanup() {
        peer.removeEventListener("icegatheringstatechange", ready);
        signal.removeEventListener("abort", cancel);
      }
      function ready() {
        if (peer.iceGatheringState === "complete") {
          cleanup();
          resolve();
        }
      }
      function cancel() {
        cleanup();
        reject(signal.reason);
      }
      peer.addEventListener("icegatheringstatechange", ready);
      signal.addEventListener("abort", cancel, { once: true });
    });
  }
  signal.throwIfAborted();
  return peer.localDescription.sdp;
}

export function createDirectGhost({ role, request, onConnecting, onSample, onFallback }) {
  let raceId;
  let enabled = false;
  let stopped = false;
  let session;
  let fellBack = false;

  function end() {
    const active = session;
    if (!active) {
      return;
    }
    session = undefined;
    active.abort.abort();
    clearTimeout(active.pollTimer);
    clearTimeout(active.openTimer);
    clearTimeout(active.silenceTimer);
    active.channel?.close();
    active.peer?.close();
    if (active.attemptId) {
      request("close", { raceId, attemptId: active.attemptId }, { keepalive: true }).catch(() => {});
    }
  }

  function fallback(active) {
    if (session === active) {
      fellBack = true;
      end();
      onFallback();
    }
  }

  function silenceAt(active, expiresAt) {
    clearTimeout(active.silenceTimer);
    active.silenceTimer = setTimeout(() => fallback(active), Math.max(0, Math.ceil(expiresAt - performance.now())));
  }

  function attachChannel(active, channel) {
    if (session !== active) {
      channel.close();
      return;
    }
    if (active.channel || channel.label !== CHANNEL || channel.ordered || channel.maxRetransmits !== 0) {
      channel.close();
      fallback(active);
      return;
    }
    active.channel = channel;
    function opened() {
      clearTimeout(active.openTimer);
      silenceAt(active, performance.now() + GHOST_FRESH_MS);
    }
    if (channel.readyState === "open") {
      opened();
    } else {
      channel.addEventListener("open", opened, { once: true, signal: active.abort.signal });
    }
    for (const event of ["close", "error"]) {
      channel.addEventListener(event, () => fallback(active), { signal: active.abort.signal });
    }
    channel.addEventListener("message", ({ data }) => {
      if (typeof data !== "string" || data.length > MESSAGE_LIMIT) {
        return;
      }
      let envelope;
      try {
        envelope = JSON.parse(data);
      } catch {
        return;
      }
      if (envelope?.raceId === raceId && Object.keys(envelope).length === 2) {
        const expiry = onSample(envelope.sample);
        if (Number.isFinite(expiry)) {
          silenceAt(active, expiry);
        }
      }
    }, { signal: active.abort.signal });
  }

  async function signal(active, action, details = {}) {
    active.abort.signal.throwIfAborted();
    const reply = await request(action, { raceId, attemptId: active.attemptId, ...details });
    active.abort.signal.throwIfAborted();
    if (reply.closed) {
      fallback(active);
      active.abort.signal.throwIfAborted();
    }
    return reply;
  }

  async function describe(active, action) {
    const { peer } = active;
    const description = action === "offer" ? await peer.createOffer() : await peer.createAnswer();
    active.abort.signal.throwIfAborted();
    const sdp = await gatherSdp(peer, description, active.abort.signal);
    await signal(active, action, { sdp });
  }

  async function connect(active) {
    onConnecting();
    active.openTimer = setTimeout(() => fallback(active), CONNECT_MS);
    const peer = new RTCPeerConnection({ iceServers: [] });
    active.peer = peer;
    peer.addEventListener("connectionstatechange", () => {
      if (["disconnected", "failed", "closed"].includes(peer.connectionState)) {
        fallback(active);
      }
    }, { signal: active.abort.signal });
    peer.addEventListener("datachannel", ({ channel }) => {
      attachChannel(active, channel);
    }, { signal: active.abort.signal });
    if (role === "host") {
      attachChannel(active, peer.createDataChannel(CHANNEL, { ordered: false, maxRetransmits: 0 }));
      await describe(active, "offer");
    }
  }

  async function poll(active) {
    try {
      const { attemptId, description } = await signal(active, "poll");
      if (!active.attemptId && attemptId) {
        active.attemptId = attemptId;
        await connect(active);
      } else if (description) {
        await active.peer.setRemoteDescription(description);
        await signal(active, "ack");
        if (description.type === "offer") {
          await describe(active, "answer");
        }
      }
    } catch {
      if (active.attemptId) {
        fallback(active);
      }
    }
    if (session === active) {
      active.pollTimer = setTimeout(() => poll(active), POLL_MS);
    }
  }

  function start() {
    if (raceId && enabled && !session && !fellBack && !stopped) {
      session = { abort: new AbortController(), attemptId: null };
      poll(session);
    }
  }

  return {
    get sending() {
      return session?.channel?.readyState === "open";
    },
    watch(id) {
      raceId = id;
      start();
    },
    allow(accepted) {
      enabled = accepted;
      if (enabled) {
        start();
      } else if (session?.attemptId) {
        fallback(session);
      } else {
        end();
      }
    },
    send(sample) {
      const active = session;
      const channel = active?.channel;
      if (channel?.readyState !== "open" || channel.bufferedAmount !== 0) {
        return false;
      }
      const data = JSON.stringify({ raceId, sample });
      if (data.length > MESSAGE_LIMIT) {
        return false;
      }
      try {
        channel.send(data);
        return true;
      } catch {
        fallback(active);
        return false;
      }
    },
    stop() {
      stopped = true;
      end();
    }
  };
}
