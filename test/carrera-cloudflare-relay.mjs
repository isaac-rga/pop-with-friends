import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { openSocket, runtime, scope, seatCapability } from "./support/cloudflare-relay.cjs";

async function until(check) {
  for (let tries = 0; tries < 100; tries++) {
    if (check()) return;
    await wait(10);
  }
  assert.fail("Expected relay event");
}

async function arm(relay, context) {
  const response = await relay.control("arm", context);
  assert.equal(response.status, 201);
  assert.equal(response.headers.get("cache-control"), "no-store");
  return (await response.json()).epoch;
}

async function connect(relay, context, epoch, role) {
  const response = await relay.upgrade(seatCapability(context, epoch, role));
  assert.equal(response.status, 101);
  assert.equal(response.headers.get("sec-websocket-protocol"), "carrera-signal-v1");
  return openSocket(response);
}

// Opaque frames here exercise the relay contract. The browser test encrypts real synthetic bytes.
const offer = { type: "offer", ciphertext: "c3ludGhldGljLW9mZmVy" };
const answer = { type: "answer", ciphertext: "c3ludGhldGljLWFuc3dlcg" };
const has = (client, type) => client.frames.some((frame) => frame.type === type);

test("the two authorized seats exchange live envelopes and both acknowledge receipt", { timeout: 12_000 }, async (t) => {
  const relay = await runtime();
  t.after(relay.close);
  const context = scope();
  const epoch = await arm(relay, context);
  const host = await connect(relay, context, epoch, "host");
  const guest = await connect(relay, context, epoch, "guest");
  await until(() => has(host, "ready") && has(guest, "ready"));
  host.send(offer);
  await until(() => has(guest, "offer"));
  assert.deepEqual(guest.frames, [{ type: "ready" }, offer]);
  assert.deepEqual(host.frames, [{ type: "ready" }]);
  guest.send({ type: "received" });
  guest.send({ type: "received" });
  guest.send(answer);
  await until(() => has(host, "answer"));
  assert.deepEqual(host.frames, [{ type: "ready" }, answer]);
  host.send({ type: "received" });
  assert.deepEqual((await Promise.all([host.closed, guest.closed])).map(({ code }) => code), [1000, 1000]);
});

test("without an authority key no signed request can arm the relay or join", { timeout: 12_000 }, async (t) => {
  const relay = await runtime({ withKey: false });
  t.after(relay.close);
  const context = scope();
  assert.equal((await relay.control("arm", context)).status, 503);
  assert.equal((await relay.upgrade(seatCapability(context, context.attempt, "host"))).status, 503);
});

test("a seat needs the correct signed scope and exact browser origin before it can upgrade", { timeout: 12_000 }, async (t) => {
  const relay = await runtime();
  t.after(relay.close);
  const context = scope();
  const epoch = await arm(relay, context);
  const signed = seatCapability(context, epoch, "host");
  const [payload, signature] = signed.split(".");
  const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, "base64url")), role: "guest" })).toString("base64url");
  const rejected = [
    ["", 401],
    [`${forged}.${signature}`, 401],
    [seatCapability(context, epoch, "host", { aud: "other" }), 401],
    [seatCapability(context, epoch, "host", { kind: "arm" }), 401],
    [seatCapability(context, epoch, "host", { exp: Date.now() - 1 }), 401],
    [seatCapability(context, epoch, "host", { exp: Date.now() + 60_000 }), 401],
    [seatCapability(context, epoch, "host", { extra: "unexpected" }), 401],
    [seatCapability(context, epoch, "host", { seat: "synthetic-guest" }), 403],
    [seatCapability(context, epoch, "host", { revision: 3 }), 403],
    [seatCapability(context, epoch, "host", { role: "guest" }), 403],
    [seatCapability(context, epoch, "host", { exp: context.exp - 500 }), 403],
    [seatCapability(context, epoch, "host", { room: "other-room" }), 410],
    [seatCapability(context, epoch, "host", { race: "other-race" }), 410],
    [seatCapability(context, epoch, "host", { attempt: "other-attempt" }), 410]
  ];
  for (const [token, expected] of rejected) assert.equal((await relay.upgrade(token)).status, expected);
  assert.equal((await relay.upgrade(signed, { requestOrigin: "https://pop-with-friends.sacruiz.chatgpt.site.invalid" })).status, 403);
  assert.equal((await relay.upgrade(signed, { requestOrigin: "null" })).status, 403);
  assert.equal((await relay.upgrade(signed, { suffix: "?cap=synthetic" })).status, 400);
  assert.equal((await relay.upgrade(signed, { scheme: "http" })).status, 403);
  assert.equal((await relay.control("revoke", context, { kind: "join" })).status, 401);

  const duplicates = await Promise.all([relay.upgrade(signed), relay.upgrade(signed)]);
  assert.deepEqual(duplicates.map(({ status }) => status).sort(), [101, 409]);
  const host = openSocket(duplicates.find(({ status }) => status === 101));
  const guest = await connect(relay, context, epoch, "guest");
  await until(() => has(host, "ready") && has(guest, "ready"));
  assert.equal((await relay.upgrade(seatCapability(context, epoch, "guest"))).status, 409);
});

