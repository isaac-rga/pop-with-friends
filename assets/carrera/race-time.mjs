export function roundMarkToTenths(ms) {
  return Math.round(ms / 100);
}

export function formatRaceTime(tenths) {
  const minutes = String(Math.floor(tenths / 600)).padStart(2, "0");
  const seconds = String(Math.floor(tenths / 10) % 60).padStart(2, "0");
  return `${minutes}:${seconds},${tenths % 10}`;
}
