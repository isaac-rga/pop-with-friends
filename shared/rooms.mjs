import { GHOST_FRESH_MS, RACE_LIMIT_MS, RACE_SIGNAL_MS, roundMarkToTenths } from "../assets/carrera/race-time.mjs";
import { GHOST_FRAMES, GHOST_ROOMS } from "./level-one-art.mjs";

export class RoomError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function displayName(value) {
  if (typeof value !== "string" || !value.trim() || [...value.trim()].length > 40 || /\p{Cc}/u.test(value)) {
    throw new RoomError(400, "invalid_name", "Escribe un nombre de 1 a 40 caracteres, sin saltos de línea.");
  }
  return value.trim();
}

const COUNTDOWN_MS = 3000;
const AVAILABILITY_MS = 1500;
const RACE_AVAILABILITY_MS = 15000;
const RESERVATION_MS = 60000;
const GHOST_CLOCK_TOLERANCE_MS = 250;

function validGhostSample(sample) {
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
  return validCrop && GHOST_ROOMS.has(pose.room) &&
    Number.isFinite(pose.x) && pose.x >= -320 && pose.x <= 640 &&
    Number.isFinite(pose.y) && pose.y >= -189 && pose.y <= 378 &&
    (pose.face === -1 || pose.face === 1) &&
    GHOST_FRAMES.has(pose.frame);
}

function lastContactAt(availableUntil) {
  // The stored timestamp includes the pre-start allowance, even during a race.
  return availableUntil - AVAILABILITY_MS;
}

function recordMark(room, member, markMs) {
  if (!room.started) {
    throw new RoomError(409, "race_not_started", "La carrera todavía no arrancó.");
  }
  if (!Number.isFinite(markMs) || markMs < 0 || markMs > Number.MAX_SAFE_INTEGER) {
    throw new RoomError(400, "invalid_mark", "Envía una marca válida en milisegundos.");
  }
  if (!room.timedOut) {
    member.markMs ??= markMs;
  }
}

function raceResult(room) {
  const members = room.members.map(({ role, name, markMs, connected }) => markMs === undefined
    ? { role, name, outcome: connected && !room.timedOut ? "racing" : "unfinished" }
    : { role, name, outcome: "finished", markTenths: roundMarkToTenths(markMs) });
  if (members.some((member) => member.outcome === "racing")) {
    return { outcome: "pending", members };
  }
  const [first, second] = members.filter((member) => member.outcome === "finished");
  if (!first) {
    return { outcome: "no_winner", members };
  }
  if (first.markTenths === second?.markTenths) {
    return { outcome: "tie", members };
  }
  const winner = !second || first.markTenths < second.markTenths ? first : second;
  return { outcome: "winner", winnerRole: winner.role, members };
}

// Shared room transitions. The caller owns persistence and the clock.
export class Rooms {
  constructor(now, token = randomToken) {
    this.now = now;
    this.token = token;
    this.invitations = new Map();
    this.seats = new Map();
  }

  restore(invitation, room) {
    this.invitations.set(invitation, room);
    for (const member of room.members) {
      this.seats.set(member.memberToken, { room, member });
    }
  }

  state(invitation) {
    return this.invitations.get(invitation);
  }

  create(name) {
    name = displayName(name);
    const invitation = this.token(24);
    const room = { members: [], deadline: null, started: false, cancelled: false, revision: 0, closed: false };
    this.invitations.set(invitation, room);
    return { invitation, ...this.addSeat(room, "host", name) };
  }

  join(invitation, name) {
    name = displayName(name);
    const room = this.waitingRoom(invitation);
    // The capacity check and assignment are synchronous, including for a reserved seat.
    if (room.members.length === 2) {
      throw new RoomError(409, "room_full", "Esta sala ya tiene dos jugadores.");
    }
    return this.addSeat(room, "guest", name);
  }

  waitingRoom(invitation) {
    const room = this.invitations.get(invitation);
    if (!room) {
      throw new RoomError(404, "invalid_invitation", "Enlace de invitación no válido.");
    }
    this.advance(room, this.now());
    if (room.closed) {
      throw new RoomError(410, "room_closed", "La sala se cerró porque el anfitrión no regresó.");
    }
    if (room.started) {
      throw new RoomError(410, "already_started", "Esta sala ya arrancó. Crea otra sala para volver a correr.");
    }
    return room;
  }

