"use strict";

const { randomBytes } = require("node:crypto");

class RoomError extends Error {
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

// Process memory only. No browser, HTTP, game engine or provider dependency.
class Rooms {
  constructor(now) {
    this.now = now;
    this.invitations = new Map();
    this.seats = new Map();
  }

  create(name) {
    name = displayName(name);
    const invitation = randomBytes(24).toString("base64url");
    const memberToken = randomBytes(32).toString("base64url");
    const room = { members: [], deadline: null, started: false, cancelled: false, revision: 0 };
    this.addSeat(room, memberToken, "host", name);
    this.invitations.set(invitation, room);
    return { invitation, memberToken, room: this.snapshot(memberToken) };
  }

  addSeat(room, token, role, name) {
    const member = { role, name, loaded: false, ready: false };
    room.members.push(member);
    this.seats.set(token, { room, member });
  }

  snapshot(memberToken, action, revision) {
    const seat = this.seats.get(memberToken);
    if (!seat) {
      throw new RoomError(401, "not_a_member", "No tienes un asiento en esta sala.");
    }
    const { room, member } = seat;
    const now = this.now();
    this.advance(room, now);

    if (!room.started) {
      if (action === "unavailable") {
        this.invalidate(room, member);
      } else if (action === "loaded") {
        member.loaded = true;
      } else if (action === "ready") {
        if (!member.loaded || revision !== room.revision) {
          throw new RoomError(409, "level_not_loaded", "Comprueba que el nivel esté cargado y vuelve a pulsar Listo.");
        }
        member.ready = true;
      }
      if (member.loaded) {
        member.availableUntil = now + AVAILABILITY_MS;
      }
      if (room.deadline === null && room.members.length === 2 && room.members.every((player) => player.ready)) {
        room.deadline = now + COUNTDOWN_MS;
        room.cancelled = false;
      }
    }

    const { deadline, started, cancelled } = room;
    return {
      phase: started ? "started" : deadline !== null ? "countdown" : "waiting",
      ...(deadline !== null && !started ? { remainingMs: deadline - now } : {}),
      ...(room.revision ? { revision: room.revision } : {}),
      ...(cancelled ? { cancelled } : {}),
      members: room.members.map(({ role, name, loaded, ready }) => ({ role, name, loaded, ready }))
    };
  }

  invalidate(room, member) {
    member.loaded = false;
    if (room.members.some((player) => player.ready)) {
      room.cancelled = true;
      room.revision += 1;
      room.deadline = null;
      for (const player of room.members) {
        player.ready = false;
      }
    }
  }

  advance(room, now) {
    if (room.started) {
      return;
    }
    // A late poll evaluates availability at the deadline before renewing its own heartbeat.
    const cutoff = Math.min(now, room.deadline ?? now);
    for (const member of room.members) {
      if (member.loaded && member.availableUntil <= cutoff) {
        this.invalidate(room, member);
      }
    }
    if (room.deadline !== null && now >= room.deadline) {
      room.started = true;
    }
  }

  join(invitation, name) {
    name = displayName(name);
    const room = this.invitations.get(invitation);
    if (!room) {
      throw new RoomError(404, "invalid_invitation", "Enlace de invitación no válido.");
    }
    // No await between the capacity check and assignment: one claim per guest seat.
    if (room.members.length === 2) {
      throw new RoomError(409, "room_full", "Esta sala ya tiene dos jugadores.");
    }
    const memberToken = randomBytes(32).toString("base64url");
    this.addSeat(room, memberToken, "guest", name);
    return { memberToken, room: this.snapshot(memberToken) };
  }
}

module.exports = { Rooms, RoomError };
