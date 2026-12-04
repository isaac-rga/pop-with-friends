import { RACE_LIMIT_MS } from "../assets/carrera/race-time.mjs";
import { RoomError, randomToken } from "../shared/rooms.mjs";

const DIRECT_FRESH_MS = 4000;
const DIRECT_SIGNAL_MS = 15000;
const DIRECT_ARM_MS = 1500;

function directConflict() {
  return new RoomError(409, "direct_unavailable", "La conexión directa no está disponible.");
}

function directRaceActive(room, now) {
  return room.started && !room.closed && !room.timedOut && now < room.deadline + RACE_LIMIT_MS &&
    room.members.length === 2 && room.members.every((member) => member.connected && member.markMs === undefined);
}

function directConsentUntil(room) {
  return Math.min(...room.members.map((member) => member.directConsent?.until ?? 0), room.deadline + RACE_LIMIT_MS);
}

function closeDirect(room) {
  room.direct = { phase: "closed" };
  for (const member of room.members) {
    delete member.directConsent;
  }
}

// Reconcile before renewal and after each room mutation. Once an attempt exists,
// neither a renewed heartbeat nor a relay response can recover a terminal state.
export function reconcileDirect(room, now, enabled) {
  const attempt = room.direct;
  if (attempt?.phase === "closed") return;
  const eligible = enabled && directRaceActive(room, now);
  if (attempt && (!eligible || directConsentUntil(room) <= now ||
      (attempt.phase === "arming" && attempt.armUntil <= now) ||
      (attempt.phase === "signaling" && attempt.scope.exp <= now))) {
    closeDirect(room);
    return;
  }
  for (const member of room.members) {
    if (member.directConsent && (!eligible || member.directConsent.until <= now)) {
      delete member.directConsent;
    }
  }
}

function directStatus(room, member, now) {
  const attempt = room.direct;
  if (!attempt) return { state: "waiting" };
  if ((attempt.phase === "signaling" || attempt.phase === "connected") && member.directConsent?.issued) {
    const until = Math.min(directConsentUntil(room), attempt.phase === "signaling" ? attempt.scope.exp : Infinity);
    return { state: attempt.phase, validForMs: until - now };
  }
  return { state: attempt.phase };
}

function claimDirectPermission(room, member) {
  if (member.directConsent.issued) throw directConflict();
  member.directConsent.issued = true;
  return {
    scope: room.direct.scope,
    epoch: room.direct.epoch,
    role: member.role,
    seat: member.directConsent.id,
    revision: room.revision
  };
}

export function transitionDirect(room, member, now, action, { raceId, enabled, attempted, epoch }) {
  if (!member) {
    throw new RoomError(401, "not_a_member", "El asiento ya no está disponible.");
  }
  if (room.trialRoom !== true) {
    throw new RoomError(404, "not_found", "Ruta no disponible.");
  }
  if (!room.trialGuestClaimed || !room.started || raceId !== room.raceId) throw directConflict();

  if (action === "consent" && enabled === false) {
    closeDirect(room);
    return { state: "closed" };
  }
  const attempt = room.direct;
  if (attempt?.phase === "closed" && action === "status") return { state: "closed" };
  if (!directRaceActive(room, now) || attempt?.phase === "closed") throw directConflict();

  if (action === "consent") {
    member.directConsent ??= { id: randomToken(16) };
    member.directConsent.until = now + DIRECT_FRESH_MS;
    return directStatus(room, member, now);
  }
  if (action === "status") {
    if (member.directConsent) member.directConsent.until = now + DIRECT_FRESH_MS;
    return directStatus(room, member, now);
  }
  if (action === "connected") {
    if (!member.directConsent?.issued || (attempt?.phase !== "signaling" && attempt?.phase !== "connected")) {
      throw directConflict();
    }
    member.directConsent.until = now + DIRECT_FRESH_MS;
    member.directConsent.connected = true;
    if (room.members.every((seat) => seat.directConsent?.connected)) {
      attempt.phase = "connected";
      delete attempt.epoch;
    }
    return directStatus(room, member, now);
  }

  if (action === "cancel-attempt") {
    if (attempt?.scope.attempt !== attempted) throw directConflict();
    closeDirect(room);
    return { state: "closed" };
  }
  if (action === "arm-result") {
    if (attempt?.phase !== "arming" || attempt.scope.attempt !== attempted) throw directConflict();
    attempt.phase = "signaling";
    attempt.epoch = epoch;
    delete attempt.armUntil;
    return claimDirectPermission(room, member);
  }
  if (action === "permission-check") {
    if (attempt?.phase !== "signaling" || attempt.scope.attempt !== attempted || !member.directConsent?.issued) {
      throw directConflict();
    }
    return directStatus(room, member, now);
  }
  if (directConsentUntil(room) <= now || (attempt && attempt.phase !== "signaling")) throw directConflict();
  if (attempt) return claimDirectPermission(room, member);

  const scope = {
    room: randomToken(16), race: room.raceId, attempt: randomToken(16),
    exp: Math.min(now + DIRECT_SIGNAL_MS, room.deadline + RACE_LIMIT_MS)
  };
  if (scope.exp <= now + DIRECT_ARM_MS) throw directConflict();
  const armUntil = Math.min(now + DIRECT_ARM_MS, directConsentUntil(room));
  room.direct = { phase: "arming", scope, armUntil };
  const seats = Object.fromEntries(room.members.map(({ role, directConsent }) =>
    [role, { id: directConsent.id, revision: room.revision }]));
  return { arm: { scope, seats, armUntil } };
}
