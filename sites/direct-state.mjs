import { RACE_LIMIT_MS } from "../assets/carrera/race-time.mjs";
import { RoomError, raceConnectionExpiresAt, randomToken } from "../shared/rooms.mjs";

const DIRECT_FRESH_MS = 4000;
const DIRECT_SIGNAL_MS = 15000;
const DIRECT_ARM_MS = 1500;

function directConflict() {
  return new RoomError(409, "direct_unavailable", "La conexión directa no está disponible.");
}

function directRaceActive(room, { now, expiresAt }) {
  return room.started && !room.closed && !room.timedOut && now < directRoomUntil(room, expiresAt) &&
    room.members.length === 2 && room.members.every((member) => member.connected && member.markMs === undefined);
}

function directRoomUntil(room, expiresAt) {
  return Math.min(expiresAt, room.deadline + RACE_LIMIT_MS,
    ...room.members.map((member) => raceConnectionExpiresAt(member.availableUntil)));
}

function directConsentUntil(room, expiresAt) {
  return Math.min(directRoomUntil(room, expiresAt),
    ...room.members.map((member) => member.directConsent?.until ?? 0));
}

function directAttemptUntil(room, expiresAt) {
  const { phase, scope, armUntil } = room.direct;
  const phaseUntil = phase === "arming" ? armUntil : phase === "signaling" ? scope.exp : Infinity;
  return Math.min(directConsentUntil(room, expiresAt), phaseUntil);
}

function closeDirect(room) {
  room.direct = { phase: "closed" };
  for (const member of room.members) {
    delete member.directConsent;
  }
}

// Reconcile before renewal and after each room mutation. Once an attempt exists,
// neither a renewed heartbeat nor a relay response can recover a terminal state.
export function reconcileDirect(room, clock, enabled) {
  const { now, expiresAt } = clock;
  const attempt = room.direct;
  if (attempt?.phase === "closed") return;
  const eligible = enabled && directRaceActive(room, clock);
  if (attempt && (!eligible || directAttemptUntil(room, expiresAt) <= now)) {
    closeDirect(room);
    return;
  }
  for (const member of room.members) {
    if (member.directConsent && (!eligible || member.directConsent.until <= now)) {
      delete member.directConsent;
    }
  }
}

function directStatus(room, member, expiresAt) {
  const attempt = room.direct;
  if (!attempt) return { state: "waiting" };
  if ((attempt.phase === "signaling" || attempt.phase === "connected") && member.directConsent?.issued) {
    return { state: attempt.phase, validUntil: directAttemptUntil(room, expiresAt) };
  }
  return { state: attempt.phase };
}

export function directResponse({ state, validUntil }, now) {
  if (validUntil === undefined) return { state };
  if (validUntil <= now) throw directConflict();
  return { state, validForMs: Math.min(DIRECT_FRESH_MS, validUntil - now) };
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

export function transitionDirect(room, member, clock, action, { raceId, enabled, attemptId, epoch }, write) {
  const { now, expiresAt } = clock;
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
  if (!directRaceActive(room, clock) || attempt?.phase === "closed") throw directConflict();

  if (action === "cancel-attempt") {
    if (attempt?.scope.attempt !== attemptId) throw directConflict();
    closeDirect(room);
    return { state: "closed" };
  }
  // Guard the write against the previous lease, before any renewal extends it.
  if (attempt) write.before = directAttemptUntil(room, expiresAt);
  if (action === "consent" || action === "status") {
    if (member.directConsent) write.before = Math.min(write.before ?? Infinity, member.directConsent.until);
  }

  if (action === "consent") {
    member.directConsent ??= { id: randomToken(16) };
    member.directConsent.until = now + DIRECT_FRESH_MS;
    write.before ??= member.directConsent.until;
    return directStatus(room, member, expiresAt);
  }
  if (action === "status") {
    if (member.directConsent) member.directConsent.until = now + DIRECT_FRESH_MS;
    return directStatus(room, member, expiresAt);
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
    return directStatus(room, member, expiresAt);
  }
  if (action === "arm-result") {
    if (attempt?.phase !== "arming" || attempt.scope.attempt !== attemptId) throw directConflict();
    attempt.phase = "signaling";
    attempt.epoch = epoch;
    delete attempt.armUntil;
    return claimDirectPermission(room, member);
  }
  if (action === "permission-check") {
    if (attempt?.phase !== "signaling" || attempt.scope.attempt !== attemptId || !member.directConsent?.issued) {
      throw directConflict();
    }
    return directStatus(room, member, expiresAt);
  }
  if (action !== "permission" || directConsentUntil(room, expiresAt) <= now ||
      (attempt && attempt.phase !== "signaling")) throw directConflict();
  if (attempt) return claimDirectPermission(room, member);

  const scope = {
    room: randomToken(16), race: room.raceId, attempt: randomToken(16),
    exp: Math.min(now + DIRECT_SIGNAL_MS, directRoomUntil(room, expiresAt))
  };
  if (scope.exp <= now + DIRECT_ARM_MS) throw directConflict();
  const armUntil = Math.min(now + DIRECT_ARM_MS, directConsentUntil(room, expiresAt));
  write.before = armUntil;
  room.direct = { phase: "arming", scope, armUntil };
  const seats = Object.fromEntries(room.members.map(({ role, directConsent }) =>
    [role, { id: directConsent.id, revision: room.revision }]));
  return { arm: { scope, seats, armUntil } };
}
