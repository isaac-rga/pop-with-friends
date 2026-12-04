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
  assert.deepEqual(await snapshot.json(), { members: [{ role: "host", name: "Anfitrión de prueba" }] });
});

test("guest joins via invitation and both independent credentials read the same two roles", async (t) => {
  const origin = await serve(t);
  const host = await (await post(`${origin}/api/carrera/rooms`, { name: "Anfitrión de prueba" })).json();
  const joined = await post(`${origin}/api/carrera/invitations/${host.invitation}/join`, { name: "Invitado de prueba" });
  assert.equal(joined.status, 201);
  const guest = await joined.json();
  assert.notEqual(guest.memberToken, host.memberToken);
  assert.equal(guest.invitation, undefined);
  const expected = { members: [
    { role: "host", name: "Anfitrión de prueba" },
    { role: "guest", name: "Invitado de prueba" }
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
  assert.deepEqual(host.room.members, [{ role: "host", name }]);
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
