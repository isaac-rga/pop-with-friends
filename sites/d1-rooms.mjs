import { Rooms, RoomError, randomToken } from "../shared/rooms.mjs";
import { reconcileDirect, transitionDirect } from "./direct-state.mjs";
import { wssClaims } from "./wss-authority.mjs";

// D1 is the only shared state. Each attempt hydrates a fresh room machine.
const D1_NOW = "CAST(ROUND(unixepoch('subsec') * 1000) AS INTEGER)";
const TTL_MS = 2 * 60 * 60 * 1000;
const TRIAL_ADMISSION_MAX_MS = 15 * 60 * 1000;
const ROOM_LIMIT = 128;
const CREATION_LIMIT = 12;
const CREATION_WINDOW_SECONDS = 60;
const ATTEMPTS = 8;
const TRIAL_ROOM = "json_extract(state, '$.trialRoom') = 1";
const ORDINARY_ROOM = "json_extract(state, '$.trialRoom') IS NOT 1";
const NO_ACTIVE_TRIAL_ROOM = `NOT EXISTS (
  SELECT 1 FROM carrera_rooms WHERE ${TRIAL_ROOM} AND expires_at > ${D1_NOW}
)`;
const TRIAL_HOST = `
  SELECT 1 FROM carrera_trial_admission WHERE slot = 1
    AND host_invitation = ? AND expires_at > ${D1_NOW} AND room_id IS NULL
`;
const ROOM_LOOKUP = {
  invitation: `id = ? AND ${ORDINARY_ROOM}`,
  seat: "(host_seat = ? OR guest_seat = ?)",
  trialGuest: `
    id = (SELECT room_id FROM carrera_trial_admission WHERE slot = 1
      AND guest_invitation = ? AND expires_at > ${D1_NOW})
    AND ${TRIAL_ROOM}
    AND json_extract(state, '$.trialGuestClaimed') IS NOT 1
  `,
  trialResume: `
    ${TRIAL_ROOM}
    AND EXISTS (
      SELECT 1 FROM json_each(state, '$.members')
      WHERE json_extract(value, '$.resumeToken') = ?
    )
  `
};

function invalidInvitation() {
  return new RoomError(404, "invalid_invitation", "Enlace de invitación no válido.");
}

async function digest(token) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function prepareTrialProvision(database, presentedHostHash, { hostInvitationHash, guestInvitationHash, expiresAtMs } = {}) {
  if (hostInvitationHash !== presentedHostHash || guestInvitationHash === hostInvitationHash ||
      typeof guestInvitationHash !== "string" || !/^[0-9a-f]{64}$/.test(guestInvitationHash) ||
      typeof expiresAtMs !== "string" || !/^[1-9][0-9]{0,15}$/.test(expiresAtMs)) {
    return;
  }
  const expiresAt = Number(expiresAtMs);
  if (!Number.isSafeInteger(expiresAt)) return;
  return database.prepare(`
    INSERT INTO carrera_trial_admission (slot, host_invitation, guest_invitation, expires_at)
    SELECT 1, ?1, ?2, ?3
    WHERE ?3 > ${D1_NOW} AND ?3 <= ${D1_NOW} + ?4 AND ${NO_ACTIVE_TRIAL_ROOM}
      AND NOT EXISTS (SELECT 1 FROM carrera_trial_retired_invitation WHERE invitation IN (?1, ?2))
    ON CONFLICT(slot) DO UPDATE SET
      host_invitation = excluded.host_invitation, guest_invitation = excluded.guest_invitation,
      expires_at = excluded.expires_at, room_id = NULL
    WHERE carrera_trial_admission.expires_at <= ${D1_NOW}
      AND carrera_trial_admission.host_invitation NOT IN (?1, ?2)
      AND carrera_trial_admission.guest_invitation NOT IN (?1, ?2)
  `).bind(presentedHostHash, guestInvitationHash, expiresAt, TRIAL_ADMISSION_MAX_MS);
}

