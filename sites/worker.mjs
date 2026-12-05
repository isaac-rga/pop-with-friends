import { RoomError } from "../shared/rooms.mjs";
import { D1Rooms } from "./d1-rooms.mjs";
import { RtcAuthority } from "./rtc-authority.mjs";
import { WssAuthority } from "./wss-authority.mjs";
// The build supplies this generated module and inlines its bytes into the Worker.
import { assets, roomsBinding } from "./build-inputs.mjs";

const responseHeaders = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer"
};

function json(body, status = 200, headers) {
  return Response.json(body, { status, headers: { ...responseHeaders, ...headers } });
}

async function readBody(request, fields, optional = []) {
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
    throw new RoomError(415, "unsupported_type", "Envía datos en formato JSON.");
  }
  const reader = request.body?.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let jsonText = "";
  if (reader) {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) {
        break;
      }
      size += value.byteLength;
      if (size > 2048) {
        await reader.cancel();
        throw new RoomError(413, "too_large", "Solicitud demasiado grande.");
      }
      jsonText += decoder.decode(value, { stream: true });
    }
    jsonText += decoder.decode();
  }
  let body;
  try {
    body = JSON.parse(jsonText);
  } catch {
    throw new RoomError(400, "invalid_request", "Solicitud no válida.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      !fields.every((field) => Object.hasOwn(body, field)) ||
      !Object.keys(body).every((field) => fields.includes(field) || optional.includes(field))) {
    throw new RoomError(400, "invalid_request", "Solicitud no válida.");
  }
  if (fields.includes("invitation") && (typeof body.invitation !== "string" || !/^[A-Za-z0-9_-]{32}$/.test(body.invitation))) {
    throw new RoomError(404, "invalid_invitation", "Enlace de invitación no válido.");
  }
  return body;
}