test("a lone seat cannot authorize a peer, queue an envelope, or send the same offer twice", { timeout: 12_000 }, async (t) => {
  const relay = await runtime();
  t.after(relay.close);
  const context = scope();
  const epoch = await arm(relay, context);
  const host = await connect(relay, context, epoch, "host");
  host.send(offer);
  await until(() => has(host, "rejected"));
  assert.deepEqual(host.frames, [{ type: "rejected" }]);
  const guest = await connect(relay, context, epoch, "guest");
  await until(() => has(guest, "ready"));
  guest.send(answer);
  await until(() => has(guest, "rejected"));
  assert.deepEqual(guest.frames, [{ type: "ready" }, { type: "rejected" }]);
  host.send(offer);
  host.send(offer);
  await until(() => host.frames.filter(({ type }) => type === "rejected").length === 2);
  guest.send(answer);
  await until(() => has(host, "answer"));
  assert.deepEqual(guest.frames.filter(({ type }) => type === "offer"), [offer]);
});

test("authority revocation closes both sockets and stops later joins", { timeout: 12_000 }, async (t) => {
  const relay = await runtime();
  t.after(relay.close);
  const context = scope();
  const epoch = await arm(relay, context);
  const host = await connect(relay, context, epoch, "host");
  const guest = await connect(relay, context, epoch, "guest");
  assert.equal((await relay.control("arm", context)).status, 409);
  assert.equal((await relay.control("revoke", context)).status, 204);
  assert.deepEqual((await Promise.all([host.closed, guest.closed])).map(({ code }) => code), [4003, 4003]);
  assert.equal((await relay.control("revoke", context)).status, 204);
  assert.equal((await relay.control("arm", context)).status, 410);
  assert.equal((await relay.upgrade(seatCapability(context, epoch, "guest"))).status, 410);

  const cancelled = scope();
  assert.equal((await relay.control("revoke", cancelled)).status, 204);
  assert.equal((await relay.control("arm", cancelled)).status, 410);
});

test("a single authorized socket expires without further activity", { timeout: 12_000 }, async (t) => {
  const relay = await runtime();
  t.after(relay.close);
  const context = scope(1500);
  const epoch = await arm(relay, context);
  const host = await connect(relay, context, epoch, "host");
  assert.equal((await host.closed).code, 4001);
  assert.deepEqual(host.frames, []);
  assert.equal((await relay.upgrade(seatCapability(context, epoch, "guest"))).status, 401);
});

