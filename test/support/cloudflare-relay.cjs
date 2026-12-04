"use strict";

const { Miniflare, Log, LogLevel } = require("miniflare");
const { generateKeyPairSync, randomUUID, sign } = require("node:crypto");
const path = require("node:path");

const config = require("../../cloudflare-relay/wrangler.json");
const protocol = "carrera-signal-v1";
const audience = "carrera-cloudflare-relay-v1";
const authority = generateKeyPairSync("ed25519");

function capability(claims) {
  const payload = Buffer.from(JSON.stringify({ v: 1, aud: audience, ...claims })).toString("base64url");
  return `${payload}.${sign(null, Buffer.from(payload), authority.privateKey).toString("base64url")}`;
}

function scope(lifetime = 15_000) {
  return { room: randomUUID(), race: randomUUID(), attempt: randomUUID(), exp: Date.now() + lifetime };
}

const seats = {
  host: { id: "synthetic-host", revision: 4 },
  guest: { id: "synthetic-guest", revision: 7 }
};

async function runtime({ origin = config.vars.ALLOWED_ORIGIN, persist, withKey = true } = {}) {
  const [{ name, class_name: className }] = config.durable_objects.bindings;
  const useSQLite = config.migrations.some((migration) => migration.new_sqlite_classes?.includes(className));
  const mf = new Miniflare({
    host: "127.0.0.1",
    https: true,
    cf: false,
    log: new Log(LogLevel.NONE),
    modules: true,
    scriptPath: path.resolve(__dirname, "../../cloudflare-relay", config.main),
    compatibilityDate: config.compatibility_date,
    bindings: {
      ALLOWED_ORIGIN: origin,
      ...(withKey ? { AUTHORITY_PUBLIC_KEY: authority.publicKey.export({ type: "spki", format: "der" }).toString("base64url") } : {})
    },
    durableObjects: { [name]: { className, useSQLite } },
    durableObjectsPersist: persist
  });
  try {
    const base = (await mf.ready).origin;
    const control = (kind, context, overrides = {}) => mf.dispatchFetch(`${base}/${kind}`, {
      method: "POST",
      headers: { authorization: `Bearer ${capability({ ...context, kind, ...(kind === "arm" ? { seats } : {}), ...overrides })}` }
    });
    const upgrade = (token, { requestOrigin = origin, suffix = "", scheme = "https" } = {}) =>
      mf.dispatchFetch(base.replace("https:", `${scheme}:`) + "/signal" + suffix, {
        headers: { upgrade: "websocket", origin: requestOrigin, "sec-websocket-protocol": `${protocol}, cap.${token}` }
      });
    return { base, control, upgrade, close: () => mf.dispose() };
  } catch (error) {
    await mf.dispose();
    throw error;
  }
}

function seatCapability(context, epoch, role, overrides = {}) {
  return capability({ ...context, kind: "join", epoch, role, seat: seats[role].id, revision: seats[role].revision, ...overrides });
}

function openSocket(response) {
  const socket = response.webSocket;
  const frames = [];
  socket.addEventListener("message", ({ data }) => frames.push(JSON.parse(data)));
  const closed = new Promise((resolve) => socket.addEventListener("close", resolve, { once: true }));
  socket.accept();
  return { socket, frames, closed, send: (message) => socket.send(JSON.stringify(message)) };
}

module.exports = { openSocket, protocol, runtime, scope, seatCapability };
