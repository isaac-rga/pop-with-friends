import { advancesGhostSample, validGhostSample } from "./ghost-sample.mjs";
import { GHOST_FRESH_MS } from "./race-time.mjs";
import { createGhostCapture } from "./ghost-capture.mjs";
import { createGhostTimeline } from "./ghost-timeline.mjs";

// PrinceJS updates at 80 ms. Exchange only the newest observation, even after a request stalls.
const EXCHANGE_MS = 80;
const UNCHANGED_POSE_MS = 320;

export function createGhostExchange(frame, request, indicator, onIntermittent, { direct, onDirectDrawn, relay, onTransportDrawn } = {}) {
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
  let relayTimer;
  let expiryTimer;
  let displayedPose;
  let timeline;
  let stopped = false;
  let useDirect = false;
  let validPose;
  let relayTimeline;
  let relaySample;
  let renderSource;
  let newestSample;
  let boundarySequence = 0;
  let previousSource;

  function observeSample(sample) {
    if (!advancesGhostSample(newestSample, sample)) return;
    if (newestSample && (newestSample.life !== sample.life ||
        newestSample.pose?.room !== sample.pose?.room || Boolean(newestSample.pose) !== Boolean(sample.pose))) {
      boundarySequence = sample.sequence;
      timeline?.resetPath();
      relayTimeline?.resetPath();
    }
    newestSample = sample;
  }

  if (direct || relay) {
    frame.addEventListener("carrera:loaded", ({ detail }) => { validPose = detail; }, { once: true });
  }

  function render() {
    const relayFresh = relay?.hasFreshSample() && relaySample?.sequence >= boundarySequence;
    const fresh = !stopped && (relayFresh || performance.now() < expiresAt);
    const pose = fresh ? (relayFresh ? relaySample.pose : remoteSample?.pose) : undefined;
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
        relayTimeline?.resetPath();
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
        relayTimeline?.resetPath(capturedAt - earliestRoomStart);
      } else {
        pendingLocalCut = capturedAt;
        timeline.resetPath();
        relayTimeline?.resetPath();
      }
    }
    if (room !== localRoom) {
      localRoom = room;
      render();
    }
  });

  function observeClock(id, elapsedMs, sentAt, receivedAt) {
    if (stopped || id !== raceId || !Number.isFinite(elapsedMs) || elapsedMs < 0) return;
    // A trusted HTTPS reply bounds the true common departure.
    latestRoomStart = Math.min(latestRoomStart, receivedAt - elapsedMs);
    if (timeline) {
      earliestRoomStart = Math.max(earliestRoomStart, sentAt - elapsedMs);
      if (pendingLocalCut !== undefined) {
        timeline.resetPath(pendingLocalCut - earliestRoomStart);
        relayTimeline?.resetPath(pendingLocalCut - earliestRoomStart);
        pendingLocalCut = undefined;
      }
    }
    return true;
  }

  async function exchange() {
    const sentAt = performance.now();
    let sample = null;
    const observation = capture.sample(latestRoomStart);
    if (observation && observation.sequence !== lastSent?.sequence) {
      const { sequence, life, pose } = observation;
      const appearance = JSON.stringify([life, pose]);
      if (appearance !== lastSent?.appearance || sentAt - lastSent.at >= UNCHANGED_POSE_MS) {
        sample = observation;
        if (!useDirect || direct.send(sample)) lastSent = { at: sentAt, sequence, appearance };
      }
    }
    try {
      if (!useDirect) {
        const reply = await request(raceId, sample);
        const receivedAt = performance.now();
        const validClock = observeClock(reply.raceId, reply.elapsedMs, sentAt, receivedAt);
        const candidate = validClock && !useDirect ? reply.sample : null;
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
            if (relay) observeSample(candidate);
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
          if (relay) {
            relayTimeline = createGhostTimeline(raceId);
            frame.dispatchEvent(new CustomEvent("carrera:ghost-draw-reporter", {
              detail: (visible) => onTransportDrawn?.(visible ? renderSource : null)
            }));
          }
          frame.dispatchEvent(new CustomEvent("carrera:ghost-sampler", {
            detail: (canTraverse) => {
              const now = performance.now();
              const useRelay = relay?.hasFreshSample() && relaySample?.sequence >= boundarySequence;
              renderSource = useRelay ? "WSS" : "HTTPS";
              const selected = useRelay ? relayTimeline : timeline;
              const sample = useRelay ? relaySample : remoteSample;
              if (relay && renderSource !== previousSource) {
                selected.resetPath(now - earliestRoomStart);
                previousSource = renderSource;
              }
              return !stopped && (!useDirect || direct.isOpen()) && localPresence?.alive &&
                  (!relay || (sample && sample.sequence >= boundarySequence))
                ? selected.poseAt(now - latestRoomStart, now, localRoom, canTraverse) : null;
            }
          }));
        }
        expireAt(performance.now() + GHOST_FRESH_MS);
        exchange();
        if (relay) {
          relayTimer = window.setInterval(() => {
            const sample = capture.sample(latestRoomStart);
            if (sample) relay.send(sample);
          }, EXCHANGE_MS);
        }
      }
    },
    observeClock(id, elapsed, sentAt) {
      observeClock(id, elapsed, sentAt, performance.now());
    },
    useDirect(enabled) {
      if (enabled === useDirect || !timeline || stopped) return;
      useDirect = enabled;
      timeline = createGhostTimeline(raceId);
      remoteSample = undefined;
      lastSent = undefined;
      frame.dispatchEvent(new CustomEvent("carrera:ghost-draw-reporter", { detail: enabled ? onDirectDrawn : null }));
      expireAt(performance.now() + GHOST_FRESH_MS);
      render();
    },
    resetRelay() {
      if (raceId && !stopped) relayTimeline = createGhostTimeline(raceId);
      relaySample = undefined;
      render();
    },
    receiveRelay(sample) {
      const now = performance.now();
      if (!relayTimeline || stopped || !validGhostSample(sample) ||
          (sample.pose && !validPose?.(sample.pose)) || sample.observedMs > now - earliestRoomStart ||
          !advancesGhostSample(relaySample, sample) ||
          (newestSample && sample.sequence < newestSample.sequence)) return undefined;
      const freshUntil = earliestRoomStart + sample.observedMs + GHOST_FRESH_MS;
      if (!relayTimeline.accept(raceId, sample, now, freshUntil)) return undefined;
      relaySample = sample;
      observeSample(sample);
      return freshUntil;
    },
    receiveDirect(sample) {
      const now = performance.now();
      if (!useDirect || stopped || !validGhostSample(sample) ||
          (sample.pose && !validPose?.(sample.pose)) || sample.observedMs > now - earliestRoomStart) return undefined;
      const freshUntil = earliestRoomStart + sample.observedMs + GHOST_FRESH_MS;
      if (!timeline.accept(raceId, sample, now, freshUntil)) return undefined;
      remoteSample = sample;
      expireAt(freshUntil);
      render();
      return freshUntil;
    },
    stop() {
      stopped = true;
      window.clearTimeout(exchangeTimer);
      window.clearInterval(relayTimer);
      window.clearTimeout(expiryTimer);
      onTransportDrawn?.(null);
      render();
    }
  };
}
