export function validGhostSample(sample) {
  const positiveInteger = (value) => Number.isSafeInteger(value) && value > 0;
  if (!sample || Object.keys(sample).length !== 4 ||
    !positiveInteger(sample.sequence) || !positiveInteger(sample.life) ||
    !Number.isFinite(sample.observedMs) || sample.observedMs < 0) {
    return false;
  }
  const { pose } = sample;
  if (pose === null) {
    return true;
  }
  if (!pose || Object.keys(pose).length !== (Object.hasOwn(pose, "crop") ? 6 : 5)) {
    return false;
  }
  const { crop } = pose;
  const validCrop = crop === undefined || (Array.isArray(crop) && crop.length === 4 && crop[0] === 0 &&
    (crop[1] === 3 || crop[1] === 7) &&
    crop.slice(2).every((size) => Number.isFinite(size) && size > 0 && size <= 128));
  return validCrop && positiveInteger(pose.room) &&
    Number.isFinite(pose.x) && pose.x >= -320 && pose.x <= 640 &&
    Number.isFinite(pose.y) && pose.y >= -189 && pose.y <= 378 &&
    (pose.face === -1 || pose.face === 1) &&
    typeof pose.frame === "string" && /^kid-\d+r?$/.test(pose.frame);
}

export function advancesGhostSample(previous, sample, allowEqualTimestamp = false) {
  if (!previous) {
    return true;
  }
  const advancesTime = sample.observedMs > previous.observedMs ||
    (allowEqualTimestamp && sample.observedMs === previous.observedMs);
  const advancesLife = sample.life > previous.life || (sample.life === previous.life &&
    (previous.pose !== null || sample.pose === null));
  return sample.sequence > previous.sequence && advancesTime && advancesLife;
}
