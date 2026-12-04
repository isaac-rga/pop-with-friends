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
  assert.deepEqual(await snapshot.json(), { phase: "waiting", members: [{ role: "host", name: "Anfitrión de prueba", loaded: false, ready: false, connected: true }] });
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
    { role: "host", name: "Anfitrión de prueba", loaded: false, ready: false, connected: true },
    { role: "guest", name: "Invitado de prueba", loaded: false, ready: false, connected: true }
  ] };
  for (const token of [host.memberToken, guest.memberToken]) {
    const response = await fetch(`${origin}/api/carrera/room`, { headers: { Authorization: `Bearer ${token}` } });
    assert.deepEqual(await response.json(), expected);
  }
});

test("enabling the local trial designates only the first Sala for both seats", async (t) => {
  const origin = await serve(t, { ghostTestRoom: true });
  const base = origin + "/api/carrera";
  const create = async (name) => (await (await post(base + "/rooms", { name })).json());
  assert.equal((await post(base + "/rooms", { name: "Sala falsa", interpolateGhost: true })).status, 400);
  const designated = await create("Primera Sala");
  const ordinary = await create("Segunda Sala");
  assert.equal(designated.room.interpolateGhost, true);
  assert.equal(designated.room.directGhost, true);
  assert.equal(ordinary.room.interpolateGhost, undefined);
  assert.equal(ordinary.room.directGhost, undefined);

  for (const host of [designated, ordinary]) {
    const guest = await (await post(base + "/invitations/" + host.invitation + "/join", { name: "Invitado" })).json();
    assert.equal(guest.room.directGhost, host.room.directGhost);
    for (const seat of [host, guest]) {
      const response = await fetch(base + "/room", { headers: { Authorization: "Bearer " + seat.memberToken } });
      assert.equal((await response.json()).interpolateGhost, host.room.interpolateGhost);
    }
  }
  function consent(host, requestOrigin = origin) {
    return fetch(base + "/room/direct/consent", {
      method: "POST",
      headers: {
        ...(requestOrigin ? { Origin: requestOrigin } : {}),
        Authorization: "Bearer " + host.memberToken, "Content-Type": "application/json"
      },
      body: JSON.stringify({ accepted: true, revision: 1 })
    });
  }
  assert.equal((await consent(ordinary)).status, 404);
  assert.equal((await consent(designated, "https://outside.example")).status, 403);
  assert.equal((await consent(designated, null)).status, 403);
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
  assert.deepEqual(host.room.members, [{ role: "host", name, loaded: false, ready: false, connected: true }]);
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

async function racePair(t, options) {
  let time = 0;
  const origin = await serve(t, { now: () => time, ...options });
  const base = origin + "/api/carrera";
  const host = await (await post(base + "/rooms", { name: "Anfitrión" })).json();
  const guest = await (await post(base + "/invitations/" + host.invitation + "/join", { name: "Invitado" })).json();
  function member(token) {
    return async (action, revision = 0, body) => {
      const route = action ? "/" + action : "";
      const response = await fetch(base + "/room" + route + (action === "ready" ? "?revision=" + revision : ""), {
        method: action && action !== "result" ? "POST" : "GET",
        headers: {
          Authorization: "Bearer " + token,
          ...(action?.startsWith("direct/") ? { Origin: origin } : {}),
          ...(body ? { "Content-Type": "application/json" } : {})
        },
        ...(body ? { body: JSON.stringify(body) } : {})
      });
      return { status: response.status, body: await response.json(), cache: response.headers.get("cache-control") };
    };
  }
  return {
    host: member(host.memberToken), guest: member(guest.memberToken), advance: (ms) => { time += ms; },
    resume: async (role, token) => {
      const response = await fetch(base + "/invitations/" + host.invitation + "/resume", {
        method: "POST", headers: { Authorization: "Bearer " + (token ?? { host, guest }[role].resumeToken) }
      });
      return { status: response.status, body: await response.json() };
    },
    join: () => post(base + "/invitations/" + host.invitation + "/join", { name: "Nuevo invitado" }),
    member, hostToken: host.memberToken
  };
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

async function startRace({ host, guest, advance }) {
  await bothReady(host, guest);
  for (let i = 0; i < 3; i++) {
    advance(1000);
    await host();
    await guest();
  }
  assert.equal((await host()).body.phase, "started");
}

function consentSequence() {
  let revision = 0;
  return (seat, accepted = true) => seat("direct/consent", 0, { accepted, revision: ++revision });
}

test("only the two current seats of the test Sala can consent to direct Ghost", async (t) => {
  const ordinary = await racePair(t);
  const consent = consentSequence();
  assert.equal((await consent(ordinary.host)).status, 404);

  const pair = await racePair(t, { ghostTestRoom: true });
  const { host, guest, member, resume, advance } = pair;
  assert.equal((await consent(member())).status, 401);
  assert.equal((await consent(host, "yes")).status, 400);
  assert.equal((await consent(host)).status, 200);
  assert.equal((await consent(guest)).status, 200);
  await guest("unavailable");
  const recovered = await resume("guest");
  const currentGuest = member(recovered.body.memberToken);
  assert.equal((await consent(guest)).status, 401);
  await startRace({ host, guest: currentGuest, advance });
  const { raceId } = (await host()).body;
  const poll = () => host("direct/poll", 0, { raceId, attemptId: null });
  assert.deepEqual((await poll()).body, {});
  assert.equal((await consent(currentGuest, false)).status, 200);
  assert.equal((await currentGuest("direct/consent", 0, { accepted: true, revision: 1 })).status, 409);
  assert.deepEqual((await poll()).body, {});
  assert.equal((await consent(currentGuest)).status, 200);
  assert.match((await poll()).body.attemptId, /^[A-Za-z0-9_-]{22}$/);
});

const dataSdp = [
  "v=0", "o=- 1 1 IN IP4 127.0.0.1", "s=-", "t=0 0",
  "m=application 9 UDP/DTLS/SCTP webrtc-datachannel", "a=sctp-port:5000"
].join("\r\n") + "\r\n";

async function directPair(t) {
  const pair = await racePair(t, { ghostTestRoom: true });
  const { host, guest } = pair;
  const consent = consentSequence();
  await consent(host);
  await consent(guest);
  await startRace(pair);
  const { raceId } = (await host()).body;
  const { attemptId } = (await host("direct/poll", 0, { raceId, attemptId: null })).body;
  assert.ok(attemptId);
  const signal = (seat, action, fields) => seat("direct/" + action, 0, { raceId, attemptId, ...fields });
  return { ...pair, consent, signal };
}

test("the authenticated signaling mailbox only delivers a data-only offer and answer to their recipients", async (t) => {
  const { host, guest, signal, member } = await directPair(t);
  assert.equal((await signal(host, "offer", { raceId: "past-race", sdp: dataSdp })).status, 409);
  assert.equal((await signal(host, "offer", { attemptId: null, sdp: dataSdp })).status, 409);
  assert.equal((await signal(host, "offer", { attemptId: "past-attempt", sdp: dataSdp })).status, 409);
  assert.equal((await signal(guest, "offer", { sdp: dataSdp })).status, 409);
  assert.equal((await signal(guest, "answer", { sdp: dataSdp })).status, 409);
  assert.equal((await signal(host, "offer", { sdp: dataSdp + "m=audio 9 UDP/TLS/RTP/SAVPF 111\r\n" })).status, 400);
  assert.equal((await signal(host, "offer", { sdp: dataSdp + "a=candidate:1 1 udp 1 192.0.2.1 10 typ relay\r\n" })).status, 400);
  assert.equal((await signal(host, "offer", { sdp: "x".repeat(8192) })).status, 413);
  const offer = dataSdp + "a=candidate:1 1 udp 1 last-octet.local 10 typ host\r\n" + "i=" + "x".repeat(2100) + "\r\n";
  assert.equal((await signal(host, "offer", { sdp: offer })).status, 200);
  assert.equal((await signal(host, "offer", { sdp: offer })).status, 409);
  assert.equal((await signal(host, "poll")).body.description, undefined);
  assert.equal((await signal(guest, "poll", { attemptId: null })).body.description, undefined);
  assert.equal((await signal(member(), "poll")).status, 401);
  const delivery = await signal(guest, "poll");
  assert.equal(delivery.cache, "no-store");
  assert.deepEqual(delivery.body.description, { type: "offer", sdp: offer });
  assert.deepEqual((await signal(guest, "poll")).body.description, delivery.body.description);
  assert.equal((await signal(guest, "ack")).status, 200);
  assert.equal((await signal(guest, "poll")).body.description, undefined);
  assert.equal((await signal(guest, "answer", { sdp: dataSdp })).status, 200);
  assert.deepEqual((await signal(host, "poll")).body.description, { type: "answer", sdp: dataSdp });
  assert.equal((await signal(host, "ack")).status, 200);
  assert.equal((await signal(host, "poll")).body.description, undefined);
});

test("revocation discards pending descriptions and prevents retry in the same Carrera", async (t) => {
  const { host, guest, consent, signal } = await directPair(t);
  assert.equal((await signal(host, "offer", { sdp: dataSdp })).status, 200);
  await consent(guest, false);
  assert.deepEqual((await signal(guest, "poll")).body, { closed: true });
  assert.deepEqual((await signal(host, "poll")).body, { closed: true });
  await consent(guest);
  assert.deepEqual((await signal(host, "poll", { attemptId: null })).body, { closed: true });
  assert.equal((await host()).body.result.outcome, "pending");
});

test("the offer expires independently of the race and closing clears the remote mailbox", async (t) => {
  const first = await directPair(t);
  assert.equal((await first.signal(first.host, "offer", { sdp: dataSdp })).status, 200);
  first.advance(3999);
  assert.equal((await first.signal(first.guest, "poll")).body.description.type, "offer");
  first.advance(1);
  assert.deepEqual((await first.signal(first.guest, "poll")).body, { closed: true });
  assert.equal((await first.host()).body.result.outcome, "pending");

  const second = await directPair(t);
  assert.equal((await second.signal(second.host, "offer", { sdp: dataSdp })).status, 200);
  assert.deepEqual((await second.signal(second.host, "close")).body, { closed: true });
  assert.deepEqual((await second.signal(second.guest, "poll")).body, { closed: true });

  const third = await directPair(t);
  third.advance(7999);
  assert.equal((await third.signal(third.host, "poll")).status, 200);
  third.advance(1);
  assert.deepEqual((await third.signal(third.host, "poll")).body, { closed: true });
});

test("the authoritative Marca clears signaling before the rival receives any pending description", async (t) => {
  const { host, guest, signal } = await directPair(t);
  assert.equal((await signal(host, "offer", { sdp: dataSdp })).status, 200);
  assert.equal((await host("finish", 0, { markMs: 0 })).status, 200);
  assert.deepEqual((await signal(guest, "poll")).body, { closed: true });
  assert.equal((await guest("result")).body.result.members.find(({ role }) => role === "host").outcome, "finished");
});

test("the mailbox rate limit allows revocation and signaling never renews availability", async (t) => {
  const { host, guest, consent, signal, advance } = await directPair(t);
  const burst = await Promise.all(Array.from({ length: 25 }, () => signal(guest, "poll")));
  assert(burst.some((attempt) => attempt.status === 429));
  assert.equal((await consent(guest, false)).status, 200);
  assert.deepEqual((await signal(host, "poll")).body, { closed: true });
  for (let second = 1; second < 15; second++) {
    advance(1000);
    assert.equal((await signal(guest, "poll")).status, 200);
    await host();
  }
  advance(1000);
  assert.equal((await signal(guest, "poll")).status, 410);
  assert.equal((await host()).body.result.members.find(({ role }) => role === "guest").outcome, "unfinished");
});

test("only the racing seats exchange the rival's observed pose while it is fresh", async (t) => {
  const pair = await racePair(t);
  const { host, guest, advance, member } = pair;
  await startRace(pair);
  const { raceId } = (await host()).body;
  const watch = () => host("ghost", 0, { raceId, sample: null });
  const pose = { room: 1, x: 104, y: 61, face: -1, frame: "kid-16" };
  const sample = { sequence: 1, life: 1, observedMs: 0, pose };
  assert.equal((await member()("ghost", 0, { raceId, sample })).status, 401);
  assert.equal((await watch()).body.sample, undefined);
  assert.equal((await guest("ghost", 0, { raceId, sample })).status, 200);
  assert.equal((await guest("ghost", 0, { raceId, sample: null })).body.sample, undefined);
  assert.deepEqual((await watch()).body.sample, { ...sample, ageMs: 0 });
  assert.equal((await host("result")).body.sample, undefined);

  advance(1999);
  assert.equal((await guest("ghost", 0, { raceId, sample })).status, 200);
  assert.deepEqual((await watch()).body.sample, { ...sample, ageMs: 1999 });
  advance(1);
  await guest(); // The session is available even though the pose has expired.
  assert.equal((await watch()).body.sample, undefined);
  assert.equal((await host("result")).body.result.outcome, "pending");
});

test("the trial keeps the original capture time and rejects duplicate or future capture times", async (t) => {
  const pair = await racePair(t, { ghostTestRoom: true });
  const { host, guest, advance } = pair;
  await startRace(pair);
  const { raceId } = (await host()).body;
  advance(80);
  const sample = {
    sequence: 1, life: 1, observedMs: 64.5,
    pose: { room: 1, x: 104, y: 61, face: -1, frame: "kid-16" }
  };
  const publish = (sample) => guest("ghost", 0, { raceId, sample });
  await publish(sample);
  await publish({ ...sample, sequence: 2 });
  await publish({ ...sample, sequence: 3, observedMs: 81 });
  assert.deepEqual((await host("ghost", 0, { raceId, sample: null })).body.sample, { ...sample, ageMs: 15.5 });
});

test("a delayed pose cannot replay an old Habitación or revive a previous life", async (t) => {
  const pair = await racePair(t);
  const { host, guest, advance } = pair;
  await startRace(pair);
  const { raceId } = (await host()).body;
  const watch = async () => (await host("ghost", 0, { raceId, sample: null })).body.sample;
  const pose = { room: 5, x: 280, y: 61, frame: "kid-16", face: -1 };
  const sequence = (sequence, observedMs, life, pose) => ({ sequence, observedMs, life, pose });
  const publish = (sample) => guest("ghost", 0, { raceId, sample });
  const another = await racePair(t);
  await startRace(another);
  const { raceId: otherId } = (await another.host()).body;
  assert.equal((await guest("ghost", 0, { raceId: otherId, sample: sequence(1, 0, 1, pose) })).status, 409);
  assert.equal(await watch(), undefined);
  assert.equal((await publish(sequence(1, 0, 1, { ...pose, frame: "guard-12" }))).status, 400);
  assert.equal((await publish(sequence(1, 0, 1, { ...pose, frame: "kid-999" }))).status, 400);
  assert.equal((await publish(sequence(1, 0, 1, { ...pose, room: 13 }))).status, 400);
  assert.equal((await publish(sequence(1, 0, 1, { ...pose, crop: [0, 7, 1000, 40] }))).status, 400);

  advance(2100);
  await publish(sequence(3, 2100, 1, pose));
  await publish(sequence(2, 2100, 1, { ...pose, room: 1 }));
  await publish(sequence(4, 100, 1, { ...pose, room: 1 }));
  await publish(sequence(5, 2500, 1, { ...pose, room: 1 }));
  assert.deepEqual((await watch()).pose, pose);

  advance(80);
  const death = sequence(6, 2180, 1, null);
  await publish(death);
  await publish(sequence(7, 2180, 1, pose));
  assert.equal((await watch()).pose, null);
  advance(1999);
  await publish(death);
  assert.deepEqual(await watch(), { ...death, ageMs: 1999 });
  advance(1);
  await publish(sequence(8, 4180, 1, pose));
  assert.equal(await watch(), undefined);
  const restartedPose = { ...pose, x: 15, room: 1, frame: "kid-15", face: 1 };
  await publish(sequence(9, 4180, 2, restartedPose));
  await publish(sequence(10, 4180, 1, pose));
  assert.deepEqual((await watch()).pose, restartedPose);
  const cropped = { ...restartedPose, frame: "kid-78", crop: [0, 7, 24, 40] };
  await publish(sequence(11, 4180, 2, cropped));
  assert.deepEqual((await watch()).pose, cropped);
  advance(-1);
  assert.equal(await watch(), undefined, "a backward authority clock must not make a sample younger");
  advance(1);
  assert.equal((await guest("finish", 0, { markMs: 4180 })).status, 200);
  assert.equal((await publish(sequence(12, 4180, 2, pose))).status, 410);
  assert.equal(await watch(), undefined);
  const departed = await guest("unavailable");
  assert.deepEqual(departed.body.result.members[1], { role: "guest", name: "Invitado", outcome: "finished", markTenths: 42 });
  assert.deepEqual((await host("result")).body.result, departed.body.result);
});

test("exchanging Ghost samples cannot extend the session deadline", async (t) => {
  const pair = await racePair(t);
  const { host, guest, advance } = pair;
  await startRace(pair);
  const { raceId } = (await host()).body;
  for (const observedMs of [5000, 10000, 14999, 15000]) {
    advance(observedMs - ((await host()).body.elapsedMs ?? 0));
    const sample = { sequence: observedMs, life: 1, observedMs, pose: { room: 1, x: 104, y: 61, face: -1, frame: "kid-16" } };
    assert.equal((await guest("ghost", 0, { raceId, sample })).status, observedMs === 15000 ? 410 : 200);
  }
  const { body } = await host("result");
  assert.equal(body.result.members.find((seat) => seat.role === "guest").outcome, "unfinished");
});

test("both Listo schedule one full three-second countdown and never start twice", async (t) => {
  const { host, guest, advance } = await racePair(t);
  const scheduled = await bothReady(host, guest);
  assert.equal(scheduled.phase, "countdown");
  assert.equal(scheduled.remainingMs, 3000);
  assert.equal(scheduled.startedAtMs, undefined);
  for (const ms of [1000, 1000, 999]) {
    advance(ms);
    assert.equal((await host("ready")).body.phase, "countdown");
    await guest();
  }
  assert.equal((await guest()).body.remainingMs, 1);
  advance(1);
  const started = (await host()).body;
  assert.equal(started.phase, "started");
  assert.equal(started.startedAtMs, 3000);
  assert.equal(started.elapsedMs, 0);
  assert.deepEqual((await guest()).body, started);
  advance(1000);
  const [hostLater, guestLater] = await Promise.all([host(), guest("ready")]);
  assert.deepEqual(hostLater.body, { ...started, elapsedMs: 1000 });
  assert.deepEqual(guestLater.body, hostLater.body);
  assert.equal((await host("unavailable")).body.phase, "started");
});

test("invalidation cancels an active countdown and clears both Listo", async (t) => {
  const { host, guest, advance } = await racePair(t);
  await bothReady(host, guest);
  advance(100);
  assert.equal((await guest("unavailable")).body.phase, "waiting");
  for (let i = 0; i < 4; i++) {
    advance(1000);
    await host();
  }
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
  advance(499);
  assert.equal((await host()).body.phase, "countdown");
  advance(1);
  const { body } = await host();
  assert.equal(body.phase, "waiting");
  assert(body.cancelled);
  assert.deepEqual(body.members.map(({ loaded, ready }) => [loaded, ready]), [[true, false], [false, false]]);
  assert.equal((await guest("ready")).body.code, "resume_required");
});

test("a Listo sent for a cancelled countdown must be explicitly renewed", async (t) => {
  const { host, guest, advance, resume, member } = await racePair(t);
  await bothReady(host, guest);
  await guest("unavailable");
  const recovered = member((await resume("guest")).body.memberToken);
  await recovered("loaded");
  assert.equal((await recovered("ready")).status, 409);
  const { body } = await host();
  assert.equal(body.phase, "waiting");
  assert(body.members.every((member) => !member.ready));
  await host("ready", body.revision);
  assert.equal((await recovered("ready", body.revision)).body.phase, "countdown");
  advance(20);
  assert.equal((await recovered()).body.remainingMs, 2980);
});

test("only the recovery credential restores a guest seat within 60 seconds and resets both Listo", async (t) => {
  const { host, guest, advance, resume, join, member, hostToken } = await racePair(t);
  await bothReady(host, guest);
  await guest("unavailable");
  advance(59000);
  assert.equal((await join()).status, 409);
  assert.equal((await resume("guest", hostToken)).status, 401);
  const resumed = await resume("guest");
  assert.equal(resumed.status, 200);
  assert.notEqual(resumed.body.role, "host");
  assert.equal((await guest()).status, 401, "renewed seats reject the old live credential");
  const recovered = await member(resumed.body.memberToken)();
  assert.equal(recovered.body.phase, "waiting");
  assert.deepEqual(recovered.body.members.map(({ name, ready, connected }) => [name, ready, connected]),
    [["Anfitrión", false, false], ["Invitado", false, true]]);
});

test("an expired guest seat is released, and an expired host closes the room", async (t) => {
  const guestAbsent = await racePair(t);
  await guestAbsent.guest("unavailable");
  guestAbsent.advance(59999);
  assert.equal((await guestAbsent.join()).status, 409);
  guestAbsent.advance(1);
  assert.equal((await guestAbsent.resume("guest")).status, 401);
  assert.equal((await guestAbsent.join()).status, 201);

  const hostAbsent = await racePair(t);
  await hostAbsent.host("unavailable");
  hostAbsent.advance(60000);
  assert.equal((await hostAbsent.join()).status, 410);
  assert.equal((await hostAbsent.resume("host")).status, 410);
});

test("once started a room reports rival disconnection without allowing resume or another start", async (t) => {
  const { host, guest, advance, resume, join } = await racePair(t);
  await bothReady(host, guest);
  for (let i = 0; i < 3; i++) {
    advance(1000);
    await host();
    await guest();
  }
  assert.equal((await host()).body.phase, "started");
  await guest("unavailable");
  const { body } = await host();
  assert.equal(body.phase, "started");
  assert.deepEqual(body.members.map(({ connected }) => connected), [true, false]);
  assert(body.members.every(({ markMs }) => markMs === undefined));
  assert.equal((await resume("guest")).status, 410);
  assert.equal((await join()).status, 410);
  assert.equal((await guest()).status, 410);
  assert.equal((await host("ready")).body.phase, "started");
});

test("the room preserves the first local mark per seat and shares it only with participants", async (t) => {
  const { host, guest, member, advance, join } = await racePair(t);
  assert.equal((await host("finish", 0, { markMs: 50 })).status, 409);
  await bothReady(host, guest);
  assert.equal((await host("finish", 0, { markMs: 50 })).status, 409);
  for (let i = 0; i < 3; i++) {
    advance(1000);
    await host();
    await guest();
  }
  assert.deepEqual((await host()).body.members.map(({ markMs }) => markMs), [undefined, undefined]);
  for (const invalid of [{ markMs: -1 }, { markMs: "120" }, { markMs: null }, { markMs: 120, role: "guest" }]) {
    assert.equal((await host("finish", 0, invalid)).status, 400);
  }

  advance(1200);
  const first = await host("finish", 0, { markMs: 350 });
  assert.equal(first.status, 200);
  assert.equal(first.body.elapsedMs, 1200);
  assert.deepEqual(first.body.members.map(({ markMs }) => markMs), [350, undefined]);
  assert.deepEqual(await host("finish", 0, { markMs: 450 }), first);
  const second = await guest("unavailable", 0, { markMs: 1049.5 });
  assert.equal(second.status, 200);
  assert.deepEqual(second.body.members.map(({ markMs }) => markMs), [350, 1049.5]);
  assert.deepEqual(second.body.result, {
    outcome: "winner", winnerRole: "host",
    members: [
      { role: "host", name: "Anfitrión", outcome: "finished", markTenths: 4 },
      { role: "guest", name: "Invitado", outcome: "finished", markTenths: 10 }
    ]
  });
  assert.equal(second.body.members[1].connected, false);
  assert.equal((await guest("finish", 0, { markMs: 1100 })).status, 410);
  assert.equal((await host()).body.members[1].markMs, 1049.5);

  assert.equal((await host("unavailable")).body.members[0].markMs, 350);
  assert.equal((await host("finish", 0, { markMs: 800 })).status, 410);
  const outsider = member("A".repeat(43));
  for (const response of [await outsider(), await outsider("finish", 0, { markMs: 300 })]) {
    assert.equal(response.status, 401);
    assert.equal(response.body.members, undefined);
  }
  const invited = await join();
  assert.equal(invited.status, 410);
  assert.equal((await invited.json()).members, undefined);
});

test("both seats receive the same stable tie at the displayed tenth", async (t) => {
  const pair = await racePair(t);
  const { host, guest, advance } = pair;
  await startRace(pair);
  assert.deepEqual((await guest()).body.result, {
    outcome: "pending",
    members: [
      { role: "host", name: "Anfitrión", outcome: "racing" },
      { role: "guest", name: "Invitado", outcome: "racing" }
    ]
  });

  const reports = await Promise.all([host("finish", 0, { markMs: 42350 }), guest("finish", 0, { markMs: 42449.5 })]);
  assert(reports.every(({ status }) => status === 200));
  const tie = {
    outcome: "tie",
    members: [
      { role: "host", name: "Anfitrión", outcome: "finished", markTenths: 424 },
      { role: "guest", name: "Invitado", outcome: "finished", markTenths: 424 }
    ]
  };
  assert.deepEqual((await host()).body.result, tie);
  assert.deepEqual((await guest()).body.result, tie);
  assert.deepEqual((await guest("finish", 0, { markMs: 51000 })).body.result, tie);
  assert.deepEqual((await guest("unavailable")).body.result, tie);
  advance(600000);
  const later = (await host("unavailable")).body;
  assert.deepEqual(later.result, tie);
  assert.equal(later.timedOut, undefined, "an already settled result remains a tie without a timeout");
});

test("a departure before Meta leaves the result pending until the survivor crosses", async (t) => {
  const pair = await racePair(t);
  const { host, guest, advance, member } = pair;
  assert.equal((await host("result")).status, 409);
  await startRace(pair);

  const pending = {
    outcome: "pending",
    members: [
      { role: "host", name: "Anfitrión", outcome: "unfinished" },
      { role: "guest", name: "Invitado", outcome: "racing" }
    ]
  };
  assert.deepEqual((await host("unavailable")).body.result, pending);
  assert.deepEqual((await guest()).body.result, pending);
  assert.deepEqual((await host("result")).body.result, pending);
  assert.equal((await host()).status, 410);
  assert.equal((await host("finish", 0, { markMs: 0 })).status, 410);

  advance(1000);
  const finished = {
    outcome: "winner", winnerRole: "guest",
    members: [pending.members[0], { role: "guest", name: "Invitado", outcome: "finished", markTenths: 9 }]
  };
  assert.deepEqual((await guest("finish", 0, { markMs: 949.5 })).body.result, finished);
  assert.deepEqual((await host("result")).body.result, finished);
  const outsider = await member("A".repeat(43))("result");
  assert.equal(outsider.status, 401);
  assert.equal(outsider.body.result, undefined);
  assert.deepEqual((await guest("unavailable")).body.result, finished);
});

test("silence makes both seats No terminó when neither crossed Meta", async (t) => {
  const pair = await racePair(t);
  const { host, guest, advance } = pair;
  await startRace(pair);
  advance(1000);
  await host();
  advance(13999);
  const { status, body: beforeExpiry } = await host();
  assert.equal(status, 200);
  assert.equal(beforeExpiry.result.members[1].outcome, "racing");
  assert.equal(beforeExpiry.members[1].intermittent, true);
  assert.equal((await guest("result")).body.result.members[1].outcome, "racing");
  advance(1);
  const { body: { result: pending } } = await host();
  assert.equal(pending.outcome, "pending");
  assert.deepEqual(pending.members.map(({ outcome }) => outcome), ["racing", "unfinished"]);
  assert.equal((await guest()).status, 410);
  advance(1);
  assert.equal((await guest("finish", 0, { markMs: 400 })).status, 410);
  const { body: { result } } = await host("unavailable");
  assert.equal(result.outcome, "no_winner");
  assert.equal(result.winnerRole, undefined);
  assert.deepEqual(result.members.map(({ outcome }) => outcome), ["unfinished", "unfinished"]);
  advance(600000);
  const later = (await guest("result")).body;
  assert.deepEqual(later.result, result);
  assert.equal(later.timedOut, undefined, "the later race limit does not change an earlier disconnect");
});

test("a same-page contact at 14.999 s renews from acceptance even when its response is lost", async (t) => {
  const pair = await racePair(t);
  const { host, guest, advance } = pair;
  await bothReady(host, guest);
  advance(1000);
  await Promise.all([host(), guest()]);
  advance(1000);
  await Promise.all([host(), guest()]);
  advance(1000);
  const { body: start } = await host();
  assert.equal(start.phase, "started");
  advance(999);
  assert.equal((await host()).body.members[1].intermittent, undefined);
  advance(1);
  assert.equal((await host()).body.members[1].intermittent, true);

  advance(12999);
  // The guest's last contact was in the countdown, 14.999 s ago. Drop this reply
  // from the guest's perspective and observe that the next request still works.
  await guest();
  assert.equal((await host()).body.members[1].intermittent, undefined);
  advance(10000);
  assert.equal((await host()).body.members[1].intermittent, true);
  advance(4999);
  const recovered = await guest("finish", 0, { markMs: 28350 });
  assert.equal(recovered.status, 200);
  assert.equal(recovered.body.startedAtMs, start.startedAtMs);
  assert.equal(recovered.body.elapsedMs, 28998);
  assert.equal(recovered.body.members[1].markMs, 28350);
  assert.equal(recovered.body.result.members[1].markTenths, 284);
  assert.equal((await guest("unavailable", 0, { markMs: 28300 })).body.members[1].markMs, 28350);
  assert.equal((await guest("finish", 0, { markMs: 28300 })).status, 410);
  assert.equal((await host()).body.result.members[1].markTenths, 284);
});

test("the ten-minute boundary keeps the last eligible Marca and rejects a late Meta", async (t) => {
  const pair = await racePair(t);
  const { host, guest, advance } = pair;
  await startRace(pair);
  for (let elapsed = 0; elapsed < 585000;) {
    const step = Math.min(14000, 585000 - elapsed);
    advance(step);
    elapsed += step;
    await Promise.all([host(), guest()]);
  }
  advance(14999);
  const lastEligible = await host("finish", 0, { markMs: 599999 });
  assert.equal(lastEligible.body.elapsedMs, 599999);
  assert.equal(lastEligible.body.result.outcome, "pending");
  assert.deepEqual(lastEligible.body.result.members.map(({ outcome }) => outcome), ["finished", "racing"]);

  advance(1);
  const atLimit = await guest("finish", 0, { markMs: 599998 });
  assert.equal(atLimit.status, 200);
  assert.equal(atLimit.body.elapsedMs, 600000);
  assert.equal(atLimit.body.timedOut, true);
  assert.equal(atLimit.body.members[1].connected, true, "the common deadline gets priority at the same instant");
  const finished = {
    outcome: "winner", winnerRole: "host",
    members: [
      { role: "host", name: "Anfitrión", outcome: "finished", markTenths: 6000 },
      { role: "guest", name: "Invitado", outcome: "unfinished" }
    ]
  };
  assert.deepEqual(atLimit.body.result, finished);
  assert.deepEqual((await host()).body.result, finished);
  assert.deepEqual((await guest("unavailable", 0, { markMs: 599998 })).body.result, finished);
  assert.deepEqual((await host("finish", 0, { markMs: 0 })).body.result, finished);
});
