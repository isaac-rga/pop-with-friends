import { GHOST_FRESH_MS } from "./race-time.mjs";

// PrinceJS updates at 80 ms. Exchange only the newest observation, even after a request stalls.
const EXCHANGE_MS = 80;
const UNCHANGED_POSE_MS = 320;

export function createGhostExchange(frame, request, indicator, onIntermittent) {
  let raceId;
  let rival;
  let sequence = 0;
  let localRoom;
  let localSample;
  let lastSent;
  let roomStart = Infinity;
  let remoteSample;
  let expiresAt;
  let exchangeTimer;
  let expiryTimer;
  let displayedPose;
  let stopped = false;

  function render() {
    const fresh = !stopped && performance.now() < expiresAt;
    const pose = fresh ? remoteSample?.pose : undefined;
    let status = "";
    if (pose === null) {
      status = `${rival.name} reintentando`;
    } else if (pose && localRoom > 0 && pose.room !== localRoom) {
      status = `${rival.name} · Habitación ${pose.room}`;
    }
    if (indicator.textContent !== status) {
      indicator.textContent = status;
    }
    indicator.hidden = !status;
    const visible = pose && pose.room === localRoom ? pose : null;
    if (displayedPose !== visible) {
      displayedPose = visible;
      frame.dispatchEvent(new CustomEvent("carrera:ghost", { detail: visible }));
    }
    onIntermittent(Boolean(raceId && !stopped && !fresh));
  }

  function expireAt(time) {
    window.clearTimeout(expiryTimer);
    expiresAt = time;
    function expire() {
      const remaining = expiresAt - performance.now();
      if (remaining > 0) {
        expiryTimer = window.setTimeout(expire, Math.ceil(remaining));
      } else {
        render();
      }
    }
    expire();
  }

  frame.addEventListener("carrera:pose", ({ detail: { room, life, pose } }) => {
    if (stopped || !raceId) {
      return;
    }
    localSample = room === null ? undefined : { sequence: ++sequence, life, capturedAt: performance.now(), pose };
    if (room !== localRoom) {
      localRoom = room;
      render();
    }
  });

  async function exchange() {
    const sentAt = performance.now();
    let sample = null;
    if (localSample && Number.isFinite(roomStart) && localSample.sequence !== lastSent?.sequence) {
      const { sequence, life, capturedAt, pose } = localSample;
      const appearance = JSON.stringify([life, pose]);
      if (appearance !== lastSent?.appearance || sentAt - lastSent.at >= UNCHANGED_POSE_MS) {
        sample = { sequence, life, observedMs: Math.max(0, capturedAt - roomStart), pose };
        lastSent = { at: sentAt, sequence, appearance };
      }
    }
    try {
      const reply = await request(raceId, sample);
      const candidate = reply.sample;
      if (!stopped && reply.raceId === raceId) {
        // Elapsed time was sampled before receipt. Keep the closest observed upper
        // bound on when Sala started so observations never become younger in transit.
        roomStart = Math.min(roomStart, performance.now() - reply.elapsedMs);
        if (candidate && candidate.sequence > (remoteSample?.sequence ?? 0) && candidate.life >= (remoteSample?.life ?? 0)) {
          remoteSample = candidate;
          // Count the whole round trip as elapsed, including the time after Sala sampled age.
          expireAt(sentAt + GHOST_FRESH_MS - candidate.ageMs);
          render();
        }
      }
    } catch {
      // Visual silence expires on its own. Sala's separate heartbeat owns the attempt.
    }
    if (!stopped) {
      exchangeTimer = window.setTimeout(exchange, Math.max(0, EXCHANGE_MS - (performance.now() - sentAt)));
    }
  }

  return {
    watch(id, player) {
      if (stopped) {
        return;
      }
      if (player.outcome !== "racing") {
        this.stop();
      } else if (!raceId) {
        raceId = id;
        rival = player;
        expireAt(performance.now() + GHOST_FRESH_MS);
        exchange();
      }
    },
    stop() {
      stopped = true;
      window.clearTimeout(exchangeTimer);
      window.clearTimeout(expiryTimer);
      render();
    }
  };
}