test("disconnecting either seat terminates the attempt for the other one", { timeout: 12_000 }, async (t) => {
  const relay = await runtime();
  t.after(relay.close);
  const context = scope();
  const epoch = await arm(relay, context);
  const host = await connect(relay, context, epoch, "host");
  const guest = await connect(relay, context, epoch, "guest");
  await until(() => has(host, "ready") && has(guest, "ready"));
  guest.socket.close(1000, "left");
  assert.equal((await host.closed).code, 4002);
  assert.equal((await relay.upgrade(seatCapability(context, epoch, "guest"))).status, 410);
});

test("an oversized or binary frame terminates the lease without delivering data", { timeout: 12_000 }, async (t) => {
  const relay = await runtime();
  t.after(relay.close);
  for (const invalid of [JSON.stringify({ type: "offer", ciphertext: "a".repeat(12 * 1024) }), new Uint8Array([1, 2])]) {
    const context = scope();
    const epoch = await arm(relay, context);
    const host = await connect(relay, context, epoch, "host");
    const guest = await connect(relay, context, epoch, "guest");
    await until(() => has(host, "ready") && has(guest, "ready"));
    host.socket.send(invalid);
    assert.deepEqual((await Promise.all([host.closed, guest.closed])).map(({ code }) => code), [4005, 4005]);
    assert.deepEqual(guest.frames, [{ type: "ready" }]);
  }
});

test("burst and per-attempt rate limits apply to invalid or duplicate deliveries too", { timeout: 12_000 }, async (t) => {
  const relay = await runtime();
  t.after(relay.close);
  const context = scope();
  const epoch = await arm(relay, context);
  const host = await connect(relay, context, epoch, "host");
  for (let i = 0; i < 9; i++) host.send(offer);
  assert.equal((await host.closed).code, 4004);
  assert.equal(host.frames.length, 8);

  const next = scope();
  const nextEpoch = await arm(relay, next);
  const guest = await connect(relay, next, nextEpoch, "guest");
  for (let burst = 0; burst < 3; burst++) {
    for (let i = 0; i < 8; i++) guest.send({ type: "received" });
    await until(() => guest.frames.length === (burst + 1) * 8);
    await wait(1050);
  }
  guest.send({ type: "received" });
  assert.equal((await guest.closed).code, 4004);
  assert.equal(guest.frames.length, 24);
});

test("an actual Workerd restart with the same SQLite directory cannot resume an old lease or replay an envelope", { timeout: 15_000 }, async (t) => {
  const persist = await mkdtemp(join(tmpdir(), "carrera-relay-sqlite-"));
  let relay = await runtime({ persist });
  t.after(async () => {
    await relay?.close();
    await rm(persist, { recursive: true, force: true });
  });
  const context = scope();
  const epoch = await arm(relay, context);
  const host = await connect(relay, context, epoch, "host");
  const guest = await connect(relay, context, epoch, "guest");
  await until(() => has(host, "ready") && has(guest, "ready"));
  host.send(offer);
  await until(() => has(guest, "offer"));
  await relay.close();
  relay = undefined;
  await Promise.all([host.closed, guest.closed]);

  relay = await runtime({ persist });
  assert.equal((await relay.upgrade(seatCapability(context, epoch, "host"))).status, 410);
  assert.equal((await relay.upgrade(seatCapability(context, epoch, "guest"))).status, 410);
  // Rearm the exact same object only in this fixture to test isolation across generations.
  const freshEpoch = await arm(relay, context);
  assert.notEqual(freshEpoch, epoch);
  assert.equal((await relay.upgrade(seatCapability(context, epoch, "host"))).status, 410);
  assert.equal((await relay.upgrade(seatCapability(context, epoch, "guest"))).status, 410);
  const freshHost = await connect(relay, context, freshEpoch, "host");
  const freshGuest = await connect(relay, context, freshEpoch, "guest");
  await until(() => has(freshHost, "ready") && has(freshGuest, "ready"));
  freshGuest.send(answer);
  await until(() => has(freshGuest, "rejected"));
  assert.deepEqual(freshHost.frames, [{ type: "ready" }]);
  assert.deepEqual(freshGuest.frames, [{ type: "ready" }, { type: "rejected" }]);
});
