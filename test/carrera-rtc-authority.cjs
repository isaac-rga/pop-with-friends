"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createECDH, createHash, generateKeyPairSync, randomBytes } = require("node:crypto");
const { setTimeout: wait } = require("node:timers/promises");
const path = require("node:path");
const { openRuntime, provisionTrial } = require("./support/sites-runtime.cjs");
const { openSocket, protocol } = require("./support/cloudflare-relay.cjs");
const relayConfig = require("../cloudflare-relay/wrangler.json");

const siteOrigin = "https://carrera.test";
const relayOrigin = "https://relay.test";

async function fixture(t, { relayBindings, gateway = "" } = {}) {
  const keys = generateKeyPairSync("ed25519");
  const local = await openRuntime({
    dual: true,
    https: true,
    bindings: {
      CARRERA_RTC_RELAY_ORIGIN: relayOrigin,
      CARRERA_RTC_SIGNING_KEY: keys.privateKey.export({ type: "pkcs8", format: "der" }).toString("base64url"),
      ...relayBindings
    },
    outboundService: "relay-gateway",
    extraWorkers: [{
      name: "relay",
      routes: [relayOrigin + "/*"],
      modules: true,
      scriptPath: path.resolve(__dirname, "../cloudflare-relay", relayConfig.main),
      compatibilityDate: relayConfig.compatibility_date,
      bindings: {
        ALLOWED_ORIGIN: siteOrigin,
        AUTHORITY_PUBLIC_KEY: keys.publicKey.export({ type: "spki", format: "der" }).toString("base64url")
      },
      durableObjects: { ATTEMPTS: { className: "SignalingAttempt", useSQLite: true } }
    }, {
      name: "relay-gateway",
      modules: true,
      serviceBindings: { RELAY: "relay" },
      script: `let followed = false;
      export default { async fetch(request, env) {
        const url = new URL(request.url);
        if (url.pathname === "/followed") return Response.json(followed);
        if (url.pathname === "/redirect-target") {
          followed = true;
          return new Response(null, { status: 500 });
        }
        if (url.origin !== "${relayOrigin}" || !["/arm", "/revoke"].includes(url.pathname) || url.search ||
            request.method !== "POST" || request.headers.has("Origin") ||
            !request.headers.get("Authorization")?.startsWith("Bearer ") || await request.text() !== "") {
          return new Response(null, { status: 400 });
        }
        ${gateway}
        return env.RELAY.fetch(new Request(url, { method: request.method, headers: request.headers }));
      } };`
    }]
  });
  t.after(local.close);

  function call(worker, route, { token, body, method = body ? "POST" : "GET", url = local.base,
    origin = new URL(url).origin } = {}) {
    return worker.fetch(new URL("api/carrera/" + route, url), {
      method,
      headers: {
        ...(token ? { Authorization: "Bearer " + token } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(method === "POST" ? { Origin: origin } : {})
      },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
  }

  const workers = await Promise.all([local.mf.getWorker("first"), local.mf.getWorker("second")]);
  function connectedSeat(worker, memberToken, proof) {
    return { proof, memberToken, call: (route, details) => call(worker, route, { token: memberToken, ...details }) };
  }
  async function ordinarySeats() {
    const hosted = await call(workers[0], "rooms", { body: { name: "Normal host" } });
    assert.equal(hosted.status, 201);
    const { memberToken, invitation } = await hosted.json();
    const joined = await call(workers[1], "join", { body: { name: "Normal guest", invitation } });
    assert.equal(joined.status, 201);
    return [connectedSeat(workers[0], memberToken), connectedSeat(workers[1], (await joined.json()).memberToken)];
  }
  const invitations = await provisionTrial(local.db);
  const seats = {};
  for (const [index, role] of ["host", "guest"].entries()) {
    const worker = workers[index];
    const proof = randomBytes(32).toString("base64url");
    const response = await call(worker, "trial/" + role, {
      body: { name: "Fixture " + role, invitation: invitations[role], recoveryHash: createHash("sha256").update(proof).digest("hex"), directNotice: 1 }
    });
    assert.equal(response.status, 201);
    const { memberToken } = await response.json();
    seats[role] = connectedSeat(worker, memberToken, proof);
  }
  async function start(both = Object.values(seats)) {
    for (const route of ["room/loaded", "room/ready?revision=0"]) {
      for (const seat of both) {
        assert.equal((await seat.call(route, { method: "POST" })).status, 200);
      }
    }
    for (let i = 0; i < 50; i++) {
      const snapshots = await Promise.all(both.map(async (seat) => {
        const response = await seat.call("room");
        assert.equal(response.status, 200);
        return response.json();
      }));
      if (snapshots.every(({ phase }) => phase === "started")) {
        assert.equal(snapshots[0].raceId, snapshots[1].raceId);
        return snapshots[0].raceId;
      }
      await wait(100);
    }
    assert.fail("Both HTTPS seats should start");
  }
  function upgrade(endpoint, capability) {
    return local.mf.dispatchFetch(endpoint.replace("wss:", "https:"), {
      headers: { upgrade: "websocket", origin: siteOrigin, "sec-websocket-protocol": protocol + ", cap." + capability }
    });
  }
  async function recover(role) {
    const { proof } = seats[role];
    const worker = workers[role === "host" ? 0 : 1];
    const response = await call(worker, "trial/resume", { token: proof, method: "POST" });
    return { response, seat: async () => connectedSeat(worker, (await response.json()).memberToken, proof) };
  }
  const followedRedirect = async () => (await (await local.mf.getWorker("relay-gateway")).fetch(local.base + "followed")).json();
  return { ...seats, db: local.db, start, upgrade, ordinarySeats, recover, followedRedirect, base: local.base };
}

function publicKey() {
  const key = createECDH("prime256v1");
  return key.generateKeys().toString("base64url");
}

function direct(seat, route, raceId, details) {
  const attemptId = ["status", "connected"].includes(route) ? seat.attemptId : undefined;
  return seat.call("room/direct/" + route, { body: { raceId, attemptId, ...details } });
}

async function consentBoth(seats, raceId) {
  for (const seat of seats) assert.equal((await direct(seat, "register", raceId, { publicKey: publicKey() })).status, 200);
}

async function getPermission(seat, raceId) {
  const response = await direct(seat, "permission", raceId);
  assert.equal(response.status, 200);
  return response.json();
}

async function openPair(upgrade, seats, raceId) {
  await consentBoth(seats, raceId);
  const sockets = [];
  for (const seat of seats) {
    const { endpoint, capability, context } = await getPermission(seat, raceId);
    seat.attemptId = context.attempt;
    const handshake = await upgrade(endpoint, capability);
    assert.equal(handshake.status, 101);
    sockets.push(openSocket(handshake));
  }
  return sockets;
}

async function until(predicate) {
  for (let i = 0; i < 100; i++) {
    if (await predicate()) return;
    await wait(10);
  }
  assert.fail("Expected fixture event did not arrive");
}

test("both authenticated trial seats must register keys to get independent permissions from the live relay", { timeout: 30000 }, async (t) => {
  const { host, guest, db, start, upgrade, base } = await fixture(t);
  const raceId = await start();
  const hostKey = publicKey();
  assert.equal((await direct(host, "register", raceId, { publicKey: hostKey })).status, 200);
  assert.equal((await direct(host, "register", raceId, { publicKey: publicKey() })).status, 409);
  assert.equal((await direct(guest, "register", raceId, { publicKey: hostKey })).status, 409);
  assert.equal((await direct(host, "permission", raceId)).status, 409);
  assert.equal((await direct(guest, "permission", raceId)).status, 409);
  assert.equal((await direct(guest, "register", raceId, { publicKey: publicKey() })).status, 200);
  const first = await direct(host, "permission", raceId);
  const competing = await Promise.all([direct(guest, "permission", raceId), direct(guest, "permission", raceId)]);
  assert.deepEqual(competing.map(({ status }) => status).sort(), [200, 409]);
  const grants = [first, competing.find(({ ok }) => ok)];
  const sockets = [];
  const capabilities = [];
  const contexts = [];
  for (const response of grants) {
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control"), /no-store/);
    const { endpoint, capability, validForMs, context } = await response.json();
    contexts.push(context);
    assert.equal(endpoint, "wss://relay.test/signal");
    assert(validForMs > 0 && validForMs <= 4000);
    capabilities.push(capability);
    const handshake = await upgrade(endpoint, capability);
    assert.equal(handshake.status, 101);
    assert.equal(handshake.headers.get("sec-websocket-protocol"), protocol);
    sockets.push(openSocket(handshake));
  }
  const [hostSocket, guestSocket] = sockets;
  await until(() => hostSocket.frames.length);
  assert.deepEqual(hostSocket.frames, [{ type: "ready" }]);
  hostSocket.send({ type: "offer", ciphertext: "syntheticOpaqueOffer" });
  await until(() => guestSocket.frames.length === 2);
  assert.deepEqual(guestSocket.frames, [{ type: "ready" }, { type: "offer", ciphertext: "syntheticOpaqueOffer" }]);
  assert.notEqual(...capabilities);
  assert.deepEqual(contexts[0], contexts[1]);
  assert.equal(contexts[0].race, raceId);
  assert.equal(contexts[0].seats.host.publicKey, hostKey);
  assert.equal(contexts[0].site, new URL(base).origin);
  assert.notEqual(contexts[0].seats.host.publicKey, contexts[0].seats.guest.publicKey);
  const claims = capabilities.map((capability) => JSON.parse(Buffer.from(capability.split(".")[0], "base64url")));
  assert.deepEqual(claims.map(({ role }) => role), ["host", "guest"]);
  assert.notEqual(claims[0].seat, claims[1].seat);
  assert.equal(claims[0].attempt, claims[1].attempt);
  assert.equal(claims[0].race, raceId);
  const persisted = JSON.stringify((await db.prepare("SELECT * FROM carrera_rooms").all()).results);
  for (const value of [host.memberToken, guest.memberToken, ...capabilities, ...Object.values(contexts[0].seats).map((seat) => seat.publicKey), "syntheticOpaqueOffer", "relay.test"]) {
    assert(!persisted.includes(value));
  }
  assert.equal((await direct(host, "consent", raceId, { enabled: false })).status, 200);
  for (const socket of sockets) assert.equal((await socket.closed).code, 4003);
  assert.equal((await direct(guest, "permission", raceId)).status, 409);
});

test("direct routes require the current HTTPS trial seats and explicit server configuration", { timeout: 40000 }, async (t) => {
  const { host, guest, start, ordinarySeats, recover, base } = await fixture(t);
  const recovered = await recover("guest");
  assert.equal(recovered.response.status, 200);
  const activeGuest = await recovered.seat();
  const raceId = await start([host, activeGuest]);
  const hostStatus = { raceId };
  assert.equal((await host.call("room/direct/status", { body: hostStatus, token: null })).status, 401);
  assert.equal((await host.call("room/direct/status", { body: hostStatus, token: host.proof })).status, 401);
  assert.equal((await host.call("room/direct/status", { body: hostStatus, origin: "https://outside.test" })).status, 403);
  assert.equal((await host.call("room/direct/status", { body: hostStatus, url: base.replace("https:", "http:") })).status, 403);
  assert.equal((await direct(guest, "register", raceId, { publicKey: publicKey() })).status, 401);
  assert.equal((await direct(activeGuest, "register", "x".repeat(22), { publicKey: publicKey() })).status, 409);
  assert.equal((await direct(activeGuest, "consent", raceId, { enabled: true })).status, 400);
  assert.equal((await direct(activeGuest, "register", raceId, { publicKey: "B" + "A".repeat(86) })).status, 400);
  assert.equal((await direct(activeGuest, "consent", raceId, { enabled: true, ciphertext: "fixture" })).status, 400);
  assert.equal((await direct(activeGuest, "status?unexpected", raceId)).status, 400);

  const ordinary = await ordinarySeats();
  const ordinaryRace = await start(ordinary);
  for (const seat of ordinary) {
    assert.equal((await direct(seat, "register", ordinaryRace, { publicKey: publicKey() })).status, 404);
    assert.equal((await direct(seat, "permission", ordinaryRace)).status, 404);
    assert.equal((await seat.call("room/finish", { body: { markMs: 3000 } })).status, 200);
  }
  const result = await ordinary[1].call("room/result");
  assert.equal((await result.json()).result.outcome, "tie");
});

test("a missing signing secret or a non-origin relay setting keeps the new pilot routes closed", { timeout: 30000 }, async (t) => {
  for (const relayBindings of [
    { CARRERA_RTC_SIGNING_KEY: "" },
    { CARRERA_RTC_RELAY_ORIGIN: "https://relay.test/path" },
    { CARRERA_RTC_RELAY_ORIGIN: "http://relay.test" }
  ]) {
    const { host } = await fixture(t, { relayBindings });
    const response = await direct(host, "register", "x".repeat(22), { publicKey: publicKey() });
    assert.equal(response.status, 404);
    assert.equal((await host.call("room")).status, 200);
  }
});

test("losing only direct freshness closes both sockets while the HTTPS seats stay connected", { timeout: 30000 }, async (t) => {
  const { host, guest, start, upgrade } = await fixture(t);
  const raceId = await start();
  const sockets = await openPair(upgrade, [host, guest], raceId);
  let status;
  for (let i = 0; i < 7 && status?.state !== "closed"; i++) {
    const response = await direct(host, "status", raceId);
    assert.equal(response.status, 200);
    status = await response.json();
    if (status.state !== "closed") {
      assert(status.validForMs > 0 && status.validForMs <= 4000);
      await wait(850);
    }
  }
  assert.deepEqual(status, { state: "closed" });
  for (const socket of sockets) assert.equal((await socket.closed).code, 4003);
  const guestRoom = await (await guest.call("room")).json();
  assert(guestRoom.members.every(({ connected }) => connected));
  assert.deepEqual(await (await direct(guest, "status", raceId)).json(), { state: "closed" });
  assert.equal((await direct(guest, "register", raceId, { publicKey: publicKey() })).status, 409);
});

test("a lost revoke notification still closes HTTPS authority immediately and the relay lease actually expires", { timeout: 40000 }, async (t) => {
  const { host, guest, start, upgrade } = await fixture(t, {
    gateway: 'if (url.pathname === "/revoke") return new Response(null, { status: 503 });'
  });
  const raceId = await start();
  const sockets = await openPair(upgrade, [host, guest], raceId);
  assert.equal((await direct(host, "consent", raceId, { enabled: false })).status, 200);
  assert.deepEqual(await (await direct(guest, "status", raceId)).json(), { state: "closed" });
  assert.equal((await direct(host, "permission", raceId)).status, 409);

  const guestClock = await (await guest.call("room")).json();
  const sample = {
    sequence: 1, life: 1, observedMs: guestClock.elapsedMs,
    pose: { room: 5, x: 288, y: 67, frame: "kid-10", face: -1 }
  };
  assert.equal((await guest.call("room/ghost", { body: { raceId, sample } })).status, 200);
  const hostGhost = await (await host.call("room/ghost", { body: { raceId, sample: null } })).json();
  assert.equal(hostGhost.sample.sequence, 1);
  assert(hostGhost.elapsedMs >= guestClock.elapsedMs);
  for (const seat of [host, guest]) {
    assert.equal((await seat.call("room/finish", { body: { markMs: 3600 } })).status, 200);
  }
  const results = await Promise.all([host, guest].map(async (seat) => (await seat.call("room/result")).json()));
  assert.deepEqual(results[0].result, results[1].result);
  assert.equal(results[0].result.outcome, "tie");
  for (const socket of sockets) assert.equal((await socket.closed).code, 4001);
});

test("a late arm response cannot issue a grant after the other seat revokes", { timeout: 30000 }, async (t) => {
  const { host, guest, start } = await fixture(t, {
    gateway: `
      if (url.pathname === "/arm") {
        const armed = await env.RELAY.fetch(new Request(url, { method: request.method, headers: request.headers }));
        await new Promise((resolve) => setTimeout(resolve, 650));
        return armed;
      }
    `
  });
  const raceId = await start();
  await consentBoth([host, guest], raceId);
  const arming = direct(host, "permission", raceId);
  await until(async () => (await (await direct(guest, "status", raceId)).json()).state === "arming");
  assert.equal((await direct(guest, "permission", raceId)).status, 409);
  assert.equal((await direct(guest, "consent", raceId, { enabled: false })).status, 200);
  assert.equal((await arming).status, 503);
  for (const seat of [host, guest]) {
    assert.deepEqual(await (await direct(seat, "status", raceId)).json(), { state: "closed" });
    assert.equal((await direct(seat, "permission", raceId)).status, 409);
  }
});

test("an arm redirect never follows the target and leaves the attempt terminal", { timeout: 30000 }, async (t) => {
  const { host, guest, start, followedRedirect } = await fixture(t, {
    gateway: `
      if (url.pathname === "/arm") return Response.redirect("https://outside.test/redirect-target", 307);
    `
  });
  const raceId = await start();
  await consentBoth([host, guest], raceId);
  assert.equal((await direct(host, "permission", raceId)).status, 503);
  assert.equal(await followedRedirect(), false);
  assert.deepEqual(await (await direct(guest, "status", raceId)).json(), { state: "closed" });
  assert.equal((await direct(guest, "permission", raceId)).status, 409);
  assert.equal((await host.call("room")).status, 200);
});

test("the first finish closes an established attempt even after the signaling sockets complete", { timeout: 30000 }, async (t) => {
  const { host, guest, start, upgrade } = await fixture(t);
  const raceId = await start();
  const [a, b] = await openPair(upgrade, [host, guest], raceId);
  await until(() => a.frames.length && b.frames.length);
  a.send({ type: "offer", ciphertext: "syntheticOffer" });
  await until(() => b.frames.length === 2);
  b.send({ type: "answer", ciphertext: "syntheticAnswer" });
  await until(() => a.frames.length === 2);
  a.send({ type: "received" });
  b.send({ type: "received" });
  for (const socket of [a, b]) assert.equal((await socket.closed).code, 1000);
  assert.equal((await direct(host, "connected", raceId, { attemptId: "z".repeat(22) })).status, 409);
  assert.equal((await direct(host, "connected", raceId)).status, 200);
  const established = await (await direct(guest, "connected", raceId)).json();
  assert.equal(established.state, "connected");
  assert(established.validForMs > 0);

  assert.equal((await host.call("room/finish", { body: { markMs: 3000 } })).status, 200);
  assert.deepEqual(await (await direct(guest, "status", raceId)).json(), { state: "closed" });
  assert.equal((await direct(guest, "permission", raceId)).status, 409);
  assert.equal((await guest.call("room/finish", { body: { markMs: 3500 } })).status, 200);
  assert.equal((await (await guest.call("room/result")).json()).result.winnerRole, "host");
});

test("an HTTPS departure during signaling closes both relay sockets and preserves the survivor's finish", { timeout: 30000 }, async (t) => {
  const { host, guest, start, upgrade } = await fixture(t);
  const raceId = await start();
  const sockets = await openPair(upgrade, [host, guest], raceId);
  assert.equal((await guest.call("room/unavailable", { method: "POST" })).status, 200);
  for (const socket of sockets) assert.equal((await socket.closed).code, 4003);
  assert.deepEqual(await (await direct(host, "status", raceId)).json(), { state: "closed" });
  assert.equal((await direct(host, "permission", raceId)).status, 409);
  assert.equal((await host.call("room/finish", { body: { markMs: 3000 } })).status, 200);
  const result = (await (await host.call("room/result")).json()).result;
  assert.equal(result.winnerRole, "host");
  assert.equal(result.members.find(({ role }) => role === "guest").outcome, "unfinished");
});

test("the room expiry bounds both signed permissions and freshness", { timeout: 30000 }, async (t) => {
  const { host, guest, db, start, upgrade } = await fixture(t);
  const raceId = await start();
  const expiresAt = Date.now() + 5000;
  await db.prepare("UPDATE carrera_rooms SET expires_at = ?, version = version + 1").bind(expiresAt).run();
  await consentBoth([host, guest], raceId);
  const sockets = [];
  for (const seat of [host, guest]) {
    const { endpoint, capability } = await getPermission(seat, raceId);
    const claims = JSON.parse(Buffer.from(capability.split(".")[0], "base64url"));
    assert.equal(claims.exp, expiresAt);
    const handshake = await upgrade(endpoint, capability);
    assert.equal(handshake.status, 101);
    sockets.push(openSocket(handshake));
  }
  for (const socket of sockets) assert.equal((await socket.closed).code, 4001);
  assert.equal((await direct(host, "status", raceId)).status, 401);
});