  addSeat(room, role, name) {
    const member = { role, name, resumeToken: this.token(32), loaded: false, ready: false };
    room.members.push(member);
    return this.connect(room, member, this.now());
  }

  connect(room, member, now) {
    this.seats.delete(member.memberToken);
    member.memberToken = this.token(32);
    member.connected = true;
    member.availableUntil = now + AVAILABILITY_MS;
    member.reservedUntil = null;
    this.seats.set(member.memberToken, { room, member });
    return {
      role: member.role, memberToken: member.memberToken, resumeToken: member.resumeToken,
      room: this.view(room, now)
    };
  }

  resume(invitation, resumeToken) {
    const room = this.waitingRoom(invitation);
    const member = room.members.find((player) => player.resumeToken === resumeToken);
    if (!member) {
      throw new RoomError(401, "seat_unavailable", "Esta credencial ya no tiene un asiento reservado.");
    }
    const now = this.now();
    // Treat a reload as a departure even if its previous page did not send a goodbye.
    this.disconnect(room, member, now);
    return this.connect(room, member, now);
  }

  snapshot(memberToken, action, { revision, markMs, raceId, sample } = {}) {
    const seat = this.seats.get(memberToken);
    if (!seat) {
      throw new RoomError(401, "not_a_member", "No tienes un asiento en esta sala.");
    }
    const { room, member } = seat;
    const now = this.now();
    this.advance(room, now);
    if (room.closed) {
      throw new RoomError(410, "room_closed", "La sala se cerró porque el anfitrión no regresó.");
    }
    if (!room.members.includes(member)) {
      throw new RoomError(401, "not_a_member", "La reserva de tu asiento venció.");
    }
    if (action === "ghost") {
      return this.exchangeGhost(room, member, now, raceId, sample);
    }
    if (action === "result") {
      if (!room.started) {
        throw new RoomError(409, "race_not_started", "La carrera todavía no arrancó.");
      }
      // Reading the result does not renew availability or reopen a seat.
      return this.view(room, now);
    }
    if (action === "unavailable") {
      if (member.connected && markMs !== undefined) {
        recordMark(room, member, markMs);
      }
      this.disconnect(room, member, now);
      return this.view(room, now);
    }
    if (!member.connected) {
      if (room.started) {
        throw new RoomError(410, "already_started", "La partida en marcha no se puede recuperar.");
      }
      throw new RoomError(409, "resume_required", "Vuelve a conectar con tu asiento reservado.");
    }
    if (action === "finish") {
      recordMark(room, member, markMs);
    }
    if (!room.started || now < room.deadline + RACE_LIMIT_MS) {
      member.availableUntil = now + AVAILABILITY_MS;
    }
    if (room.started) {
      return this.view(room, now);
    }

    if (action === "loaded") {
      member.loaded = true;
    } else if (action === "ready") {
      if (!member.loaded || revision !== room.revision) {
        throw new RoomError(409, "level_not_loaded", "Comprueba que el nivel esté cargado y vuelve a pulsar Listo.");
      }
      member.ready = true;
    }
    if (room.deadline === null && room.members.length === 2 && room.members.every((player) => player.ready)) {
      room.deadline = now + COUNTDOWN_MS;
      room.cancelled = false;
    }
    return this.view(room, now);
  }

