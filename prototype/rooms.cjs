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

// Process memory only. No browser, HTTP, game engine or provider dependency.
class Rooms {
  constructor() {
    this.invitations = new Map();
    this.seats = new Map();
  }

  create(name) {
    name = displayName(name);
    const invitation = randomBytes(24).toString("base64url");
    const memberToken = randomBytes(32).toString("base64url");
    const room = { members: [{ role: "host", name }] };
    this.invitations.set(invitation, room);
    this.seats.set(memberToken, room);
    return { invitation, memberToken, room: this.snapshot(memberToken) };
  }

  snapshot(memberToken) {
    const room = this.seats.get(memberToken);
    if (!room) {
      throw new RoomError(401, "not_a_member", "No tienes un asiento en esta sala.");
    }
    return { members: room.members.map((member) => ({ ...member })) };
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
    room.members.push({ role: "guest", name });
    this.seats.set(memberToken, room);
    return { memberToken, room: this.snapshot(memberToken) };
  }
}

module.exports = { Rooms, RoomError };
