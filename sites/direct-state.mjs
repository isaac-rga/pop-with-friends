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

function registrationUntil(room, expiresAt, site) {
  return Math.min(directRoomUntil(room, expiresAt), ...room.members.map(({ directRegistration: entry }) =>
    entry && entry.site === site && entry.revision === room.revision ? entry.until : 0));
}

function directAttemptUntil(room, expiresAt) {
  const { phase, scope, armUntil, site } = room.direct;
  const phaseUntil = phase === "arming" ? armUntil : phase === "signaling" ? scope.exp : Infinity;
  return Math.min(registrationUntil(room, expiresAt, site), phaseUntil);
}

function closeDirect(room) {
  room.direct = { phase: "closed" };
  for (const member of room.members) {
    delete member.directRegistration;
    delete member.directConsent; // Retire any state left by 03B.
  }
}

// Check the old leases before a request can renew them. Rotation, expiry, and
// withdrawal are terminal for the direct path, including after signaling ends.
export function reconcileDirect(room, clock, enabled) {
  const { now, expiresAt } = clock;
  const attempt = room.direct;
  if (attempt?.phase === "closed") return;
  const eligible = enabled && directRaceActive(room, clock);
  if ((attempt && (!eligible || directAttemptUntil(room, expiresAt) <= now)) ||
      room.members.some(({ directRegistration: entry }) =>
        entry && (!eligible || entry.until <= now || entry.revision !== room.revision))) {
    closeDirect(room);
  }
}

function directStatus(room, member, { now, expiresAt }, site) {
  const attempt = room.direct;
  if (!attempt) return { state: "waiting", ready: registrationUntil(room, expiresAt, site) > now };
  if ((attempt.phase === "signaling" || attempt.phase === "connected") && member.directRegistration?.issued) {
    return { state: attempt.phase, validUntil: directAttemptUntil(room, expiresAt) };
  }
  return { state: attempt.phase };
}

export function directResponse({ state, validUntil, ready }, now) {
  if (validUntil === undefined) return ready === undefined ? { state } : { state, ready };
  if (validUntil <= now) throw directConflict();
  return { state, validForMs: Math.min(DIRECT_FRESH_MS, validUntil - now) };
}

function claimDirectPermission(room, member) {
  const entry = member.directRegistration;
  if (entry.issued) throw directConflict();
  const publicSeats = Object.fromEntries(room.members.map(({ role, directRegistration }) =>
    [role, { id: directRegistration.id, publicKey: directRegistration.publicKey }]));
  entry.issued = true;
  // The current state retains only revocation and freshness metadata after both grants.
  if (room.members.every(({ directRegistration }) => directRegistration.issued)) {
    for (const seat of room.members) delete seat.directRegistration.publicKey;
  }
  return {
    scope: room.direct.scope, epoch: room.direct.epoch, role: member.role, seat: entry.id,
    revision: room.revision, publicSeats
  };
}

export function transitionDirect(room, member, clock, action, { raceId, attemptId, epoch, publicKey, site }, write) {
  const { now, expiresAt } = clock;
  if (!member) throw new RoomError(401, "not_a_member", "El asiento ya no está disponible.");
  if (room.trialRoom !== true) throw new RoomError(404, "not_found", "Ruta no disponible.");
  if (action === "opt-out" && member.connected) {
    closeDirect(room);
    return { state: "closed" };
  }
  if (!room.trialGuestClaimed || !room.started || raceId !== room.raceId) throw directConflict();

  if (action === "consent") {
    closeDirect(room);
    return { state: "closed" };
  }
  const attempt = room.direct;
  if (attempt?.phase === "closed" && action === "status") return { state: "closed" };
  if (!member.directEntry || !directRaceActive(room, clock) || attempt?.phase === "closed" ||
      (attempt && attempt.site !== site)) throw directConflict();

  const entry = member.directRegistration;
  if ((entry && entry.site !== site) || (attemptId !== undefined && attempt?.scope?.attempt !== attemptId) ||
      ((action === "status" && entry?.issued || action === "connected") && attemptId === undefined)) {
    throw directConflict();
  }
  if (action === "cancel-attempt") {
    if (!attemptId) throw directConflict();
    closeDirect(room);
    return { state: "closed" };
  }
  // D1 also tests this deadline at the conditional write, after the read.
  if (attempt) write.before = directAttemptUntil(room, expiresAt);
  if (entry) write.before = Math.min(write.before ?? Infinity, entry.until);

  if (action === "register") {
    if (entry || attempt || room.members.some((seat) => seat.directRegistration?.publicKey === publicKey)) {
      throw directConflict();
    }
    member.directRegistration = { id: randomToken(16), publicKey, site, revision: room.revision, until: now + DIRECT_FRESH_MS };
    write.before = member.directRegistration.until;
    return directStatus(room, member, clock, site);
  }
  if (action === "status") {
    if (entry) entry.until = now + DIRECT_FRESH_MS;
    return directStatus(room, member, clock, site);
  }
  if (action === "connected") {
    if (!entry?.issued || (attempt?.phase !== "signaling" && attempt?.phase !== "connected")) throw directConflict();
    entry.until = now + DIRECT_FRESH_MS;
    entry.connected = true;
    if (room.members.every((seat) => seat.directRegistration?.connected)) {
      attempt.phase = "connected";
      delete attempt.epoch;
    }
    return directStatus(room, member, clock, site);
  }
  if (action === "arm-result") {
    if (attempt?.phase !== "arming" || !attemptId) throw directConflict();
    attempt.phase = "signaling";
    attempt.epoch = epoch;
    delete attempt.armUntil;
    return claimDirectPermission(room, member);
  }
  if (action === "permission-check") {
    if (attempt?.phase !== "signaling" || !attemptId || !entry?.issued) throw directConflict();
    return directStatus(room, member, clock, site);
  }
  if (action !== "permission" || registrationUntil(room, expiresAt, site) <= now ||
      (attempt && attempt.phase !== "signaling")) throw directConflict();
  if (attempt) return claimDirectPermission(room, member);

  const scope = {
    room: randomToken(16), race: room.raceId, attempt: randomToken(16),
    exp: Math.min(now + DIRECT_SIGNAL_MS, directRoomUntil(room, expiresAt))
  };
  if (scope.exp <= now + DIRECT_ARM_MS) throw directConflict();
  const armUntil = Math.min(now + DIRECT_ARM_MS, registrationUntil(room, expiresAt, site));
  write.before = armUntil;
  room.direct = { phase: "arming", scope, site, armUntil };
  const seats = Object.fromEntries(room.members.map(({ role, directRegistration }) =>
    [role, { id: directRegistration.id, revision: room.revision }]));
  return { arm: { scope, seats, armUntil } };
}
