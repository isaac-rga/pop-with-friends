import { DurableObject } from "cloudflare:workers";
import { MAX_TOKEN_LENGTH, verifyCapability } from "./capability.mjs";

const PROTOCOL = "carrera-signal-v1";
const MAX_FRAME_BYTES = 12 * 1024;
const MAX_FRAMES_PER_SECOND = 8;
const MAX_FRAMES_PER_SEAT = 24;
const NO_STORE = { "cache-control": "no-store" };

function status(code) {
  return new Response(null, { status: code, headers: NO_STORE });
}

function socketToken(request) {
  const protocols = request.headers.get("sec-websocket-protocol");
  if (!protocols || protocols.length > MAX_TOKEN_LENGTH + PROTOCOL.length + 7) return null;
  const [protocol, capability, extra] = protocols.split(",").map((value) => value.trim());
  return protocol === PROTOCOL && capability?.startsWith("cap.") && extra === undefined ? capability.slice(4) : null;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.protocol !== "https:") return status(403);
    if (url.search || url.href.endsWith("?")) return status(400);
    const upgrade = request.headers.get("upgrade")?.toLowerCase();
    let kind;
    let token;
    if (url.pathname === "/signal" && request.method === "GET" && upgrade === "websocket") {
      if (!env.ALLOWED_ORIGIN || request.headers.get("origin") !== env.ALLOWED_ORIGIN) return status(403);
      kind = "join";
      token = socketToken(request);
    } else if ((url.pathname === "/arm" || url.pathname === "/revoke") && request.method === "POST" && !upgrade) {
      if (request.headers.has("origin")) return status(403);
      kind = url.pathname.slice(1);
      token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1];
    } else {
      return status(404);
    }

    if (!env.AUTHORITY_PUBLIC_KEY) return status(503);
    try {
      const claims = await verifyCapability(token, kind, env.AUTHORITY_PUBLIC_KEY);
      if (!claims) return status(401);
      const name = JSON.stringify([claims.room, claims.race, claims.attempt]);
      const attempt = env.ATTEMPTS.get(env.ATTEMPTS.idFromName(name));
      // This binding is private. Discard the external URL, credential and headers at the ingress.
      return await attempt.fetch("https://signaling.internal/", {
        method: "GET",
        headers: {
          "x-verified-capability": JSON.stringify(claims),
          ...(kind === "join" ? { upgrade: "websocket" } : {})
        }
      });
    } catch {
      return status(503);
    }
  }
};

export class SignalingAttempt extends DurableObject {
  #lease;
  #closed = false;
  #timer;
  #sockets = new Map();

  fetch(request) {
    const claims = JSON.parse(request.headers.get("x-verified-capability"));
    if (claims.exp <= Date.now()) return status(401);
    if (claims.kind === "revoke") {
      this.#end(4003, "revoked");
      return status(204);
    }
    if (this.#closed) return status(410);
    if (claims.kind === "arm") {
      if (this.#lease) return status(409);
      this.#lease = { epoch: crypto.randomUUID(), exp: claims.exp, seats: claims.seats };
      this.#timer = setTimeout(() => this.#end(4001, "expired"), claims.exp - Date.now());
      return Response.json({ epoch: this.#lease.epoch }, { status: 201, headers: NO_STORE });
    }

    const lease = this.#lease;
    if (!lease || claims.epoch !== lease.epoch) return status(410);
    if (Date.now() >= lease.exp) {
      this.#end(4001, "expired");
      return status(410);
    }
    const { role } = claims;
    const seat = lease.seats[role];
    if (claims.seat !== seat.id || claims.revision !== seat.revision || claims.exp !== lease.exp) return status(403);
    if (this.#sockets.has(role)) return status(409);

    const [client, server] = Object.values(new WebSocketPair());
    const member = { socket: server, sent: false, acknowledged: false, frames: 0, recent: [] };
    // Standard WebSockets keep the lease in memory. A runtime restart ends the attempt.
    server.accept();
    this.#sockets.set(role, member);
    server.addEventListener("message", ({ data }) => this.#message(role, data));
    server.addEventListener("close", () => this.#end(4002, "disconnected"));
    server.addEventListener("error", () => this.#end(4002, "disconnected"));
    if (this.#sockets.size === 2) {
      for (const { socket } of this.#sockets.values()) this.#send(socket, { type: "ready" });
    }
    return new Response(null, { status: 101, webSocket: client, headers: { ...NO_STORE, "sec-websocket-protocol": PROTOCOL } });
  }

  #message(role, data) {
    if (this.#closed) return;
    const now = Date.now();
    if (now >= this.#lease.exp) return this.#end(4001, "expired");
    const member = this.#sockets.get(role);
    const peer = this.#sockets.get(role === "host" ? "guest" : "host");
    member.recent = member.recent.filter((time) => now - time < 1000);
    if (++member.frames > MAX_FRAMES_PER_SEAT || member.recent.length >= MAX_FRAMES_PER_SECOND) {
      return this.#end(4004, "rate limit");
    }
    member.recent.push(now);
    if (typeof data !== "string") return this.#end(4005, "invalid frame");
    if (data.length > MAX_FRAME_BYTES || new TextEncoder().encode(data).length > MAX_FRAME_BYTES) {
      return this.#end(4005, "invalid frame");
    }

    let frame;
    try {
      frame = JSON.parse(data);
    } catch {
      return this.#end(4005, "invalid frame");
    }
    if (frame?.type === "received" && Object.keys(frame).length === 1) {
      if (!peer?.sent) return this.#send(member.socket, { type: "rejected" });
      member.acknowledged = true;
      if (peer.acknowledged) this.#end(1000, "complete");
      return;
    }
    const type = role === "host" ? "offer" : "answer";
    if (frame?.type !== type || Object.keys(frame).length !== 2 || typeof frame.ciphertext !== "string" ||
        !/^[A-Za-z0-9_-]+$/.test(frame.ciphertext)) return this.#end(4005, "invalid frame");
    if (peer?.socket.readyState !== WebSocket.OPEN || member.sent || (role === "guest" && !peer.sent)) {
      return this.#send(member.socket, { type: "rejected" });
    }
    member.sent = this.#send(peer.socket, { type, ciphertext: frame.ciphertext });
  }

  #send(socket, frame) {
    try {
      socket.send(JSON.stringify(frame));
      return true;
    } catch {
      this.#end(4002, "disconnected");
      return false;
    }
  }

  #end(code, reason) {
    if (this.#closed) return;
    this.#closed = true;
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#lease = undefined;
    for (const { socket } of this.#sockets.values()) {
      if (socket.readyState < WebSocket.CLOSING) socket.close(code, reason);
    }
    this.#sockets.clear();
  }
}