  exchangeGhost(room, member, now, raceId, sample) {
    if (!room.started || raceId !== room.raceId) {
      throw new RoomError(409, "wrong_race", "La muestra no corresponde a esta carrera.");
    }
    if (!member.connected || room.timedOut || member.markMs !== undefined) {
      throw new RoomError(410, "ghost_unavailable", "Tu intento ya terminó.");
    }
    const elapsed = now - room.deadline;
    if (sample !== null) {
      if (!validGhostSample(sample)) {
        throw new RoomError(400, "invalid_pose", "La muestra visual no es válida.");
      }
      const previous = member.ghost;
      const continuesLife = previous?.life === sample.life && (previous.pose !== null || sample.pose === null);
      if (elapsed >= 0 && sample.observedMs <= elapsed + GHOST_CLOCK_TOLERANCE_MS &&
        elapsed - sample.observedMs < GHOST_FRESH_MS &&
        (!previous || (sample.sequence > previous.sequence && (sample.life > previous.life || continuesLife) &&
          sample.observedMs >= previous.observedMs))) {
        member.ghost = { ...sample, observedMs: Math.min(sample.observedMs, elapsed) };
      }
    }

    const rival = room.members.find((seat) => seat !== member);
    const observation = rival?.ghost;
    if (observation && rival.connected && rival.markMs === undefined) {
      const ageMs = elapsed - observation.observedMs;
      if (ageMs >= 0 && ageMs < GHOST_FRESH_MS) {
        return { raceId, elapsedMs: elapsed, sample: { ...observation, ageMs } };
      }
    }
    return { raceId, elapsedMs: elapsed };
  }

  view(room, now) {
    const { deadline, started, cancelled, revision } = room;
    return {
      phase: started ? "started" : deadline !== null ? "countdown" : "waiting",
      ...(deadline !== null && !started ? { remainingMs: deadline - now } : {}),
      ...(started ? { raceId: room.raceId, startedAtMs: deadline, elapsedMs: now - deadline, result: raceResult(room) } : {}),
      ...(room.timedOut ? { timedOut: true } : {}),
      ...(revision ? { revision } : {}),
      ...(cancelled ? { cancelled } : {}),
      members: room.members.map(({ role, name, loaded, ready, connected, markMs, availableUntil }) => ({
        role, name, loaded, ready, connected,
        ...(markMs !== undefined ? { markMs } : {}),
        ...(started && !room.timedOut && connected && markMs === undefined &&
          now - lastContactAt(availableUntil) >= RACE_SIGNAL_MS ? { intermittent: true } : {})
      }))
    };
  }

  disconnect(room, member, at) {
    if (!member.connected) {
      return;
    }
    member.connected = false;
    if (!room.started) {
      member.loaded = false;
      member.reservedUntil = at + RESERVATION_MS;
      if (room.members.some((player) => player.ready)) {
        room.cancelled = true;
        room.revision += 1;
        room.deadline = null;
        for (const player of room.members) {
          player.ready = false;
        }
      }
    }
  }

  expireConnections(room, now, raceEndsAt = Infinity) {
    for (const member of room.members) {
      const expiresAt = room.started ? lastContactAt(member.availableUntil) + RACE_AVAILABILITY_MS : member.availableUntil;
      if (member.connected && expiresAt <= now && expiresAt < raceEndsAt) {
        this.disconnect(room, member, expiresAt);
      }
    }
  }

  advance(room, now) {
    if (room.closed) {
      return;
    }
    // Resolve loss of availability up to the deadline before committing the one start.
    if (!room.started && room.deadline !== null && now >= room.deadline) {
      this.expireConnections(room, room.deadline);
      if (room.deadline !== null) {
        room.started = true;
      }
    }
    if (room.started) {
      room.raceId ??= randomToken(16);
      const raceEndsAt = room.deadline + RACE_LIMIT_MS;
      this.expireConnections(room, now, raceEndsAt);
      if (now >= raceEndsAt && room.members.some((member) => member.connected && member.markMs === undefined)) {
        room.timedOut = true;
      }
      return;
    }

    this.expireConnections(room, now);
    const expired = room.members.filter((member) => member.reservedUntil !== null && member.reservedUntil <= now);
    if (expired.some((member) => member.role === "host")) {
      room.closed = true;
      for (const member of room.members) {
        this.seats.delete(member.memberToken);
      }
      room.members = [];
    } else if (expired.length) {
      for (const member of expired) {
        this.seats.delete(member.memberToken);
      }
      room.members = room.members.filter((member) => !expired.includes(member));
    }
  }
}

export function randomToken(size) {
  const bytes = crypto.getRandomValues(new Uint8Array(size));
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}
