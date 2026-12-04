"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { createPrototypeServer } = require("../prototype/server.cjs");

async function serve(t, options) {
  const server = createPrototypeServer(options);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

function post(url, body) {
  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

test("host creates a room and reads it using a separate seat credential", async (t) => {
  const origin = await serve(t);
  const response = await post(`${origin}/api/carrera/rooms`, { name: "Anfitrión de prueba" });
  assert.equal(response.status, 201);
  const created = await response.json();
  assert.match(created.invitation, /^[A-Za-z0-9_-]{32}$/);
  assert.match(created.memberToken, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(created.memberToken, created.invitation);
  const snapshot = await fetch(`${origin}/api/carrera/room`, {
    headers: { Authorization: `Bearer ${created.memberToken}` }
  });
  assert.equal(snapshot.status, 200);
  assert.deepEqual(await snapshot.json(), { phase: "waiting", members: [{ role: "host", name: "Anfitrión de prueba", loaded: false, ready: false }] });
});

test("guest joins via invitation and both independent credentials read the same two roles", async (t) => {
  const origin = await serve(t);
  const host = await (await post(`${origin}/api/carrera/rooms`, { name: "Anfitrión de prueba" })).json();
  const joined = await post(`${origin}/api/carrera/invitations/${host.invitation}/join`, { name: "Invitado de prueba" });
  assert.equal(joined.status, 201);
  const guest = await joined.json();
  assert.notEqual(guest.memberToken, host.memberToken);
  assert.equal(guest.invitation, undefined);
  const expected = { phase: "waiting", members: [
    { role: "host", name: "Anfitrión de prueba", loaded: false, ready: false },
    { role: "guest", name: "Invitado de prueba", loaded: false, ready: false }
  ] };
  for (const token of [host.memberToken, guest.memberToken]) {
    const response = await fetch(`${origin}/api/carrera/room`, { headers: { Authorization: `Bearer ${token}` } });
    assert.deepEqual(await response.json(), expected);
  }
});

test("simultaneous guests cannot claim a third seat", async (t) => {
  const origin = await serve(t);
  const host = await (await post(`${origin}/api/carrera/rooms`, { name: "Host de prueba" })).json();
  const replies = await Promise.all(Array.from({ length: 6 }, (_, i) =>
    post(`${origin}/api/carrera/invitations/${host.invitation}/join`, { name: `Invitado ${i}` })
  ));
  assert.equal(replies.filter((r) => r.status === 201).length, 1);
  assert.equal(replies.filter((r) => r.status === 409).length, 5);
  for (const response of replies.filter((r) => r.status === 409)) {
    assert.deepEqual(await response.json(), { code: "room_full", message: "Esta sala ya tiene dos jugadores." });
  }
  const snapshot = await (await fetch(`${origin}/api/carrera/room`, {
    headers: { Authorization: `Bearer ${host.memberToken}` }
  })).json();
  assert.deepEqual(snapshot.members.map((m) => m.role), ["host", "guest"]);
});

test("names are bounded text and the client cannot supply a role", async (t) => {
  const origin = await serve(t);
  for (const body of [{ name: "" }, { name: "   " }, { name: 7 }, null, { name: "x".repeat(41) },
    { name: "Guest", role: "host" }, { name: "x\nInjected" }]) {
    const response = await post(`${origin}/api/carrera/rooms`, body);
    assert.equal(response.status, 400);
  }
  const name = '<img src=x onerror="alert(1)">';
  const host = await (await post(`${origin}/api/carrera/rooms`, { name: `  ${name}  ` })).json();
  assert.deepEqual(host.room.members, [{ role: "host", name, loaded: false, ready: false }]);
  const spoof = await post(`${origin}/api/carrera/invitations/${host.invitation}/join`, { name: "G", role: "admin" });
  assert.equal(spoof.status, 400);
  const guest = await post(`${origin}/api/carrera/invitations/${host.invitation}/join`, { name: "Invitado" });
  assert.equal(guest.status, 201);
});

test("invalid invitations and nonmembers cannot read room names or seat credentials", async (t) => {
  const origin = await serve(t);
  const host = await (await post(`${origin}/api/carrera/rooms`, { name: "Host privado" })).json();
  for (const invitation of ["invalid", "A".repeat(32), host.memberToken]) {
    const response = await post(`${origin}/api/carrera/invitations/${invitation}/join`, { name: "Visitante" });
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { code: "invalid_invitation", message: "Enlace de invitación no válido." });
  }
  for (const token of ["", host.invitation, "B".repeat(43)]) {
    const response = await fetch(`${origin}/api/carrera/room`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(response.status, 401);
    const body = await response.text();
    assert(!body.includes("Host privado"));
    assert(!body.includes(host.memberToken));
  }
});

test("HTTP rejects foreign origins, forged hosts and unsupported or oversized input", async (t) => {
  const origin = await serve(t);
  const foreign = await fetch(`${origin}/api/carrera/rooms`, {
    method: "POST", headers: { Origin: "https://outside.example", "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Host" })
  });
  assert.equal(foreign.status, 403);
  const forged = await new Promise((resolve, reject) => {
    const request = http.request(`${origin}/api/carrera/rooms`, {
      method: "POST", headers: { Host: "outside.example", "Content-Type": "application/json" }
    }, (response) => { response.resume(); resolve(response.statusCode); });
    request.on("error", reject);
    request.end('{"name":"Host"}');
  });
  assert.equal(forged, 403);
  const text = await fetch(`${origin}/api/carrera/rooms`, { method: "POST", body: '{"name":"Host"}' });
  assert.equal(text.status, 415);
  const large = await post(`${origin}/api/carrera/rooms`, { name: "x".repeat(3000) });
  assert.equal(large.status, 413);
  const malformed = await fetch(`${origin}/api/carrera/rooms`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: "{"
  });
  assert.equal(malformed.status, 400);
});

test("prototype serves the real site under a prefix without exposing repository files", async (t) => {
  const origin = await serve(t, { basePath: "/pop-with-friends" });
  for (const path of ["/", "/jugar.html", "/planning/", "/src/Boot.js", "/assets/web/game.css"]) {
    const response = await fetch(`${origin}/pop-with-friends${path}`);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  }
  const root = await (await fetch(`${origin}/pop-with-friends/`)).text();
  assert(root.includes('href="jugar.html"'));
  for (const path of ["/.git/config", "/.scratch/carrera-sala-privada/spec.md", "/prototype/rooms.cjs", "/package.json",
    "/assets/../README.md", "/assets/%2e%2e%2fREADME.md"]) {
    assert.equal((await fetch(`${origin}/pop-with-friends${path}`)).status, 404, path);
  }
  assert.equal((await post(`${origin}/pop-with-friends/api/carrera/rooms`, { name: "Host" })).status, 201);
  assert.equal((await fetch(`${origin}/api/carrera/room`)).status, 404);
});

async function racePair(t) {
  let time = 0;
  const origin = await serve(t, { now: () => time });
  const base = origin + "/api/carrera";
  const host = await (await post(base + "/rooms", { name: "Anfitrión" })).json();
  const guest = await (await post(base + "/invitations/" + host.invitation + "/join", { name: "Invitado" })).json();
  function member(token) {
    return async (action, revision = 0) => {
      const response = await fetch(base + "/room" + (action ? "/" + action + "?revision=" + revision : ""), {
        method: action ? "POST" : "GET",
        headers: { Authorization: "Bearer " + token }
      });
      return { status: response.status, body: await response.json() };
    };
  }
  return { host: member(host.memberToken), guest: member(guest.memberToken), advance: (ms) => { time += ms; } };
}

test("only a prepared member can mark Listo and one Listo leaves the room waiting", async (t) => {
  const { host, guest } = await racePair(t);
  assert.equal((await host("ready")).status, 409);
  await host("loaded");
  assert.equal((await host("ready")).status, 200);
  const { body } = await guest();
  assert.equal(body.phase, "waiting");
  assert.deepEqual(body.members.map(({ loaded, ready }) => [loaded, ready]), [[true, true], [false, false]]);
});

async function bothReady(host, guest) {
  await host("loaded");
  await guest("loaded");
  await host("ready");
  return (await guest("ready")).body;
}

test("both Listo schedule one full three-second countdown and never start twice", async (t) => {
  const { host, guest, advance } = await racePair(t);
  const scheduled = await bothReady(host, guest);
  assert.equal(scheduled.phase, "countdown");
  assert.equal(scheduled.remainingMs, 3000);
  for (const ms of [1000, 1000, 999]) {
    advance(ms);
    assert.equal((await host("ready")).body.phase, "countdown");
    await guest();
  }
  assert.equal((await guest()).body.remainingMs, 1);
  advance(1);
  const started = (await host()).body;
  assert.equal(started.phase, "started");
  advance(5000);
  assert.deepEqual((await guest("ready")).body, started);
  assert.deepEqual((await host("unavailable")).body, started);
});

test("invalidation cancels an active countdown and clears both Listo", async (t) => {
  const { host, guest, advance } = await racePair(t);
  await bothReady(host, guest);
  advance(100);
  assert.equal((await guest("unavailable")).body.phase, "waiting");
  advance(4000);
  const { body } = await host();
  assert.equal(body.phase, "waiting");
  assert(body.cancelled);
  assert(body.members.every((member) => !member.ready));
});

test("a silent member whose heartbeat expires before the deadline cannot start", async (t) => {
  const { host, guest, advance } = await racePair(t);
  await bothReady(host, guest);
  advance(1000);
  await host();
  advance(1000);
  const { body } = await host();
  assert.equal(body.phase, "waiting");
  assert(body.cancelled);
  assert.deepEqual(body.members.map(({ loaded, ready }) => [loaded, ready]), [[true, false], [false, false]]);
  assert.equal((await guest("ready")).status, 409);
});

test("a Listo sent for a cancelled countdown must be explicitly renewed", async (t) => {
  const { host, guest, advance } = await racePair(t);
  await bothReady(host, guest);
  await guest("unavailable");
  await guest("loaded");
  assert.equal((await guest("ready")).status, 409);
  const { body } = await host();
  assert.equal(body.phase, "waiting");
  assert(body.members.every((member) => !member.ready));
  await host("ready", body.revision);
  assert.equal((await guest("ready", body.revision)).body.phase, "countdown");
  advance(20);
  assert.equal((await guest()).body.remainingMs, 2980);
});
