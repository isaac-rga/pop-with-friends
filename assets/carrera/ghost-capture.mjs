export function createGhostCapture({ legacy = false } = {}) {
  let sequence = 0;
  let latest;

  return {
    record({ room, life, pose }, capturedAt) {
      // An unavailable tick still breaks continuity in the interpolated Ghost.
      if (room !== null || !legacy) {
        sequence++;
      }
      latest = room === null ? undefined : { sequence, life, pose, capturedAt };
    },
    sample(raceStart) {
      if (!latest || !Number.isFinite(raceStart)) {
        return undefined;
      }
      const { sequence, life, pose, capturedAt } = latest;
      const observedMs = capturedAt - raceStart;
      if (!legacy && observedMs < 0) {
        return undefined;
      }
      return { sequence, life, observedMs: Math.max(0, observedMs), pose };
    }
  };
}
