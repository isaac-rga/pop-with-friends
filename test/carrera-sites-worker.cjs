"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHash, randomBytes } = require("node:crypto");
const { setTimeout: wait } = require("node:timers/promises");
const { openRuntime, provisionTrial, trialConfiguration } = require("./support/sites-runtime.cjs");

function roomRequest(worker, base, route, { body, token, method = body ? "POST" : "GET",
  origin = new URL(base).origin } = {}) {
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

const recoveryProof = () => randomBytes(32).toString("base64url");
const trialEntry = (name, invitation, proof = recoveryProof()) => ({
  name, invitation, recoveryHash: createHash("sha256").update(proof).digest("hex")
});

function redeemTrial(worker, base, role, invitation, options) {
  return roomRequest(worker, base, "trial/" + role, { body: trialEntry(role, invitation), ...options });
}

test("the bound host provisions a fresh D1 trial for two clients and each invitation works once", async (t) => {
  const { host, guest, bindings } = trialConfiguration();
  const { mf, db, base, close } = await openRuntime({ dual: true, https: true, bindings });
  t.after(close);
  const a = await mf.getWorker("first");
  const b = await mf.getWorker("second");
  assert.equal((await redeemTrial(b, base, "guest", guest)).status, 404);
  assert.equal((await redeemTrial(a, base, "host", guest)).status, 404);
  assert.equal((await redeemTrial(a, base, "host", "x".repeat(32))).status, 404);
  assert.equal((await redeemTrial(a, base, "host", host, { origin: "https://outside.example" })).status, 403);
  assert.equal((await redeemTrial(a, base.replace("https:", "http:"), "host", host)).status, 403);
  const admission = () => db.prepare(`
    SELECT host_invitation, guest_invitation, expires_at FROM carrera_trial_admission
  `).first();
  assert.equal(await admission(), null);

  const hostClaims = await Promise.all([a, b].map((worker) => redeemTrial(worker, base, "host", host)));
  assert.deepEqual(hostClaims.map(({ status }) => status).sort(), [201, 404]);
  const hostSeat = await hostClaims.find(({ ok }) => ok).json();
  assert.equal(hostSeat.role, "host");
  assert.equal(hostSeat.room.trialRoom, true);
  assert.deepEqual(await admission(), {
    host_invitation: bindings.CARRERA_TRIAL_HOST_INVITATION_SHA256,
    guest_invitation: bindings.CARRERA_TRIAL_GUEST_INVITATION_SHA256,
    expires_at: Number(bindings.CARRERA_TRIAL_EXPIRES_AT_MS)
  });

  const guestClaims = await Promise.all([b, a].map((worker) => redeemTrial(worker, base, "guest", guest)));
  assert.deepEqual(guestClaims.map(({ status }) => status).sort(), [201, 404]);
  const guestSeat = await guestClaims.find(({ ok }) => ok).json();
  assert.equal(guestSeat.role, "guest");
  for (const seat of [hostSeat, guestSeat]) {
    for (const secret of [host, guest, ...Object.values(bindings)]) {
      assert(!JSON.stringify(seat).includes(secret));
    }
  }
  assert.equal((await redeemTrial(a, base, "host", host)).status, 404);
  assert.equal((await redeemTrial(b, base, "guest", guest)).status, 404);
});

test("a fresh pair rotates only after the trial window and room expire, and retired invitations stay spent", async (t) => {
  const first = trialConfiguration();
  const next = trialConfiguration();
  const mixed = trialConfiguration();
  const { mf, db, base, close } = await openRuntime({
    https: true, bindings: first.bindings, additionalBindings: {
      second: next.bindings,
      mixed: {
        ...mixed.bindings,
        CARRERA_TRIAL_HOST_INVITATION_SHA256: first.bindings.CARRERA_TRIAL_GUEST_INVITATION_SHA256
      }
    }
  });
  t.after(close);
  const a = await mf.getWorker("first");
  const b = await mf.getWorker("second");
  const ordinary = await (await roomRequest(a, base, "rooms", { body: { name: "Normal" } })).json();
  const initial = await redeemTrial(a, base, "host", first.host);
  assert.equal(initial.status, 201);
  const hostSeat = await initial.json();
  assert.equal((await redeemTrial(b, base, "host", next.host)).status, 404);
  // A worker with the next configuration still accepts the authorized guest of the active window.
  assert.equal((await redeemTrial(b, base, "guest", first.guest)).status, 201);

  const setAdmissionExpiry = (expiry) => db.prepare("UPDATE carrera_trial_admission SET expires_at = ?").bind(expiry).run();
  const expireTrialRooms = () => db.prepare(`
    UPDATE carrera_rooms SET expires_at = 1 WHERE json_extract(state, '$.trialRoom') = 1
  `).run();

  await setAdmissionExpiry(1);
  assert.equal((await redeemTrial(b, base, "host", next.host)).status, 404);
  assert.equal((await roomRequest(b, base, "room", { token: hostSeat.memberToken })).status, 200);
  await setAdmissionExpiry(Number(first.bindings.CARRERA_TRIAL_EXPIRES_AT_MS));
  await expireTrialRooms();
  assert.equal((await redeemTrial(b, base, "host", next.host)).status, 404);

  await setAdmissionExpiry(1);
  assert.equal((await redeemTrial(a, base, "host", first.host)).status, 404);
  assert.equal((await redeemTrial(b, base, "host", next.host)).status, 201);
  assert.equal((await redeemTrial(b, base, "guest", first.guest)).status, 404);
  assert.equal((await redeemTrial(a, base, "guest", next.guest)).status, 201);
  await setAdmissionExpiry(1);
  await expireTrialRooms();
  assert.equal((await redeemTrial(a, base, "host", first.host)).status, 404);
  const mixedWorker = await mf.getWorker("mixed");
  assert.equal((await redeemTrial(mixedWorker, base, "host", first.guest)).status, 404);
  assert.equal((await roomRequest(b, base, "room", { token: ordinary.memberToken })).status, 200);
});

test("trial provisioning fails closed with absent, malformed or out-of-window bindings", { timeout: 30000 }, async (t) => {
  const { host, guest, bindings } = trialConfiguration();
  const guestKey = "CARRERA_TRIAL_GUEST_INVITATION_SHA256";
  const expiryKey = "CARRERA_TRIAL_EXPIRES_AT_MS";
  const { [guestKey]: guestHash, ...missingGuest } = bindings;
  const configurations = [
    ["missing guest hash", missingGuest],
    ["invalid guest hash", { ...bindings, [guestKey]: "A" + guestHash.slice(1) }],
    ["equal hashes", { ...bindings, [guestKey]: bindings.CARRERA_TRIAL_HOST_INVITATION_SHA256 }],
    ["malformed expiry", { ...bindings, [expiryKey]: bindings[expiryKey] + "e0" }],
    ["expired binding", { ...bindings, [expiryKey]: String(Date.now() - 1000) }],
    ["expiry beyond 15 minutes", { ...bindings, [expiryKey]: String(Date.now() + 16 * 60 * 1000) }]
  ];
  for (const [name, settings] of configurations) {
    await t.test(name, async () => {
      const { mf, db, base, close } = await openRuntime({ https: true, bindings: settings });
      try {
        const worker = await mf.getWorker("first");
        const response = await redeemTrial(worker, base, "host", host);
        assert.equal(response.status, 404);
        assert.equal((await response.json()).code, "invalid_invitation");
        assert.equal((await redeemTrial(worker, base, "guest", guest)).status, 404);
        assert.equal(await db.prepare("SELECT slot FROM carrera_trial_admission").first(), null);
      } finally {
        await close();
      }
    });
  }
});

test("only the preauthorized host can create one HTTPS trial room across two Workers", async (t) => {
  const { mf, db, base, close } = await openRuntime({ dual: true, https: true });
  t.after(close);
  const a = await mf.getWorker("first");
  const b = await mf.getWorker("second");
  const proof = recoveryProof();
  const host = (worker, invitation, options) => roomRequest(worker, base, "trial/host", {
    body: trialEntry("Prueba", invitation, proof), ...options
  });
  const unknown = "x".repeat(32);
  assert.equal((await host(a, unknown)).status, 404);
  const invitations = await provisionTrial(db);
  assert.equal((await host(b, invitations.guest)).status, 404);
  assert.equal((await host(a, unknown)).status, 404);
  assert.equal((await host(b, invitations.host, { origin: "https://outside.example" })).status, 403);
  const insecure = base.replace("https:", "http:");
  assert.equal((await roomRequest(a, insecure, "trial/host", {
    body: trialEntry("Prueba", invitations.host, proof)
  })).status, 403);
  const responses = await Promise.all([host(a, invitations.host), host(b, invitations.host)]);
  assert.deepEqual(responses.map(({ status }) => status).sort(), [201, 404]);
  const created = responses.find(({ ok }) => ok);
  assert.match(created.headers.get("cache-control"), /no-store/);
  const seat = await created.json();
  assert.equal(seat.role, "host");
  assert.equal(seat.room.trialRoom, true);
  assert.equal(seat.room.interpolateGhost, true);
  assert.equal(seat.room.directGhost, undefined);
  assert.equal(Object.hasOwn(seat, "invitation"), false);
  assert.equal(Object.hasOwn(seat, "resumeToken"), false);
  assert.equal((await host(a, invitations.host)).status, 404);
  const restored = await roomRequest(b, base, "trial/resume", { token: proof, method: "POST" });
  assert.equal(restored.status, 200);
  const reconnected = await restored.json();
  assert.equal(reconnected.role, "host");
  assert(reconnected.memberToken !== seat.memberToken);
  assert.equal((await roomRequest(b, base, "room", { token: seat.memberToken })).status, 401);
  assert.equal((await roomRequest(b, insecure, "room", { token: reconnected.memberToken })).status, 403);
  assert.equal((await roomRequest(b, base, "room", { token: reconnected.memberToken })).status, 200);

  const ordinary = await Promise.all(Array.from({ length: 13 }, (_, index) =>
    roomRequest(index % 2 ? a : b, base, "rooms", { body: { name: "Normal" } })
  ));
  assert.equal(ordinary.filter(({ status }) => status === 201).length, 12);
  assert.equal(ordinary.filter(({ status }) => status === 429).length, 1);
});

test("the guest invitation claims its trial seat once and the reserved seat recovers independently", { timeout: 30000 }, async (t) => {
  const { mf, db, base, close } = await openRuntime({ dual: true, https: true });
  t.after(close);
  const a = await mf.getWorker("first");
  const b = await mf.getWorker("second");
  const invitations = await provisionTrial(db);
  const proofs = { host: recoveryProof(), guest: recoveryProof() };
  const redeem = (worker, role, invitation) => roomRequest(worker, base, "trial/" + role, {
    body: trialEntry(role === "host" ? "Anfitrión" : "Invitada", invitation, proofs[role])
  });
  const ordinary = await (await roomRequest(a, base, "rooms", { body: { name: "Normal" } })).json();
  assert.equal(ordinary.room.trialRoom, undefined);
  assert.equal((await redeem(b, "guest", invitations.guest)).status, 404);
  const created = await redeem(a, "host", invitations.host);
  assert.equal(created.status, 201);
  const host = await created.json();
  assert.equal((await redeem(b, "guest", invitations.host)).status, 404);
  assert.equal((await redeem(a, "guest", ordinary.invitation)).status, 404);
  assert.equal((await roomRequest(a, base, "trial/guest", {
    body: trialEntry("Invitada", invitations.guest, proofs.host)
  })).status, 400);
  assert.equal((await roomRequest(a, base, "join", {
    body: { name: "Fuera del ensayo", invitation: invitations.guest }
  })).status, 404);
  const attempts = await Promise.all(Array.from({ length: 6 }, (_, index) =>
    redeem(index % 2 ? a : b, "guest", invitations.guest)
  ));
  assert.equal(attempts.filter(({ status }) => status === 201).length, 1);
  assert.equal(attempts.filter(({ status }) => status === 404).length, 5);
  const guest = await attempts.find(({ ok }) => ok).json();
  assert.equal(guest.role, "guest");
  assert.equal(guest.room.trialRoom, true);
  assert.equal(Object.hasOwn(guest, "invitation"), false);
  assert.deepEqual(guest.room.members.map(({ role, name }) => [role, name]),
    [["host", "Anfitrión"], ["guest", "Invitada"]]);

  const resume = (worker, token) => roomRequest(worker, base, "trial/resume", { token, method: "POST" });
  assert.equal((await resume(a, ordinary.resumeToken)).status, 401);
  assert.equal((await resume(b, guest.memberToken)).status, 401);
  assert.equal((await resume(a, invitations.guest)).status, 401);
  const recovered = await resume(b, proofs.guest);
  assert.equal(recovered.status, 200);
  const activeGuest = await recovered.json();
  assert(activeGuest.memberToken !== guest.memberToken);
  assert.equal(Object.hasOwn(activeGuest, "resumeToken"), false);
  assert.equal(activeGuest.role, "guest");
  assert.equal((await roomRequest(a, base, "room", { token: guest.memberToken })).status, 401);
  assert.equal((await roomRequest(a, base, "room", { token: host.memberToken })).status, 200);
  assert.equal((await roomRequest(b, base, "room", { token: activeGuest.memberToken })).status, 200);

  // Reservation expiration may free the seat in the room machine, never the used invitation.
  await db.prepare(`
    UPDATE carrera_rooms SET state = json_set(state, '$.members[1].availableUntil', 0), version = version + 1
    WHERE guest_seat IS NOT NULL
  `).run();
  assert.equal((await roomRequest(a, base, "room", { token: activeGuest.memberToken })).status, 401);
  assert.equal((await redeem(b, "guest", invitations.guest)).status, 404);

  await db.prepare("DELETE FROM carrera_trial_admission").run();
  assert.equal((await resume(a, proofs.host)).status, 200);
});

test("migration preserves an existing room and trial admission fails closed without current authorization", async (t) => {
  let existing;
  const attempt = (worker, base, role, invitation) => roomRequest(worker, base, "trial/" + role, {
    body: trialEntry("Prueba", invitation)
  });
  const unknown = "x".repeat(32);
  const { mf, db, base, close } = await openRuntime({
    https: true,
    beforeTrialMigration: async ({ mf, base }) => {
      const worker = await mf.getWorker("first");
      assert.equal((await attempt(worker, base, "host", unknown)).status, 503);
      const created = await roomRequest(worker, base, "rooms", { body: { name: "Previa" } });
      assert.equal(created.status, 201);
      existing = await created.json();
    }
  });
  t.after(close);
  const worker = await mf.getWorker("first");
  assert.equal((await attempt(worker, base, "host", unknown)).status, 404);
  assert.equal((await attempt(worker, base, "guest", unknown)).status, 404);
  assert.equal((await roomRequest(worker, base, "rooms", {
    body: { name: "Modo falsificado", trialRoom: true, directGhost: true }
  })).status, 400);
  const ordinaryGuest = await roomRequest(worker, base, "join?trialRoom=true&directGhost=true", {
    body: { name: "Invitada normal", invitation: existing.invitation }
  });
  assert.equal(ordinaryGuest.status, 201);
  const { room } = await ordinaryGuest.json();
  assert.equal(room.trialRoom, undefined);
  assert.equal(room.directGhost, undefined);
  assert.equal((await roomRequest(worker, base, "room", { token: existing.memberToken })).status, 200);
  assert.equal((await roomRequest(worker, base, "trial/invitations", { body: {} })).status, 404);

  const invitations = await provisionTrial(db, Date.now() - 1000);
  assert.equal((await attempt(worker, base, "host", invitations.host)).status, 404);
  await db.prepare("UPDATE carrera_trial_admission SET expires_at = ?").bind(Date.now() + 60000).run();
  assert.equal((await attempt(worker, base, "host", invitations.host)).status, 201);
  await db.prepare("UPDATE carrera_trial_admission SET expires_at = ?").bind(Date.now() - 1000).run();
  assert.equal((await attempt(worker, base, "guest", invitations.guest)).status, 404);
});

test("admission expiry leaves both seats able to start and finish on the HTTPS Worker", { timeout: 30000 }, async (t) => {
  const { mf, db, base, close } = await openRuntime({ dual: true, https: true });
  t.after(close);
  const invitations = await provisionTrial(db);
  const seats = [];
  for (const [role, workerName] of [["host", "first"], ["guest", "second"]]) {
    const worker = await mf.getWorker(workerName);
    const proof = recoveryProof();
    const redeemed = await roomRequest(worker, base, "trial/" + role, {
      body: trialEntry(role, invitations[role], proof)
    });
    assert.equal(redeemed.status, 201);
    seats.push({ worker, proof, ...await redeemed.json() });
  }
  const admission = await db.prepare("SELECT * FROM carrera_trial_admission").first();
  const rooms = await db.prepare("SELECT * FROM carrera_rooms").all();
  const persisted = JSON.stringify([admission, rooms.results]);
  for (const token of [...Object.values(invitations), ...seats.flatMap(({ memberToken, proof }) => [memberToken, proof])]) {
    assert(!persisted.includes(token));
  }
  const callBoth = (route, options) => Promise.all(seats.map(async ({ worker, memberToken }) => {
    const response = await roomRequest(worker, base, route, { token: memberToken, ...options });
    assert.equal(response.status, 200);
    return response.json();
  }));
  await callBoth("room/loaded", { method: "POST" });
  const ready = await callBoth("room/ready?revision=0", { method: "POST" });
  assert(ready.some(({ phase }) => phase === "countdown"));
  let started;
  for (let i = 0; i < 40; i++) {
    const pair = await callBoth("room");
    if (pair.every(({ phase }) => phase === "started")) {
      started = pair;
      break;
    }
    await wait(100);
  }
  assert(started);
  assert.equal(started[0].startedAtMs, started[1].startedAtMs);
  assert.equal(started[0].raceId, started[1].raceId);
  await db.prepare("UPDATE carrera_trial_admission SET expires_at = ?").bind(Date.now() - 1000).run();
  const { worker, memberToken } = seats[0];
  assert.equal((await roomRequest(worker, base, "room/direct/consent", { token: memberToken, body: {} })).status, 404);
  await callBoth("room/finish", { body: { markMs: 3500 } });
  const [host, guest] = await callBoth("room/result");
  assert.deepEqual(host.result, guest.result);
  assert.equal(host.result.outcome, "tie");
  assert(host.result.members.every(({ outcome }) => outcome === "finished"));
});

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
