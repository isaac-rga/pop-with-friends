"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { setTimeout: wait } = require("node:timers/promises");
const { openRuntime, identity } = require("./support/sites-runtime.cjs");

test("two workerd Workers use shared D1 to claim seats, commit one start and prune expired rooms", { timeout: 30000 }, async (t) => {
  const { mf, db, base, close } = await openRuntime({ dual: true });
  t.after(close);
  const a = await mf.getWorker("first");
  const b = await mf.getWorker("second");

  function call(worker, user, route, { body, token, method = body ? "POST" : "GET", origin } = {}) {
    return worker.fetch(base + "api/carrera/" + route, {
      method,
      headers: {
        ...(user ? identity(user) : {}),
        ...(token ? { Authorization: "Bearer " + token } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(origin ? { Origin: origin } : {})
      },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
  }
  const hostName = "Anfitrión de pruebas";
  assert.equal((await call(a, null, "rooms", { body: { name: hostName } })).status, 401);
  assert.equal((await call(a, "host", "rooms", { body: { name: hostName }, origin: "https://outside.example" })).status, 403);
  const hostResponse = await call(a, "host", "rooms", { body: { name: hostName }, origin: new URL(base).origin });
  assert.equal(hostResponse.status, 201);
  const host = await hostResponse.json();
  const guestName = "Invitado de pruebas";
  const candidates = await Promise.all(Array.from({ length: 6 }, (_, index) =>
    call(index % 2 ? a : b, "guest-" + index, "join", { body: { name: guestName, invitation: host.invitation } })
  ));
  assert.equal(candidates.filter((response) => response.status === 201).length, 1);
  assert.equal(candidates.filter((response) => response.status === 409).length, 5);
  const guest = await candidates.find((response) => response.status === 201).json();
  assert.equal((await call(b, "third", "room", { token: host.invitation })).status, 401);
  const record = await db.prepare("SELECT * FROM carrera_rooms").first();
  for (const secret of [host.invitation, host.memberToken, host.resumeToken, guest.memberToken, guest.resumeToken]) {
    assert(!JSON.stringify(record).includes(secret));
  }

  const snapshot = async (worker, seat, route = "room", method = "GET") => {
    const response = await call(worker, seat.role, route, { token: seat.memberToken, method });
    assert.equal(response.status, 200);
    return response.json();
  };
  assert.deepEqual((await snapshot(b, host)).members.map(({ name }) => name), [hostName, guestName]);
  const resumed = await call(b, "host", "resume", {
    body: { invitation: host.invitation }, token: host.resumeToken
  });
  assert.equal(resumed.status, 200);
  const activeHost = await resumed.json();
  assert.equal((await call(a, "host", "room", { token: host.memberToken })).status, 401);
  assert.equal(activeHost.resumeToken, host.resumeToken);

  await Promise.all([snapshot(a, activeHost, "room/loaded", "POST"), snapshot(b, guest, "room/loaded", "POST")]);
  const ready = await Promise.all([
    snapshot(b, activeHost, "room/ready?revision=0", "POST"), snapshot(a, guest, "room/ready?revision=0", "POST")
  ]);
  assert.equal(ready.filter(({ phase }) => phase === "countdown").length, 1);
  const countdown = (await db.prepare("SELECT state FROM carrera_rooms").first("state"));
  assert.equal(JSON.parse(countdown).started, false);

  const startObservations = [];
  for (let i = 0; i < 35 && !startObservations.length; i++) {
    const pair = await Promise.all([snapshot(b, activeHost), snapshot(a, guest)]);
    if (pair.some(({ phase }) => phase === "started")) {
      startObservations.push(...pair);
    } else {
      await wait(110);
    }
  }
  assert(startObservations.some(({ phase }) => phase === "started"));
  assert.equal((await snapshot(b, activeHost)).phase, "started");
  const started = JSON.parse(await db.prepare("SELECT state FROM carrera_rooms").first("state"));
  assert.equal(started.deadline, JSON.parse(countdown).deadline);
  assert.equal((await call(b, "guest", "resume", {
    body: { invitation: host.invitation }, token: guest.resumeToken
  })).status, 410);
  await snapshot(a, guest, "room/unavailable", "POST");
  assert.equal((await snapshot(b, activeHost)).members[1].connected, false);

  // Inject a past expiry via the test binding to verify both logical and physical TTL.
  await db.prepare("UPDATE carrera_rooms SET expires_at = 0").run();
  assert.equal((await call(a, "host", "room", { token: activeHost.memberToken })).status, 401);
  await b.scheduled();
  assert.equal(await db.prepare("SELECT count(*) AS n FROM carrera_rooms").first("n"), 0);

  const page = await a.fetch(base);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Entrar a Carrera/);
  assert.equal((await b.fetch(base + "assets/maps/level1.json")).status, 200);
  assert.equal((await b.fetch(base + ".openai/hosting.json")).status, 404);
});