async function api(request, url, env, context) {
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  if (((request.method === "POST" || origin !== null) && origin !== url.origin) || site === "cross-site") {
    throw new RoomError(403, "same_origin_only", "Abre la sala desde el sitio.");
  }
  const db = env[roomsBinding];
  if (!db) {
    throw new RoomError(503, "unavailable", "La sala no está disponible en este momento.");
  }
  const authority = new RtcAuthority(env, context);
  const rooms = new D1Rooms(db, authority);
  const method = request.method;
  const route = url.pathname.slice("/api/carrera/".length);
  const token = request.headers.get("authorization")?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
  const secure = url.protocol === "https:";
  if (route.startsWith("trial/") && !secure) {
    throw new RoomError(403, "https_required", "Abre la sala de prueba por HTTPS.");
  }

  if (method === "POST" && route === "room/wss/permission") {
    if (!secure) throw new RoomError(403, "https_required", "Abre la sala de prueba por HTTPS.");
    if (!token) throw new RoomError(401, "not_a_member", "No tienes un asiento en esta sala.");
    if (url.search || url.href.endsWith("?")) throw new RoomError(400, "invalid_request", "Solicitud no válida.");
    const { raceId } = await readBody(request, ["raceId"]);
    if (typeof raceId !== "string" || !/^[A-Za-z0-9_-]{22}$/.test(raceId)) {
      throw new RoomError(400, "invalid_request", "Solicitud no válida.");
    }
    return json(await new WssAuthority(env).permission(rooms, token, raceId, url.origin));
  }

  const direct = /^room\/direct\/(register|consent|opt-out|status|permission|connected)$/.exec(route)?.[1];
  if (method === "POST" && direct && authority.enabled) {
    if (!secure) throw new RoomError(403, "https_required", "Abre la sala de prueba por HTTPS.");
    if (!token) throw new RoomError(401, "not_a_member", "No tienes un asiento en esta sala.");
    if (url.search || url.href.endsWith("?")) throw new RoomError(400, "invalid_request", "Solicitud no válida.");
    const fields = direct === "opt-out" ? [] : ["raceId"];
    if (direct === "register") fields.push("publicKey");
    if (direct === "consent") fields.push("enabled");
    if (direct === "connected") fields.push("attemptId");
    const input = await readBody(request, fields, direct === "status" ? ["attemptId"] : []);
    const validId = (id) => typeof id === "string" && /^[A-Za-z0-9_-]{22}$/.test(id);
    if ((direct !== "opt-out" && !validId(input.raceId)) ||
        (Object.hasOwn(input, "attemptId") && !validId(input.attemptId)) ||
        (direct === "consent" && input.enabled !== false) ||
        (direct === "register" && !await validDirectPublicKey(input.publicKey))) {
      throw new RoomError(400, "invalid_request", "Solicitud no válida.");
    }
    return json(await authority.directRequest(rooms, token, direct, { ...input, site: url.origin }));
  }

  if (method === "POST" && route === "rooms") {
    const { name } = await readBody(request, ["name"]);
    return json(await rooms.create(name), 201);
  }
  if (method === "POST" && route === "join") {
    const { name, invitation } = await readBody(request, ["name", "invitation"]);
    return json(await rooms.join(invitation, name), 201);
  }
  if (method === "POST" && (route === "trial/host" || route === "trial/guest")) {
    const { name, invitation, recoveryHash, directNotice } = await readBody(request, ["name", "invitation", "recoveryHash"], ["directNotice"]);
    if (typeof recoveryHash !== "string" || !/^[0-9a-f]{64}$/.test(recoveryHash) ||
        (directNotice !== undefined && directNotice !== 1)) {
      throw new RoomError(400, "invalid_request", "Solicitud no válida.");
    }
    const trial = { invitation, recoveryHash, directEntry: directNotice === 1 };
    if (route === "trial/host") {
      trial.provision = {
        hostInvitationHash: env.CARRERA_TRIAL_HOST_INVITATION_SHA256,
        guestInvitationHash: env.CARRERA_TRIAL_GUEST_INVITATION_SHA256,
        expiresAtMs: env.CARRERA_TRIAL_EXPIRES_AT_MS
      };
      return json(await rooms.create(name, trial), 201);
    }
    return json(await rooms.joinTrial(name, trial), 201);
  }
  const action = method === "GET" && route === "room/result" ? "result" :
    /^room\/(loaded|ready|unavailable|finish|ghost)$/.exec(route)?.[1];
  if ((method === "POST" && (route === "resume" || route === "trial/resume" || action)) ||
      (method === "GET" && (route === "room" || action === "result"))) {
    if (!token) {
      throw new RoomError(401, "not_a_member", "No tienes un asiento en esta sala.");
    }
    if (route === "resume") {
      const { invitation } = await readBody(request, ["invitation"]);
      return json(await rooms.resume(invitation, token));
    }
    if (route === "trial/resume") {
      return json(await rooms.resume(undefined, token));
    }
    const snapshot = (details) => rooms.snapshot(token, action, { secure, ...details });
    if (action === "ghost") {
      const details = await readBody(request, ["raceId", "sample"]);
      return json(await snapshot(details));
    }
    if (action === "finish" || (action === "unavailable" && request.headers.has("content-type"))) {
      const { markMs } = await readBody(request, ["markMs"]);
      return json(await snapshot({ markMs }));
    }
    const revision = Number(url.searchParams.get("revision") ?? NaN);
    return json(await snapshot({ revision }));
  }
  return json({ code: "not_found", message: "Ruta no disponible." }, 404);
}

function serveAsset(request, url) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(null, { status: 405, headers: { ...responseHeaders, Allow: "GET, HEAD" } });
  }
  if (url.pathname === "/planning") {
    return new Response(null, { status: 308, headers: { ...responseHeaders, Location: "/planning/" + url.search } });
  }
  const route = url.pathname === "/" ? "/index.html" : url.pathname === "/planning/" ? "/planning/index.html" : url.pathname;
  if (!Object.hasOwn(assets, route)) {
    return new Response(null, { status: 404, headers: responseHeaders });
  }
  const [type, data, compressed] = assets[route];
  let body = null;
  if (request.method !== "HEAD") {
    body = Uint8Array.fromBase64(data);
    if (compressed) {
      body = new Response(body).body.pipeThrough(new DecompressionStream("gzip"));
    }
  }
  return new Response(body, { headers: { ...responseHeaders, "Content-Type": type } });
}

export default {
  async fetch(request, env, context) {
    try {
      const url = new URL(request.url);
      if (url.pathname.startsWith("/api/carrera/")) {
        return await api(request, url, env, context);
      }
      return serveAsset(request, url);
    } catch (error) {
      if (error instanceof RoomError) {
        const headers = error.retryAfter ? { "Retry-After": String(error.retryAfter) } : undefined;
        return json({ code: error.code, message: error.message }, error.status, headers);
      }
      // Never log request paths, tokens, data, or database error details.
      return json({ code: "unavailable", message: "La sala no está disponible en este momento." }, 503);
    }
  },

  async scheduled(_event, env) {
    await new D1Rooms(env[roomsBinding]).expiredRooms().run();
  }
};
