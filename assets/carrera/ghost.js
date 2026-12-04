import { GHOST_FRESH_MS } from "./race-time.mjs";
import { createGhostCapture } from "./ghost-capture.mjs";
import { createGhostTimeline } from "./ghost-timeline.mjs";

// PrinceJS updates at 80 ms. Exchange only the newest observation, even after a request stalls.
const EXCHANGE_MS = 80;
const UNCHANGED_POSE_MS = 320;

export function createGhostExchange(frame, request, indicator, onIntermittent) {
  let raceId;
  let rival;
  let localRoom;
  let localPresence;
  let capture;
  let lastSent;
  let latestRoomStart = Infinity;
  let earliestRoomStart = -Infinity;
  let pendingLocalCut;
  let remoteSample;
  let expiresAt;
  let exchangeTimer;
  let expiryTimer;
  let displayedPose;
  let timeline;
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
    if (timeline) {
      if (!fresh) {
        timeline.resetPath();
      }
    } else {
      const visible = pose && pose.room === localRoom ? pose : null;
      if (displayedPose !== visible) {
        displayedPose = visible;
        frame.dispatchEvent(new CustomEvent("carrera:ghost", { detail: visible }));
      }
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
    const capturedAt = performance.now();
    capture.record({ room, life, pose }, capturedAt);
    const alive = pose !== null;
    if (timeline && (room !== localRoom || life !== localPresence?.life || alive !== localPresence?.alive)) {
      localPresence = { life, alive };
      if (Number.isFinite(earliestRoomStart)) {
        timeline.resetPath(capturedAt - earliestRoomStart);
      } else {
        pendingLocalCut = capturedAt;
        timeline.resetPath();
      }
    }
    if (room !== localRoom) {
      localRoom = room;
      render();
    }
  });

  async function exchange() {
    const sentAt = performance.now();
    let sample = null;
    const observation = capture.sample(latestRoomStart);
    if (observation && observation.sequence !== lastSent?.sequence) {
      const { sequence, life, pose } = observation;
      const appearance = JSON.stringify([life, pose]);
      if (appearance !== lastSent?.appearance || sentAt - lastSent.at >= UNCHANGED_POSE_MS) {
        sample = observation;
        lastSent = { at: sentAt, sequence, appearance };
      }
    }
    try {
      const reply = await request(raceId, sample);
      const candidate = reply.sample;
      if (!stopped && reply.raceId === raceId && Number.isFinite(reply.elapsedMs) && reply.elapsedMs >= 0) {
        const receivedAt = performance.now();
        // Elapsed time was sampled before receipt. Keep the closest observed upper
        // bound on when Sala started so observations never become younger in transit.
        latestRoomStart = Math.min(latestRoomStart, receivedAt - reply.elapsedMs);
        if (timeline) {
          // An in-flight observation can predate reentry. Use the earliest possible
          // departure to exclude captures that may have happened before the cut.
          earliestRoomStart = Math.max(earliestRoomStart, sentAt - reply.elapsedMs);
          if (pendingLocalCut !== undefined) {
            timeline.resetPath(pendingLocalCut - earliestRoomStart);
            pendingLocalCut = undefined;
          }
        }
        if (candidate) {
          const { ageMs, ...observation } = candidate;
          // Count the whole round trip as elapsed, including the time after Sala sampled age.
          const freshUntil = sentAt + GHOST_FRESH_MS - ageMs;
          const accepted = timeline
            ? ageMs >= 0 && ageMs === reply.elapsedMs - observation.observedMs &&
              timeline.accept(reply.raceId, observation, receivedAt, freshUntil)
            : candidate.sequence > (remoteSample?.sequence ?? 0) && candidate.life >= (remoteSample?.life ?? 0);
          if (accepted) {
            remoteSample = candidate;
            expireAt(freshUntil);
            render();
          }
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
    watch(id, player, interpolate) {
      if (stopped) {
        return;
      }
      if (player.outcome !== "racing") {
        this.stop();
      } else if (!raceId) {
        raceId = id;
        rival = player;
        capture = createGhostCapture({ legacy: !interpolate });
        if (interpolate) {
          timeline = createGhostTimeline(raceId);
          frame.dispatchEvent(new CustomEvent("carrera:ghost-sampler", {
            detail: (canTraverse) => {
              const now = performance.now();
              return !stopped && localPresence?.alive
                ? timeline.poseAt(now - latestRoomStart, now, localRoom, canTraverse) : null;
            }
          }));
        }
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
