import { GHOST_FRESH_MS } from "./race-time.mjs";

const RETRY_MS = [500, 1000, 2000, 4000, 8000];
const PROTOCOL = "carrera-ghost-v1";

export function createWebSocketGhost({ request, onState, onSample, onReset, onDiagnostics }) {
  let raceId;
  let socket;
  let retryTimer;
  let leaseTimer;
  let watchdog;
  let stopped = false;
  let failures = 0;
  let freshUntil = 0;
  let receivedAt;
  let generation = 0;
  let lastIntervalMs;
  let drops = 0;
  let skipped = 0;

  const state = (phase) => onState(phase);
  function diagnostic(intervalMs) {
    if (intervalMs !== undefined) lastIntervalMs = intervalMs;
    onDiagnostics?.({ intervalMs: lastIntervalMs, drops, skipped });
  }
  function reset() {
    freshUntil = 0;
    receivedAt = undefined;
    onReset();
  }
  function retry(active) {
    if (stopped || active !== generation) return;
    generation++;
    clearTimeout(leaseTimer);
    clearTimeout(watchdog);
    const old = socket;
    socket = undefined;
    if (old?.readyState < WebSocket.CLOSING) old.close();
    reset();
    drops++;
    diagnostic();
    state("fallback");
    retryTimer = setTimeout(connect, RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)]);
  }
  function watchSilence(active) {
    clearTimeout(watchdog);
    watchdog = setTimeout(() => retry(active), freshUntil > 0 ? Math.max(0, freshUntil - performance.now()) : GHOST_FRESH_MS);
  }
  async function connect() {
    if (stopped || !raceId) return;
    const active = ++generation;
    state("connecting");
    try {
      const grant = await request(raceId);
      if (stopped || active !== generation) return;
      const endpoint = new URL(grant.endpoint);
      if (endpoint.protocol !== "wss:" || endpoint.pathname !== "/ghost" || endpoint.search || endpoint.hash ||
          endpoint.username || endpoint.password || grant.raceId !== raceId || grant.level !== 1 || grant.validForMs <= 0) throw new Error();
      const ws = socket = new WebSocket(endpoint, [PROTOCOL, "cap." + grant.capability]);
      watchSilence(active);
      ws.addEventListener("open", () => {
        if (active !== generation || stopped) return;
        state("open");
        void renew(active, ws);
      });
      ws.addEventListener("message", ({ data }) => {
        if (active !== generation || stopped || typeof data !== "string" || data.length > 2300) return;
        try {
          const frame = JSON.parse(data);
          if (frame?.type !== "pose" || Object.keys(frame).length !== 4 || frame.raceId !== raceId || frame.level !== 1) return;
          // Acknowledge delivery even when the client rejects stale or invalid art.
          if (ws.readyState === WebSocket.OPEN && ws.bufferedAmount < 4096 && Number.isSafeInteger(frame.sample?.sequence)) {
            ws.send(JSON.stringify({ type: "received", sequence: frame.sample.sequence }));
          }
          const until = onSample(frame.sample);
          if (!(until > performance.now())) return;
          const now = performance.now();
          const interval = receivedAt === undefined ? undefined : now - receivedAt;
          receivedAt = now;
          freshUntil = until;
          failures = 0;
          diagnostic(interval);
          watchSilence(active);
        } catch {
          retry(active);
        }
      });
      ws.addEventListener("close", () => retry(active));
      ws.addEventListener("error", () => retry(active));
    } catch {
      retry(active);
    }
  }
  async function renew(active, ws) {
    try {
      const grant = await request(raceId);
      if (active !== generation || stopped) return;
      if (ws.readyState !== WebSocket.OPEN || ws.bufferedAmount >= 4096 || grant.raceId !== raceId || grant.level !== 1 ||
          grant.validForMs <= 0) throw new Error();
      ws.send(JSON.stringify({ type: "authorize", capability: grant.capability }));
      leaseTimer = setTimeout(() => void renew(active, ws), 1000);
    } catch {
      retry(active);
    }
  }
  return {
    watch(id) {
      if (stopped || raceId) return;
      raceId = id;
      void connect();
    },
    send(sample) {
      if (stopped || socket?.readyState !== WebSocket.OPEN) return false;
      if (socket.bufferedAmount !== 0) {
        skipped++;
        diagnostic();
        return false;
      }
      try {
        socket.send(JSON.stringify({ type: "pose", raceId, level: 1, sample }));
        return true;
      } catch {
        retry(generation);
        return false;
      }
    },
    hasFreshSample() {
      return !stopped && socket?.readyState === WebSocket.OPEN && performance.now() < freshUntil;
    },
    stop() {
      if (stopped) return;
      stopped = true;
      generation++;
      clearTimeout(retryTimer);
      clearTimeout(leaseTimer);
      clearTimeout(watchdog);
      const old = socket;
      socket = undefined;
      if (old?.readyState < WebSocket.CLOSING) old.close();
      reset();
      state("fallback");
    },
    optOut() { this.stop(); }
  };
}
