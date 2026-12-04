import { Rooms, RoomError, randomToken } from "../shared/rooms.mjs";

// D1 is the only shared state. Each attempt hydrates a fresh room machine.
const D1_NOW = "CAST(ROUND(unixepoch('subsec') * 1000) AS INTEGER)";
const TTL_MS = 2 * 60 * 60 * 1000;
const ROOM_LIMIT = 128;
const CREATION_LIMIT = 12;
const CREATION_WINDOW_SECONDS = 60;
const ATTEMPTS = 8;

async function digest(token) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function issue(count) {
  const tokens = Array.from({ length: count }, () => randomToken(32));
  const hashes = await Promise.all(tokens.map(digest));
  const byHash = new Map(hashes.map((hash, i) => [hash, tokens[i]]));
  let next = 0;
  return {
    next: () => hashes[next++],
    expose(result) {
      if (!result.memberToken) {
        return result;
      }
      return {
        ...result,
        memberToken: byHash.get(result.memberToken),
        // Resuming does not rotate the recovery token. Only the active connection rotates.
        ...(byHash.has(result.resumeToken) ? { resumeToken: byHash.get(result.resumeToken) } : { resumeToken: undefined })
      };
    }
  };
}

function seats(room) {
  return [
    room.members.find((member) => member.role === "host")?.memberToken ?? null,
    room.members.find((member) => member.role === "guest")?.memberToken ?? null
  ];
}

export class D1Rooms {
  constructor(database) {
    this.database = database;
  }

  async create(name) {
    const invitation = randomToken(24);
    const id = await digest(invitation);
    const keys = await issue(2);
    const room = new Rooms(() => 0, (size) => size === 24 ? id : keys.next());
    // Creation and pruning are serialized by D1. The deadline and first heartbeat use DB time.
    const initial = room.create(name, { interpolateGhost: true });
    const state = room.state(id);
    const [, inserted, capacity] = await this.database.batch([
      this.expiredRooms(),
      this.database.prepare(`
        INSERT INTO carrera_rooms (id, state, host_seat, expires_at, created_at)
        SELECT ?, json_set(?, '$.members[0].availableUntil',
          ${D1_NOW} + json_extract(?, '$.members[0].availableUntil')), ?, ${D1_NOW} + ?, ${D1_NOW}
        WHERE (SELECT count(*) FROM carrera_rooms) < ?
          AND (SELECT count(*) FROM carrera_rooms WHERE created_at > ${D1_NOW} - ?) < ?
      `).bind(
        id, JSON.stringify(state), JSON.stringify(state), initial.memberToken, TTL_MS, ROOM_LIMIT,
        CREATION_WINDOW_SECONDS * 1000, CREATION_LIMIT
      ),
      this.database.prepare("SELECT count(*) AS retained FROM carrera_rooms")
    ]);
    if (inserted.meta.changes !== 1) {
      if (capacity.results[0].retained >= ROOM_LIMIT) {
        throw new RoomError(503, "rooms_full", "No se pueden crear más salas ahora.");
      }
      const error = new RoomError(429, "creation_rate_limited", "Se crearon demasiadas salas. Inténtalo dentro de un minuto.");
      error.retryAfter = CREATION_WINDOW_SECONDS;
      throw error;
    }
    return { ...keys.expose(initial), invitation };
  }

  async join(invitation, name) {
    return this.change("invitation", invitation, 2, (room, id) => room.join(id, name));
  }

  async resume(invitation, resumeToken) {
    const hash = await digest(resumeToken);
    const result = await this.change("invitation", invitation, 1, (room, id) => room.resume(id, hash));
    return { ...result, resumeToken };
  }

  async snapshot(token, action, details) {
    return this.change("seat", token, 0, (room, hash) => room.snapshot(hash, action, details));
  }

  async change(kind, credential, newTokens, operation) {
    const hash = await digest(credential);
    const byInvitation = kind === "invitation";
    const lookup = byInvitation ? "id = ?" : "(host_seat = ? OR guest_seat = ?)";
    const values = byInvitation ? [hash] : [hash, hash];
    for (let i = 0; i < ATTEMPTS; i++) {
      // The binding (without a replica session) reads the primary. The version check
      // serializes this transition with other isolates, including GET heartbeats.
      const row = await this.database.prepare(`
        SELECT id, state, version, ${D1_NOW} AS now FROM carrera_rooms
        WHERE ${lookup} AND expires_at > ${D1_NOW}
      `).bind(...values).first();
      if (!row) {
        if (byInvitation) {
          throw new RoomError(404, "invalid_invitation", "Enlace de invitación no válido.");
        }
        throw new RoomError(401, "not_a_member", "El asiento ya no está disponible.");
      }

      const keys = await issue(newTokens);
      const rooms = new Rooms(() => row.now, keys.next);
      rooms.restore(row.id, JSON.parse(row.state));
      let result;
      let rejection;
      try {
        result = operation(rooms, hash);
      } catch (error) {
        if (!(error instanceof RoomError)) {
          throw error;
        }
        rejection = error;
      }
      const state = rooms.state(row.id);
      const updated = JSON.stringify(state);
      if (updated !== row.state) {
        const write = await this.database.prepare(`
          UPDATE carrera_rooms SET state = ?, host_seat = ?, guest_seat = ?, version = version + 1
          WHERE id = ? AND version = ? AND expires_at > ${D1_NOW}
        `).bind(updated, ...seats(state), row.id, row.version).run();
        if (write.meta.changes !== 1) {
          continue;
        }
      }
      // Expiration and departure can change the room even if the requested operation failed.
      if (rejection) {
        throw rejection;
      }
      return keys.expose(result);
    }
    throw new RoomError(503, "room_busy", "La sala se está actualizando. Inténtalo de nuevo.");
  }

  expiredRooms() {
    return this.database.prepare(`DELETE FROM carrera_rooms WHERE expires_at <= ${D1_NOW}`);
  }
}
