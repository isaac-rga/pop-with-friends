"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { setTimeout: wait } = require("node:timers/promises");
const { openRuntime } = require("./support/sites-runtime.cjs");

test("two Workers share seat claims, starts, finish marks and expiration in D1", { timeout: 30000 }, async (t) => {
  const { mf, db, base, ageRaceStart, close } = await openRuntime({ dual: true });
  t.after(close);
  const a = await mf.getWorker("first");
  const b = await mf.getWorker("second");

  function call(worker, route, { body, token, method = body ? "POST" : "GET", origin = new URL(base).origin } = {}) {
    return worker.fetch(base + "api/carrera/" + route, {
      method,
      headers: {
        ...(token ? { Authorization: "Bearer " + token } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(method === "POST" && origin ? { Origin: origin } : {})
      },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
  }
  const hostName = "Anfitrión de pruebas";
  assert.equal((await call(a, "rooms", { body: { name: hostName }, origin: null })).status, 403);
  assert.equal((await call(a, "rooms", { body: { name: hostName }, origin: "https://outside.example" })).status, 403);
  const hostResponse = await call(a, "rooms", { body: { name: hostName }, origin: new URL(base).origin });
  assert.equal(hostResponse.status, 201);
  const host = await hostResponse.json();
  assert.equal(host.room.interpolateGhost, true);
  assert.equal(host.room.directGhost, undefined);
  const guestName = "Invitado de pruebas";
  const candidates = await Promise.all(Array.from({ length: 6 }, (_, index) =>
    call(index % 2 ? a : b, "join", { body: { name: guestName, invitation: host.invitation } })
  ));
  assert.equal(candidates.filter((response) => response.status === 201).length, 1);
  assert.equal(candidates.filter((response) => response.status === 409).length, 5);
  const guest = await candidates.find((response) => response.status === 201).json();
  assert.equal(guest.room.interpolateGhost, true);
  assert.equal((await call(b, "room", { token: host.invitation })).status, 401);
  for (const attempt of [
    call(a, "room"),
    call(b, "room", { token: host.resumeToken }),
    call(b, "resume", { body: { invitation: host.invitation }, token: host.memberToken }),
    call(a, "rooms")
  ]) {
    const response = await attempt;
    assert([401, 404].includes(response.status));
    assert(!Object.hasOwn(await response.json(), "members"));
  }
  const record = await db.prepare("SELECT * FROM carrera_rooms").first();
  for (const secret of [host.invitation, host.memberToken, host.resumeToken, guest.memberToken, guest.resumeToken]) {
    assert(!JSON.stringify(record).includes(secret));
  }

  const snapshot = async (worker, seat, route = "room", method = "GET") => {
    const response = await call(worker, route, { token: seat.memberToken, method });
    assert.equal(response.status, 200);
    return response.json();
  };
  assert.deepEqual((await snapshot(b, host)).members.map(({ name }) => name), [hostName, guestName]);
  const resumed = await call(b, "resume", {
    body: { invitation: host.invitation }, token: host.resumeToken
  });
  assert.equal(resumed.status, 200);
  const activeHost = await resumed.json();
  assert.equal((await call(a, "room", { token: host.memberToken })).status, 401);
  assert.equal(activeHost.room.directGhost, undefined);
  assert.equal(activeHost.room.interpolateGhost, true);
  for (const endpoint of ["consent", "poll", "offer", "answer", "ack", "close"]) {
    const direct = await call(b, "room/direct/" + endpoint, { token: activeHost.memberToken, body: {} });
    assert.equal(direct.status, 404);
  }
  assert.equal(activeHost.resumeToken, host.resumeToken);
  const earlyMark = await call(a, "room/unavailable", { body: { markMs: 350 }, token: activeHost.memberToken });
  assert.equal(earlyMark.status, 409);
  assert.equal((await earlyMark.json()).code, "race_not_started");

  await Promise.all([snapshot(a, activeHost, "room/loaded", "POST"), snapshot(b, guest, "room/loaded", "POST")]);
  const ready = await Promise.all([
    snapshot(b, activeHost, "room/ready?revision=0", "POST"), snapshot(a, guest, "room/ready?revision=0", "POST")
  ]);
  assert.equal(ready.filter(({ phase }) => phase === "countdown").length, 1);
  assert(ready.every(({ startedAtMs }) => startedAtMs === undefined));
  const countdown = JSON.parse(await db.prepare("SELECT state FROM carrera_rooms").first("state"));
  assert.equal(countdown.started, false);

  async function waitForStart(hostSeat, guestSeat) {
    for (let i = 0; i < 35; i++) {
      const pair = await Promise.all([snapshot(b, hostSeat), snapshot(a, guestSeat)]);
      if (pair.every(({ phase }) => phase === "started")) {
        return pair;
      }
      await wait(110);
    }
    assert.fail("Both Workers must observe the common start");
  }
  const [hostClock, guestClock] = await waitForStart(activeHost, guest);
  for (const clock of [hostClock, guestClock]) {
    assert.equal(clock.phase, "started");
    assert.equal(clock.startedAtMs, countdown.deadline);
    assert(clock.elapsedMs >= 0);
  }
  await wait(100);
  const laterClock = await snapshot(a, activeHost);
  assert.equal(laterClock.startedAtMs, hostClock.startedAtMs);
  assert(laterClock.elapsedMs >= hostClock.elapsedMs + 100);
  const outsider = await call(a, "room", { token: host.invitation });
  assert.equal(outsider.status, 401);
  assert.equal((await outsider.json()).startedAtMs, undefined);
  const started = JSON.parse(await db.prepare("SELECT state FROM carrera_rooms").first("state"));
  assert.equal(started.deadline, countdown.deadline);

  const { raceId } = hostClock;
  assert.equal(guestClock.raceId, raceId);
  const exchange = (worker, seat, sample, id = raceId) => call(worker, "room/ghost", {
    token: seat?.memberToken, body: { raceId: id, sample }
  });
  const pose = { room: 5, x: 288, y: 67, frame: "kid-10", face: -1 };
  const observation = { sequence: 3, life: 2, observedMs: laterClock.elapsedMs - 10, pose };
  assert.equal((await exchange(a, null, observation)).status, 401);
  assert.equal((await exchange(b, guest, observation, "otra-carrera")).status, 409);
  const ghosts = await Promise.all([
    exchange(b, guest, observation),
    exchange(a, guest, { ...observation, sequence: 2, pose: { ...pose, room: 1 } })
  ]);
  assert(ghosts.every((response) => response.ok));
  await exchange(a, guest, { ...observation, sequence: 4, life: 1, pose: { ...pose, room: 1 } });
  const rivalA = await (await exchange(a, activeHost, null)).json();
  const rivalB = await (await exchange(b, activeHost, null)).json();
  for (const { sample: { ageMs, ...rival } } of [rivalA, rivalB]) {
    assert.deepEqual(rival, observation);
    assert(ageMs >= 0 && ageMs < 2000);
  }

  assert((await exchange(a, guest, { ...observation, sequence: 12, observedMs: laterClock.elapsedMs + 1000 })).ok);
  assert((await exchange(a, guest, { ...observation, sequence: 11, pose: { ...pose, face: 1 } })).ok);
  assert.equal((await (await exchange(b, activeHost, null)).json()).sample.sequence, observation.sequence);

  const death = { ...observation, sequence: 5, observedMs: observation.observedMs + 1, pose: null };
  await exchange(a, guest, death);
  await exchange(b, guest, { ...death, sequence: 6, pose });
  const deadRival = await (await exchange(b, activeHost, null)).json();
  assert.equal(deadRival.sample.pose, null);
  assert.equal(deadRival.sample.sequence, death.sequence);

  const respawn = {
    ...observation, sequence: 7, life: 3, observedMs: observation.observedMs + 2,
    pose: { ...pose, room: 1, x: 15, frame: "kid-15" }
  };
  await exchange(b, guest, respawn);
  await exchange(a, guest, death);
  const { sample: { ageMs, ...liveRival } } = await (await exchange(a, activeHost, null)).json();
  assert.deepEqual(liveRival, respawn);
  assert(ageMs >= 0 && ageMs < 2000);

  await wait(2200);
  const intermittent = await snapshot(b, activeHost);
  assert.equal(intermittent.members[1].intermittent, true);
  assert.equal(intermittent.result.members[1].outcome, "racing");
  await snapshot(a, guest); // Sala accepts on one Worker even if the caller loses the reply.
  assert((await exchange(b, guest, observation)).ok);
  assert.equal((await (await exchange(a, activeHost, null)).json()).sample, undefined);
  const restored = await snapshot(b, activeHost);
  assert.equal(restored.startedAtMs, hostClock.startedAtMs);
  assert.equal(restored.members[1].intermittent, undefined);
  assert.deepEqual(restored.result, intermittent.result);

  const report = (worker, member, markMs) => call(worker, "room/finish", {
    body: { markMs }, token: member.memberToken
  });
  const replies = await Promise.all([
    report(b, activeHost, 42350), report(a, activeHost, 42400),
    report(a, guest, 42449.5), report(b, guest, 42390)
  ]);
  for (const reply of replies) {
    assert.equal(reply.status, 200);
  }
  const reported = await Promise.all(replies.map((reply) => reply.json()));
  const hostMark = reported[0].members[0].markMs;
  assert([42350, 42400].includes(hostMark));
  assert.equal(reported[1].members[0].markMs, hostMark);
  const guestMark = reported[2].members[1].markMs;
  assert([42449.5, 42390].includes(guestMark));
  assert.equal(reported[3].members[1].markMs, guestMark);
  const tie = {
    outcome: "tie",
    members: [
      { role: "host", name: hostName, outcome: "finished", markTenths: 424 },
      { role: "guest", name: guestName, outcome: "finished", markTenths: 424 }
    ]
  };
  for (const [worker, member] of [[b, activeHost], [a, guest]]) {
    const room = await snapshot(worker, member);
    assert.deepEqual(room.members.map(({ markMs }) => markMs), [hostMark, guestMark]);
    assert.deepEqual(room.result, tie);
  }
  const duplicate = await report(a, activeHost, 350);
  assert.equal(duplicate.status, 200);
  assert.deepEqual((await duplicate.json()).result, tie);
  for (const token of [undefined, host.invitation, host.resumeToken, host.memberToken]) {
    const response = await call(b, "room", { token });
    assert.equal(response.status, 401);
    const body = await response.json();
    assert(!Object.hasOwn(body, "members"));
    assert(!Object.hasOwn(body, "result"));
  }
  assert.equal((await call(b, "resume", {
    body: { invitation: host.invitation }, token: guest.resumeToken
  })).status, 410);
  await snapshot(a, guest, "room/unavailable", "POST");
  const afterDeparture = await snapshot(b, activeHost);
  const departed = afterDeparture.members[1];
  assert.equal(departed.connected, false);
  assert.equal(departed.markMs, guestMark);
  assert.deepEqual(afterDeparture.result, tie);

  const newHostResponse = await call(a, "rooms", { body: { name: hostName } });
  assert.equal(newHostResponse.status, 201);
  const newHost = await newHostResponse.json();
  // Represent a waiting room persisted by the previous release.
  await db.prepare(`
    UPDATE carrera_rooms SET state = json_remove(state, '$.interpolateGhost'), version = version + 1
    WHERE host_seat = ?
  `).bind(createHash("sha256").update(newHost.memberToken).digest("hex")).run();
  const newGuestResponse = await call(b, "join", { body: { name: guestName, invitation: newHost.invitation } });
  assert.equal(newGuestResponse.status, 201);
  const newGuest = await newGuestResponse.json();
  assert.equal(newGuest.room.interpolateGhost, undefined);
  await Promise.all([
    snapshot(b, newHost, "room/loaded", "POST"), snapshot(a, newGuest, "room/loaded", "POST")
  ]);
  await Promise.all([
    snapshot(a, newHost, "room/ready?revision=0", "POST"), snapshot(b, newGuest, "room/ready?revision=0", "POST")
  ]);
  const [newRace] = await waitForStart(newHost, newGuest);
  assert.equal(newRace.interpolateGhost, undefined);
  const legacy = { ...observation, sequence: 1, observedMs: newRace.elapsedMs };
  for (const sample of [legacy, { ...legacy, sequence: 2 }]) {
    assert((await exchange(a, newGuest, sample, newRace.raceId)).ok);
  }
  assert.equal((await (await exchange(b, newHost, null, newRace.raceId)).json()).sample.sequence, 2);
  const departure = await snapshot(b, newHost, "room/unavailable", "POST");
  assert.deepEqual(departure.result, {
    outcome: "pending",
    members: [
      { role: "host", name: hostName, outcome: "unfinished" },
      { role: "guest", name: guestName, outcome: "racing" }
    ]
  });
  const [lateAfterDeparture, readAfterDeparture, duplicateDeparture] = await Promise.all([
    report(a, newHost, 600), snapshot(a, newHost, "room/result"), snapshot(b, newHost, "room/unavailable", "POST")
  ]);
  assert.equal(lateAfterDeparture.status, 410);
  assert.deepEqual(readAfterDeparture.result, departure.result);
  assert.deepEqual(duplicateDeparture.result, departure.result);
  assert.equal((await call(b, "room/result", { token: newHost.resumeToken })).status, 401);

  assert.equal((await ageRaceStart(newRace.startedAtMs, 600000)).meta.changes, 1);
  const [lateMark, expired] = await Promise.all([report(a, newGuest, 599999), snapshot(b, newGuest)]);
  assert.equal(lateMark.status, 200);
  assert(expired.elapsedMs >= 600000);
  assert.equal(expired.timedOut, true);
  assert.equal(expired.members[1].connected, true);
  const noWinner = {
    outcome: "no_winner",
    members: departure.result.members.map((member) => ({ ...member, outcome: "unfinished" }))
  };
  assert.deepEqual(expired.result, noWinner);
  assert.deepEqual((await lateMark.json()).result, noWinner);
  assert.deepEqual((await snapshot(b, newHost, "room/result")).result, noWinner);
  assert.deepEqual((await snapshot(a, newGuest, "room/unavailable", "POST")).result, noWinner);

  // Inject a past expiry via the test binding to verify both logical and physical TTL.
  await db.prepare("UPDATE carrera_rooms SET expires_at = 0").run();
  assert.equal((await call(a, "room", { token: activeHost.memberToken })).status, 401);
  await b.scheduled();
  assert.equal(await db.prepare("SELECT count(*) AS n FROM carrera_rooms").first("n"), 0);

  const page = await a.fetch(base);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Entrar a Carrera/);
  assert.equal((await b.fetch(base + "assets/maps/level1.json")).status, 200);
  assert.equal((await b.fetch(base + ".openai/hosting.json")).status, 404);

  // Miniflare forwards this HTTPS request to the compiled Worker with its given origin.
  const hostedOrigin = "https://carrera.example";
  const hostedRoom = await mf.dispatchFetch(hostedOrigin + "/api/carrera/rooms", {
    method: "POST",
    headers: { Origin: hostedOrigin, "Content-Type": "application/json" },
    body: JSON.stringify({ name: hostName })
  });
  assert.equal(hostedRoom.status, 201);
  const { room } = await hostedRoom.json();
  assert.equal(room.interpolateGhost, true);
  assert.equal(room.directGhost, undefined);
});

test("anonymous admissions share a rolling limit and never exceed the retained room cap", { timeout: 30000 }, async (t) => {
  const { mf, db, base, close } = await openRuntime({ dual: true });
  t.after(close);
  const a = await mf.getWorker("first");
  const b = await mf.getWorker("second");
  function create(worker) {
    return worker.fetch(base + "api/carrera/rooms", {
      method: "POST",
      headers: { Origin: new URL(base).origin, "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Prueba" })
    });
  }
  const replies = await Promise.all(Array.from({ length: 16 }, (_, i) => create(i % 2 ? a : b)));
  assert.equal(replies.filter((response) => response.status === 201).length, 12);
  const blocked = replies.filter((response) => response.status === 429);
  assert.equal(blocked.length, 4);
  for (const response of blocked) {
    assert.equal(response.headers.get("retry-after"), "60");
    assert.equal((await response.json()).code, "creation_rate_limited");
  }

  await db.prepare("UPDATE carrera_rooms SET created_at = created_at - 61000").run();
  assert.equal((await create(b)).status, 201);
  const existing = await db.prepare("SELECT expires_at FROM carrera_rooms LIMIT 1").first("expires_at");
  // Seed reserved capacity without creating real credentials, then expire one row.
  await db.prepare(`
    WITH RECURSIVE slots(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM slots WHERE n < 115)
    INSERT INTO carrera_rooms (id, state, expires_at) SELECT 'fixture-' || n, '{}', ? FROM slots
  `).bind(existing).run();
  assert.equal(await db.prepare("SELECT count(*) AS n FROM carrera_rooms").first("n"), 128);
  assert.equal((await create(a)).status, 503);
  await db.prepare("UPDATE carrera_rooms SET expires_at = 0 WHERE id = 'fixture-1'").run();
  assert.equal((await create(b)).status, 201);
  assert.equal(await db.prepare("SELECT count(*) AS n FROM carrera_rooms").first("n"), 128);
  assert.equal(await db.prepare("SELECT count(*) AS n FROM carrera_rooms WHERE id = 'fixture-1'").first("n"), 0);
});
