"use strict";

const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");
const { Rooms, RoomError } = require("../shared/rooms.mjs");
const { createGhostSignaling } = require("./ghost-signaling.cjs");

const responseHeaders = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer"
};

function json(response, status, body) {
  response.writeHead(status, {
    ...responseHeaders,
    "Content-Type": "application/json; charset=utf-8"
  });
  response.end(JSON.stringify(body));
}

const root = path.resolve(__dirname, "..");
const mime = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".mp3": "audio/mpeg",
  ".fnt": "application/xml", ".webmanifest": "application/manifest+json"
};

async function staticFile(response, pathname, method) {
  let resource;
  try {
    resource = decodeURIComponent(pathname).slice(1);
  } catch {
    throw new RoomError(404, "not_found", "Ruta no disponible.");
  }
  if (!resource) {
    resource = "index.html";
  } else if (resource === "planning/") {
    resource = "planning/index.html";
  }
  const allowed = ["index.html", "jugar.html", "carrera.html", "site.webmanifest", "planning/index.html"].includes(resource) ||
    ["assets/", "src/", "lib/"].some((prefix) => resource.startsWith(prefix));
  if (!allowed || resource.includes("\\") || resource.split("/").some((part) => part === ".." || part.startsWith("."))) {
    throw new RoomError(404, "not_found", "Ruta no disponible.");
  }
  let content;
  try {
    const file = await fs.realpath(path.join(root, resource));
    if (!file.startsWith(root + path.sep)) {
      throw new Error("Outside root");
    }
    content = await fs.readFile(file);
  } catch {
    throw new RoomError(404, "not_found", "Ruta no disponible.");
  }
  response.writeHead(200, {
    ...responseHeaders,
    "Content-Type": mime[path.extname(resource)] || "application/octet-stream",
    "Content-Length": content.length
  });
  response.end(method === "HEAD" ? undefined : content);
}

async function readFields(request, fields = ["name"], maxBytes = 2048) {
  if (request.headers["content-type"]?.split(";")[0].trim() !== "application/json") {
    request.resume();
    throw new RoomError(415, "unsupported_type", "Envía datos en formato JSON.");
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size <= maxBytes) {
      chunks.push(chunk);
    }
  }
  if (size > maxBytes) {
    throw new RoomError(413, "too_large", "Solicitud demasiado grande.");
  }
  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new RoomError(400, "invalid_request", "Solicitud no válida.");
  }
  if (!body || typeof body !== "object" || Object.keys(body).length !== fields.length || !fields.every((field) => Object.hasOwn(body, field))) {
    throw new RoomError(400, "invalid_request", "Solicitud no válida.");
  }
  return body;
}

