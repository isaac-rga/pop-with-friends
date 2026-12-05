import { RoomError, raceConnectionExpiresAt } from "../shared/rooms.mjs";
import { RACE_LIMIT_MS } from "../assets/carrera/race-time.mjs";

// Independent from the retiring RTC credentials. A missing binding means HTTPS only.
export class WssAuthority {
  constructor(env) {
    const origin = typeof env.CARRERA_WSS_RELAY_ORIGIN === "string" ? URL.parse(env.CARRERA_WSS_RELAY_ORIGIN) : null;
    this.origin = origin?.protocol === "https:" && origin.origin === env.CARRERA_WSS_RELAY_ORIGIN ? origin : null;
    this.privateKey = env.CARRERA_WSS_SIGNING_KEY;
    this.enabled = Boolean(this.origin && typeof this.privateKey === "string" && /^[A-Za-z0-9_-]{64}$/.test(this.privateKey));
  }

  async permission(rooms, token, raceId, site) {
    if (!this.enabled) throw new RoomError(503, "wss_unavailable", "El relé no está disponible; continúa por HTTPS.");
    const claims = await rooms.wssPermission(token, raceId, site);
    this.key ??= crypto.subtle.importKey("pkcs8", Uint8Array.fromBase64(this.privateKey, { alphabet: "base64url" }),
      "Ed25519", false, ["sign"]);
    const encode = (bytes) => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
    const payload = encode(new TextEncoder().encode(JSON.stringify(claims)));
    const signature = await crypto.subtle.sign("Ed25519", await this.key, new TextEncoder().encode(payload));
    return { endpoint: "wss://" + this.origin.host + "/ghost", capability: payload + "." + encode(new Uint8Array(signature)),
      raceId, level: 1, validForMs: Math.max(0, claims.exp - Date.now()) };
  }
}

export function wssClaims(room, member, row, raceId, site) {
  if (room.trialRoom !== true) throw new RoomError(404, "not_found", "Ruta no disponible.");
  const expiresAt = Math.min(row.now + 4000, row.expires_at, room.deadline + RACE_LIMIT_MS,
    ...room.members.map((seat) => raceConnectionExpiresAt(seat.availableUntil)));
  if (!member || !room.trialGuestClaimed || !room.started || room.closed || room.timedOut || room.raceId !== raceId ||
      room.members.length !== 2 || !room.members.every((seat) => seat.connected && seat.markMs === undefined) || expiresAt <= row.now) {
    throw new RoomError(409, "wss_unavailable", "El relé no está disponible; continúa por HTTPS.");
  }
  return { v: 1, aud: "carrera-ghost-wss-v1", room: row.id, race: raceId, level: 1,
    start: room.deadline, role: member.role, seat: member.memberToken, revision: room.revision, site, exp: expiresAt };
}
