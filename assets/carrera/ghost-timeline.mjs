import { advancesGhostSample, validGhostSample } from "./ghost-sample.mjs";

const PLAYBACK_DELAY_MS = 160;
const BUFFER_SIZE = 4;
const MAX_STEP_MS = 120;

function continuous(previous, next) {
  const start = previous.pose;
  const end = next.pose;
  // Each sample is one 80 ms world update. A skipped update can hide a
  // turn or a Habitación transition even if the two endpoints look similar.
  return start && end && previous.life === next.life && start.room === end.room &&
    start.face === end.face && next.sequence === previous.sequence + 1 &&
    next.observedMs - previous.observedMs <= MAX_STEP_MS &&
    Math.abs(end.x - start.x) <= 40 && Math.abs(end.y - start.y) <= 48;
}

export function createGhostTimeline(raceId) {
  let previousSample;
  let transport = "https";
  let directClosed = false;
  const samples = [];
  let drawnAt = -Infinity;
  let resumeAfter = -Infinity;

  function showLatest(latest = samples.at(-1)) {
    samples.length = 0;
    if (latest) {
      samples.push(latest);
    }
    drawnAt = latest?.observedMs ?? -Infinity;
  }

  return {
    get usingDirect() {
      return transport === "direct";
    },
    // The adapter authenticates the race and verifies room and frame against the loaded art.
    accept(id, sample, receivedAt, expiresAt, source = "https") {
      if ((source === "direct" ? directClosed : transport === "direct") ||
        id !== raceId || !validGhostSample(sample) ||
        !Number.isFinite(expiresAt) || expiresAt <= receivedAt ||
        !advancesGhostSample(previousSample, sample)) {
        return false;
      }
      const latest = samples.at(-1);
      const continues = source === transport && latest?.expiresAt > receivedAt &&
        latest.observedMs > resumeAfter && continuous(latest, sample);
      transport = source;
      previousSample = { ...sample, expiresAt };
      if (continues) {
        samples.push(previousSample);
        if (samples.length > BUFFER_SIZE) {
          samples.shift();
        }
      } else {
        showLatest(previousSample);
      }
      return true;
    },
    fallbackToHttps() {
      directClosed = true;
      transport = "https";
      samples.length = 0;
      showLatest();
    },
    resetPath(elapsedMs = -Infinity) {
      resumeAfter = Math.max(resumeAfter, elapsedMs, previousSample?.observedMs ?? -Infinity);
      showLatest();
    },
    poseAt(elapsedMs, now, room, canTraverse) {
      const latest = samples.at(-1);
      if (!latest?.pose || now >= latest.expiresAt || latest.pose.room !== room) {
        return null;
      }
      const target = Math.max(drawnAt, elapsedMs - PLAYBACK_DELAY_MS);
      const nextIndex = samples.findIndex(({ observedMs }) => observedMs >= target);
      const next = samples[nextIndex];
      if (next?.observedMs === target && now < next.expiresAt) {
        drawnAt = target;
        return next.pose;
      }
      const previous = samples[nextIndex - 1];
      if (!next || !previous || previous.expiresAt <= now || next.expiresAt <= now || !canTraverse(previous.pose, next.pose)) {
        showLatest();
        return latest.pose;
      }
      drawnAt = target;
      const progress = (target - previous.observedMs) / (next.observedMs - previous.observedMs);
      return {
        ...previous.pose,
        x: previous.pose.x + (next.pose.x - previous.pose.x) * progress,
        y: previous.pose.y + (next.pose.y - previous.pose.y) * progress
      };
    }
  };
}