function createPrototypeServer({ basePath = "", now = () => performance.now(), ghostTestRoom = false } = {}) {
  basePath = basePath.replace(/\/$/, "");
  if (basePath && !/^\/[a-zA-Z0-9/_-]+$/.test(basePath)) {
    throw new Error("Invalid base path");
  }
  const rooms = new Rooms(now);
  const signaling = ghostTestRoom ? createGhostSignaling(rooms) : null;
  let designateNextRoom = ghostTestRoom;

  function connection(result) {
    if (signaling && result.room.interpolateGhost) {
      result.room.directGhost = true;
    }
    return result;
  }

  const server = http.createServer(async (request, response) => {
    try {
      const host = request.headers.host?.toLowerCase();
      const port = server.address().port;
      if (![ `127.0.0.1:${port}`, `localhost:${port}` ].includes(host) ||
          (request.headers.origin && request.headers.origin !== `http://${host}`)) {
        request.resume();
        throw new RoomError(403, "local_only", "El prototipo solo acepta conexiones locales del mismo origen.");
      }
      const url = new URL(request.url, "http://localhost");
      if (basePath && !url.pathname.startsWith(basePath + "/")) {
        throw new RoomError(404, "not_found", "Ruta no disponible.");
      }
      const pathname = url.pathname.slice(basePath.length);
      const action = pathname.match(/^\/api\/carrera\/room\/(loaded|ready|unavailable|finish|ghost)$/)?.[1];
      const direct = pathname.match(/^\/api\/carrera\/room\/direct\/(consent|poll|offer|answer|ack|close)$/)?.[1];
      const invitation = pathname.match(/^\/api\/carrera\/invitations\/([^/]+)\/(join|resume)$/);
      const token = request.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]+)$/)?.[1];
      if (request.method === "POST" && (pathname === "/api/carrera/rooms" || invitation?.[2] === "join")) {
        const { name } = await readFields(request);
        if (invitation) {
          json(response, 201, connection(rooms.join(invitation[1], name)));
        } else {
          const created = rooms.create(name, { interpolateGhost: designateNextRoom });
          if (designateNextRoom) {
            signaling.designate(rooms.state(created.invitation));
          }
          designateNextRoom = false;
          json(response, 201, connection(created));
        }
      } else if (request.method === "POST" && pathname === "/api/carrera/join") {
        const { invitation, name } = await readFields(request, ["invitation", "name"]);
        json(response, 201, connection(rooms.join(invitation, name)));
      } else if (request.method === "POST" && pathname === "/api/carrera/resume") {
        const { invitation } = await readFields(request, ["invitation"]);
        json(response, 200, connection(rooms.resume(invitation, token)));
      } else if (request.method === "POST" && invitation?.[2] === "resume") {
        request.resume();
        json(response, 200, connection(rooms.resume(invitation[1], token)));
      } else if (request.method === "GET" && pathname === "/api/carrera/room/result") {
        json(response, 200, rooms.snapshot(token, "result"));
      } else if (request.method === "POST" && direct && signaling && !url.search) {
        if (request.headers.origin !== `http://${host}` || request.headers["sec-fetch-site"] === "cross-site") {
          throw new RoomError(403, "same_origin_only", "Abre la sala desde el mismo origen.");
        }
        signaling.authorize(token);
        const description = direct === "offer" || direct === "answer";
        const fields = direct === "consent" ? ["accepted", "revision"] : ["raceId", "attemptId"];
        if (description) {
          fields.push("sdp");
        }
        const body = await readFields(request, fields, description ? 8192 : 2048);
        json(response, 200, signaling.handle(token, direct, body));
      } else if ((request.method === "GET" && pathname === "/api/carrera/room") ||
          (request.method === "POST" && action)) {
        if (action === "ghost") {
          const details = await readFields(request, ["raceId", "sample"]);
          json(response, 200, rooms.snapshot(token, action, details));
        } else if (action === "finish" || (action === "unavailable" && request.headers["content-type"] !== undefined)) {
          const { markMs } = await readFields(request, ["markMs"]);
          json(response, 200, rooms.snapshot(token, action, { markMs }));
        } else {
          request.resume();
          const revision = Number(url.searchParams.get("revision") ?? NaN);
          json(response, 200, rooms.snapshot(token, action, { revision }));
        }
      } else if (["GET", "HEAD"].includes(request.method) && !pathname.startsWith("/api/")) {
        if (pathname === "/planning") {
          response.writeHead(308, { Location: `${basePath}/planning/${url.search}` });
          response.end();
        } else {
          await staticFile(response, pathname, request.method);
        }
      } else {
        request.resume();
        json(response, 404, { code: "not_found", message: "Ruta no disponible." });
      }
    } catch (error) {
      request.resume();
      if (error instanceof RoomError) {
        json(response, error.status, { code: error.code, message: error.message });
      } else {
        json(response, 500, { code: "unavailable", message: "La sala no está disponible en este momento." });
      }
    } finally {
      signaling?.sweep();
    }
  });
  server.requestTimeout = 5000;
  server.headersTimeout = 5000;
  if (signaling) {
    // Erase expired descriptions even if neither browser makes another request.
    const cleanup = setInterval(signaling.sweep, 250).unref();
    server.once("close", () => clearInterval(cleanup));
  }
  return server;
}

module.exports = { createPrototypeServer };

if (require.main === module) {
  const server = createPrototypeServer({
    basePath: process.env.BASE_PATH || "",
    ghostTestRoom: process.env.CARRERA_GHOST_TEST_ROOM === "1"
  });
  const port = Number(process.env.PORT || 3000);
  server.listen(port, "127.0.0.1", () => {
    process.stdout.write(`Prototipo local: http://127.0.0.1:${server.address().port}${process.env.BASE_PATH || ""}/\n`);
  });
}
