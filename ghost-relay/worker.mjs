import { DurableObject } from "cloudflare:workers";
import { GHOST_PROTOCOL, verifyGhostCapability } from "./capability.mjs";
import { validGhostSample } from "../assets/carrera/ghost-sample.mjs";

const empty = (status) => new Response(null, { status, headers: { "cache-control": "no-store" } });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.protocol !== "https:" || request.headers.get("origin") !== env.ALLOWED_ORIGIN) return empty(403);
    if (url.pathname !== "/ghost" || url.search || url.href.endsWith("?") || request.method !== "GET" ||
        request.headers.get("upgrade")?.toLowerCase() !== "websocket") return empty(404);
    const protocols = request.headers.get("sec-websocket-protocol");
    if (!protocols || protocols.length > 2100) return empty(401);
    const [protocol, credential, extra] = protocols.split(",").map((value) => value.trim());
    if (protocol !== GHOST_PROTOCOL || !credential?.startsWith("cap.") || extra !== undefined) return empty(401);
    const claims = await verifyGhostCapability(credential.slice(4), env.AUTHORITY_PUBLIC_KEY);
    if (!claims || claims.site !== env.ALLOWED_ORIGIN) return empty(401);
    const id = env.GHOSTS.idFromName(JSON.stringify([claims.room, claims.race, claims.level]));
    return env.GHOSTS.get(id).fetch("https://ghost.internal/", {
      headers: { upgrade: "websocket", "x-ghost-grant": JSON.stringify(claims) }
    });
  }
};

// Standard sockets deliberately keep only ephemeral admission metadata in memory.
// No storage API, pose history, console logging, or external requests.
export class GhostRelay extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.env = env;
    this.seats = new Map();
  }

  fetch(request) {
    const claims = JSON.parse(request.headers.get("x-ghost-grant"));
    if (claims.exp <= Date.now()) return empty(401);
    const previous = this.seats.get(claims.role);
    if (previous && (previous.claims.seat !== claims.seat || previous.claims.revision !== claims.revision)) return empty(403);
    if (previous) this.disconnect(previous, 4000, "replaced");
    const [client, socket] = Object.values(new WebSocketPair());
    const entry = { socket, claims, recent: [], inFlight: null, sequence: 0, observedMs: -1, life: 0, dead: false };
    socket.accept();
    this.seats.set(claims.role, entry);
    this.renew(entry, claims);
    socket.addEventListener("message", ({ data }) => {
      this.message(entry, data).catch(() => this.disconnect(entry, 4002, "invalid frame"));
    });
    socket.addEventListener("close", () => this.disconnect(entry));
    socket.addEventListener("error", () => this.disconnect(entry));
    return new Response(null, { status: 101, webSocket: client,
      headers: { "cache-control": "no-store", "sec-websocket-protocol": GHOST_PROTOCOL } });
  }

  renew(entry, claims) {
    clearTimeout(entry.timer);
    entry.claims = claims;
    entry.timer = setTimeout(() => this.disconnect(entry, 4001, "expired"), Math.max(0, claims.exp - Date.now()));
  }

  async message(entry, data) {
    if (this.seats.get(entry.claims.role) !== entry) return;
    const now = Date.now();
    if (now >= entry.claims.exp || typeof data !== "string" || data.length > 2300) return this.disconnect(entry, 4002, "invalid frame");
    entry.recent = entry.recent.filter((time) => now - time < 1000);
    if (entry.recent.length >= 64) return this.disconnect(entry, 4003, "rate limit");
    entry.recent.push(now);
    const frame = JSON.parse(data);
    if (frame?.type === "authorize" && Object.keys(frame).length === 2) {
      const claims = await verifyGhostCapability(frame.capability, this.env.AUTHORITY_PUBLIC_KEY);
      if (this.seats.get(entry.claims.role) !== entry) return;
      if (!claims || Object.keys(entry.claims).some((key) => key !== "exp" && claims[key] !== entry.claims[key]) ||
          claims.exp < entry.claims.exp || Date.now() >= entry.claims.exp) return this.disconnect(entry, 4001, "expired");
      this.renew(entry, claims);
      return;
    }
    if (frame?.type === "received" && Object.keys(frame).length === 2 && frame.sequence === entry.inFlight) {
      entry.inFlight = null;
      return;
    }
    const { sample } = frame ?? {};
    if (frame?.type !== "pose" || Object.keys(frame).length !== 4 || frame.raceId !== entry.claims.race ||
        frame.level !== entry.claims.level || !validGhostSample(sample)) {
      return this.disconnect(entry, 4002, "invalid frame");
    }
    if (sample.sequence <= entry.sequence || sample.observedMs <= entry.observedMs || sample.life < entry.life ||
        (sample.life === entry.life && entry.dead && sample.pose !== null) ||
        sample.observedMs > now - entry.claims.start || now - entry.claims.start - sample.observedMs >= 2000) return;
    // Retain ordering counters, never the pose. Skip rather than queue behind an unacknowledged delivery.
    entry.sequence = sample.sequence;
    entry.observedMs = sample.observedMs;
    entry.life = sample.life;
    entry.dead = sample.pose === null;
    const peer = this.seats.get(entry.claims.role === "host" ? "guest" : "host");
    if (!peer || peer.claims.exp <= now || peer.inFlight !== null || peer.socket.readyState !== WebSocket.OPEN) return;
    peer.inFlight = sample.sequence;
    try {
      peer.socket.send(data);
    } catch {
      this.disconnect(peer);
    }
  }

  disconnect(entry, code = 4000, reason = "disconnected") {
    clearTimeout(entry.timer);
    if (this.seats.get(entry.claims.role) === entry) this.seats.delete(entry.claims.role);
    if (entry.socket.readyState < WebSocket.CLOSING) entry.socket.close(code, reason);
  }
}