async function issue(count, recoveryHash) {
  const tokens = Array.from({ length: count }, () => randomToken(32));
  const hashes = await Promise.all(tokens.map(digest));
  const byHash = new Map(hashes.map((hash, i) => [hash, tokens[i]]));
  const credentials = recoveryHash === undefined ? hashes : [recoveryHash, ...hashes];
  let next = 0;
  return {
    next: () => credentials[next++],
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
  constructor(database, authority) {
    this.database = database;
    this.authority = authority;
  }

  async create(name, trial) {
    const trialRoom = trial !== undefined;
    const admission = trialRoom ? await digest(trial.invitation) : null;
    const limit = trialRoom ? `EXISTS (${TRIAL_HOST}) AND ${NO_ACTIVE_TRIAL_ROOM}` : `
      (SELECT count(*) FROM carrera_rooms WHERE ${ORDINARY_ROOM}) < ?
      AND (SELECT count(*) FROM carrera_rooms WHERE ${ORDINARY_ROOM} AND created_at > ${D1_NOW} - ?) < ?
    `;
    const invitation = randomToken(24);
    const id = await digest(invitation);
    const keys = await issue(trialRoom ? 1 : 2, trial?.recoveryHash);
    const rooms = new Rooms(() => 0, (size) => size === 24 ? id : keys.next());
    // Creation and pruning are serialized by D1. The deadline and first heartbeat use DB time.
    const { role, room, memberToken, resumeToken } = rooms.create(name, { interpolateGhost: true, trialRoom });
    const roomState = rooms.state(id);
    if (trial?.directEntry) roomState.members[0].directEntry = true;
    const state = JSON.stringify(roomState);
    const provision = trialRoom ? prepareTrialProvision(this.database, admission, trial.provision) : undefined;
    const statements = [
      ...(provision ? [provision] : []),
      trialRoom ? this.database.prepare(`
        DELETE FROM carrera_rooms WHERE expires_at <= ${D1_NOW} AND ${TRIAL_ROOM} AND EXISTS (${TRIAL_HOST})
      `).bind(admission) : this.expiredRooms(),
      this.database.prepare(`
        INSERT INTO carrera_rooms (id, state, host_seat, expires_at, created_at)
        SELECT ?, json_set(?, '$.members[0].availableUntil',
          ${D1_NOW} + json_extract(?, '$.members[0].availableUntil')), ?, ${D1_NOW} + ?, ${D1_NOW}
        WHERE ${limit}
      `).bind(
        id, state, state, memberToken, TTL_MS,
        ...(trialRoom ? [admission] : [ROOM_LIMIT, CREATION_WINDOW_SECONDS * 1000, CREATION_LIMIT])
      )
    ];
    const roomInsertIndex = statements.length - 1;
    if (trialRoom) {
      // Only the transaction that inserted this room can consume the host invitation.
      statements.push(this.database.prepare(`
        UPDATE carrera_trial_admission SET room_id = ?
        WHERE slot = 1 AND EXISTS (SELECT 1 FROM carrera_rooms WHERE id = ? AND host_seat = ?)
      `).bind(id, id, memberToken));
    } else {
      statements.push(this.database.prepare(`SELECT count(*) AS retained FROM carrera_rooms WHERE ${ORDINARY_ROOM}`));
    }
    const results = await this.database.batch(statements);
    if (results[roomInsertIndex].meta.changes !== 1) {
      if (trialRoom) {
        throw invalidInvitation();
      }
      const capacity = results[roomInsertIndex + 1];
      if (capacity.results[0].retained >= ROOM_LIMIT) {
        throw new RoomError(503, "rooms_full", "No se pueden crear más salas ahora.");
      }
      const error = new RoomError(429, "creation_rate_limited", "Se crearon demasiadas salas. Inténtalo dentro de un minuto.");
      error.retryAfter = CREATION_WINDOW_SECONDS;
      throw error;
    }
    if (this.authority?.enabled && trial?.directEntry) room.directAvailable = true;
    return { ...keys.expose({ role, room, memberToken, resumeToken }), ...(trialRoom ? {} : { invitation }) };
  }

  async join(invitation, name) {
    return this.change("invitation", await digest(invitation), 2, (room, row) => room.join(row.id, name));
  }

  async joinTrial(name, { invitation, recoveryHash, directEntry }) {
    return this.change("trialGuest", await digest(invitation), 1, (room, row) => {
      const state = room.state(row.id);
      if (state.members.some((member) => member.resumeToken === recoveryHash)) {
        throw new RoomError(400, "invalid_request", "Solicitud no válida.");
      }
      const joined = room.join(row.id, name);
      if (directEntry) state.members.find((member) => member.role === "guest").directEntry = true;
      // The invitation stays spent even if the guest's reservation later expires.
      state.trialGuestClaimed = true;
      return joined;
    }, recoveryHash);
  }

  async resume(invitation, resumeToken) {
    const hash = await digest(resumeToken);
    const kind = invitation === undefined ? "trialResume" : "invitation";
    const scopeHash = invitation === undefined ? hash : await digest(invitation);
    const result = await this.change(kind, scopeHash, 1, (room, row) => room.resume(row.id, hash));
    return kind === "trialResume" ? result : { ...result, resumeToken };
  }

  async snapshot(token, action, { secure, ...details }) {
    const hash = await digest(token);
    return this.change("seat", hash, 0, (room, row) => {
      if (!secure && room.state(row.id).trialRoom === true) {
        throw new RoomError(403, "https_required", "Abre la sala de prueba por HTTPS.");
      }
      return room.snapshot(hash, action, details);
    });
  }

  async wssPermission(token, raceId, site) {
    const hash = await digest(token);
    return this.change("seat", hash, 0, (rooms, row) => {
      const room = rooms.state(row.id);
      rooms.advance(room, row.now);
      return wssClaims(room, room.members.find((seat) => seat.memberToken === hash), row, raceId, site);
    });
  }

  async direct(token, action, input) {
    const hash = await digest(token);
    return this.change("seat", hash, 0, (rooms, row, clock, write) => {
      const room = rooms.state(row.id);
      if (room.trialRoom === true) rooms.advance(room, row.now);
      const member = room.members.find((seat) => seat.memberToken === hash);
      return transitionDirect(room, member, clock, action, input, write);
    });
  }

  async change(kind, hash, newTokens, operation, recoveryHash) {
    const byInvitation = kind === "invitation" || kind === "trialGuest";
    const lookup = ROOM_LOOKUP[kind];
    const values = kind === "seat" ? [hash, hash] : [hash];
    // Recheck the admission window on the write that spends a guest invitation.
    const admissionGuard = kind === "trialGuest" ? `AND ${lookup}` : "";
    const admissionValues = kind === "trialGuest" ? values : [];
    for (let i = 0; i < ATTEMPTS; i++) {
      // The binding (without a replica session) reads the primary. The version check
      // serializes this transition with other isolates, including GET heartbeats.
      const row = await this.database.prepare(`
        SELECT id, state, version, host_seat, guest_seat, expires_at, ${D1_NOW} AS now FROM carrera_rooms
        WHERE ${lookup} AND expires_at > ${D1_NOW}
      `).bind(...values).first();
      if (!row) {
        if (byInvitation) {
          throw invalidInvitation();
        }
        throw new RoomError(401, "not_a_member", "El asiento ya no está disponible.");
      }

      const keys = await issue(newTokens, recoveryHash);
      const rooms = new Rooms(() => row.now, keys.next);
      const state = JSON.parse(row.state);
      const scope = state.direct?.scope;
      const rtcEnabled = this.authority?.enabled;
      const clock = { now: row.now, expiresAt: row.expires_at };
      rooms.restore(row.id, state);
      if (state.trialRoom) reconcileDirect(state, clock, rtcEnabled);
      let result;
      let rejection;
      const write = {};
      try {
        result = operation(rooms, row, clock, write);
      } catch (error) {
        if (!(error instanceof RoomError)) {
          throw error;
        }
        rejection = error;
        delete write.before;
      }
      if (state.trialRoom) {
        for (const member of state.members) {
          const previous = member.role === "host" ? row.host_seat : row.guest_seat;
          if (member.directRegistration && member.memberToken !== previous) delete member.directRegistration;
        }
        reconcileDirect(state, clock, rtcEnabled);
      }
      const updated = JSON.stringify(state);
      if (updated !== row.state) {
        const committed = await this.database.prepare(`
          UPDATE carrera_rooms SET state = ?, host_seat = ?, guest_seat = ?, version = version + 1
          WHERE id = ? AND version = ? AND expires_at > ${D1_NOW} ${admissionGuard}
            ${write.before === undefined ? "" : `AND ${D1_NOW} < ?`}
        `).bind(updated, ...seats(state), row.id, row.version, ...admissionValues,
          ...(write.before === undefined ? [] : [write.before])).run();
        if (committed.meta.changes !== 1) {
          continue;
        }
        if (scope && state.direct?.phase === "closed") this.authority?.revokeDirect(scope);
      }
      // Expiration and departure can change the room even if the requested operation failed.
      if (rejection) {
        throw rejection;
      }
      if (result.room?.trialRoom && this.authority?.enabled && state.direct?.phase !== "closed" &&
          state.members.find(({ role }) => role === result.role)?.directEntry) {
        result.room.directAvailable = true;
      }
      return keys.expose(result);
    }
    throw new RoomError(503, "room_busy", "La sala se está actualizando. Inténtalo de nuevo.");
  }

  expiredRooms() {
    return this.database.prepare(`DELETE FROM carrera_rooms WHERE expires_at <= ${D1_NOW}`);
  }
}
