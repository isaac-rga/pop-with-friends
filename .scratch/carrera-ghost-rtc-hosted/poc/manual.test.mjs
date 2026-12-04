import assert from "node:assert/strict";
import test from "node:test";
import { syntheticDescription } from "./fixtures.mjs";
import { envelopeLifetimeMs, startAttempt } from "./manual.mjs";

const descriptions = { offer: syntheticDescription("offer"), answer: syntheticDescription("answer") };

const scope = {
  origin: "https://example.invalid",
  room: "sala-sintetica",
  race: "carrera-sintetica",
  attempt: "intento-sintetico",
  hostRevision: 7,
  guestRevision: 3
};

async function peer(role, overrides = {}) {
  const peerScope = overrides.scope ?? scope;
  const admission = { ...peerScope, hostConsent: true, guestConsent: true };
  const fallbacks = [];
  const attempt = await startAttempt({
    scope,
    role,
    readAdmission: () => admission,
    onFallback: (reason) => fallbacks.push(reason),
    ...overrides
  });
  return { attempt, admission, fallbacks };
}

async function pair(t, hostOptions, guestOptions = hostOptions) {
  const host = await peer("host", hostOptions);
  const guest = await peer("guest", guestOptions);
  t.after(() => { host.attempt.cancel(); guest.attempt.cancel(); });
  const [hostCode, guestCode] = await Promise.all([
    host.attempt.pair(guest.attempt.hello),
    guest.attempt.pair(host.attempt.hello)
  ]);
  assert.match(hostCode, /^[a-f0-9]{32}$/);
  assert.equal(hostCode, guestCode);
  return { host, guest, hostCode, guestCode };
}

async function authenticate(t, hostOptions, guestOptions) {
  const { host, guest, hostCode, guestCode } = await pair(t, hostOptions, guestOptions);
  const [hostProof, guestProof] = await Promise.all([
    host.attempt.confirm(guestCode), guest.attempt.confirm(hostCode)
  ]);
  await Promise.all([host.attempt.receive(guestProof), guest.attempt.receive(hostProof)]);
  return { host, guest };
}

test("los dos asientos confirman la huella y entregan una oferta y una respuesta cifradas", async (t) => {
  const { host, guest } = await authenticate(t);
  const offer = await host.attempt.send(descriptions.offer);
  assert.ok(!/192\.0\.2\.1|candidate|webrtc-datachannel/.test(offer), "La oferta debe viajar cifrada");
  const receivedOffer = await guest.attempt.receive(offer);
  assert.equal(receivedOffer.kind, "offer");
  assert.ok(receivedOffer.text === descriptions.offer, "La oferta sintética debe llegar intacta");
  const answer = await guest.attempt.send(descriptions.answer);
  assert.ok(!/198\.51\.100\.1|candidate|webrtc-datachannel/.test(answer), "La respuesta debe viajar cifrada");
  const receivedAnswer = await host.attempt.receive(answer);
  assert.equal(receivedAnswer.kind, "answer");
  assert.ok(receivedAnswer.text === descriptions.answer, "La respuesta sintética debe llegar intacta");
});

test("los dos consentimientos y las dos confirmaciones preceden a la oferta", async (t) => {
  const fallback = [];
  await assert.rejects(peer("host", {
    readAdmission: () => ({ ...scope, hostConsent: true, guestConsent: false }),
    onFallback: (reason) => fallback.push(reason)
  }), /Señalización no disponible/);
  assert.equal(fallback.length, 1);

  const { host, hostCode } = await pair(t);
  await host.attempt.confirm(hostCode);
  await assert.rejects(host.attempt.send(descriptions.offer), /Señalización no disponible/);
  assert.deepEqual(host.fallbacks, ["Señalización rechazada"]);
});

test("una clave sustituida cambia la huella que el rival lee por el canal autenticado", async (t) => {
  const host = await peer("host");
  const guest = await peer("guest");
  const third = await peer("guest");
  t.after(() => [host, guest, third].forEach(({ attempt }) => attempt.cancel()));
  const hostCode = await host.attempt.pair(third.attempt.hello);
  const guestCode = await guest.attempt.pair(host.attempt.hello);
  assert.notEqual(hostCode, guestCode);
  await assert.rejects(host.attempt.confirm(guestCode), /Señalización no disponible/);
});

test("otra Carrera, origen, intento o revisión no autentican la misma transcripción", async (t) => {
  for (const change of [
    { race: "otra-carrera" },
    { origin: "https://other.invalid" },
    { attempt: "otro-intento" },
    { guestRevision: 4 }
  ]) {
    const host = await peer("host");
    const guest = await peer("guest", { scope: { ...scope, ...change } });
    t.after(() => { host.attempt.cancel(); guest.attempt.cancel(); });
    const [hostCode, guestCode] = await Promise.all([
      host.attempt.pair(guest.attempt.hello), guest.attempt.pair(host.attempt.hello)
    ]);
    assert.notEqual(hostCode, guestCode);
    // Even with the observer step bypassed, possession of the wrong key is rejected.
    const proof = await host.attempt.confirm(hostCode);
    await guest.attempt.confirm(guestCode);
    await assert.rejects(guest.attempt.receive(proof), /Señalización no disponible/);
  }
});

test("cambiar el cuerpo o su caducidad autenticada impide leer la oferta", async (t) => {
  for (const change of [
    ([kind, expiresAt, body]) => [kind, expiresAt - 1, body],
    ([kind, expiresAt, body]) => [kind, expiresAt, (body[0] === "A" ? "B" : "A") + body.slice(1)]
  ]) {
    const { host, guest } = await authenticate(t);
    const offer = await host.attempt.send(descriptions.offer);
    await assert.rejects(guest.attempt.receive(JSON.stringify(change(JSON.parse(offer)))), /Señalización no disponible/);
    assert.equal(guest.attempt.check(), false);
  }
});

test("las repeticiones y los sobres de una pestaña anterior se rechazan", async (t) => {
  const old = await authenticate(t);
  const offer = await old.host.attempt.send(descriptions.offer);
  await old.guest.attempt.receive(offer);
  await assert.rejects(old.guest.attempt.receive(offer), /Señalización no disponible/);
  const fresh = await authenticate(t);
  await assert.rejects(fresh.guest.attempt.receive(offer), /Señalización no disponible/);
});

test("un sobre vence y retocar el reloj local no prolonga el intento", async (t) => {
  let clock = Date.now();
  let elapsed = 0;
  const { host, guest } = await authenticate(t, { now: () => clock, monotonicNow: () => elapsed });
  const offer = await host.attempt.send(descriptions.offer);
  clock += envelopeLifetimeMs;
  await assert.rejects(guest.attempt.receive(offer), /Señalización no disponible/);

  clock -= 600_000;
  elapsed = 180_000;
  assert.equal(host.attempt.check(), false);
  assert.deepEqual(host.fallbacks, ["Intento vencido"]);
});

test("un intento abandonado se cierra por temporizador sin otra visita", async (t) => {
  const { promise: expired, resolve } = Promise.withResolvers();
  const { attempt } = await peer("host", { lifetimeMs: 150, onFallback: resolve });
  t.after(() => attempt.cancel());
  assert.equal(await expired, "Intento vencido");
  assert.equal(attempt.check(), false);
});

test("revocar o rotar durante el descifrado impide entregar la descripción", async (t) => {
  for (const change of [
    (guest) => guest.attempt.cancel(),
    (guest) => { guest.admission.hostConsent = false; },
    (guest) => { guest.admission.guestRevision += 1; }
  ]) {
    const { host, guest } = await authenticate(t);
    const offer = await host.attempt.send(descriptions.offer);
    const receipt = guest.attempt.receive(offer);
    change(guest);
    await assert.rejects(receipt, /Señalización no disponible/);
    assert.equal(guest.fallbacks.length, 1);
    assert.equal(guest.attempt.check(), false);
  }
});

test("solo se cifra un ejemplar por fase y se limitan los bytes del sobre", async (t) => {
  const first = await authenticate(t);
  const results = await Promise.allSettled([
    first.host.attempt.send("a".repeat(6144)), first.host.attempt.send("segundo")
  ]);
  assert.equal(results[0].status, "fulfilled");
  assert.equal(results[0].value.length, 8242);
  assert.equal(results[1].status, "rejected");
  assert.equal((await first.guest.attempt.receive(results[0].value)).text.length, 6144);

  const oversized = await authenticate(t);
  await assert.rejects(oversized.host.attempt.send("á".repeat(3073)), /Señalización no disponible/);
  await assert.rejects(oversized.guest.attempt.receive("a".repeat(12 * 1024 + 1)), /Señalización no disponible/);
});

test("la caducidad del sobre resiste el retroceso de reloj y falla cerrada con relojes dispares", async (t) => {
  const start = Date.now();
  let wallTime = start;
  let elapsed = 0;
  const first = await authenticate(t, { now: () => wallTime, monotonicNow: () => elapsed });
  const firstOffer = await first.host.attempt.send(descriptions.offer);
  wallTime -= 60_000;
  elapsed = envelopeLifetimeMs;
  await assert.rejects(first.guest.attempt.receive(firstOffer), /Señalización no disponible/);

  const fixedClock = { now: () => start, monotonicNow: () => 0 };
  let hostClock = start;
  const second = await authenticate(t, { ...fixedClock, now: () => hostClock }, fixedClock);
  hostClock += 1;
  const secondOffer = await second.host.attempt.send(descriptions.offer);
  await assert.rejects(second.guest.attempt.receive(secondOffer), /Señalización no disponible/);
});

test("el estado compartido de admisión simulado invalida un sobre pendiente antes de recibirlo", async (t) => {
  const admission = { ...scope, hostConsent: true, guestConsent: true };
  const { host, guest } = await authenticate(t, { readAdmission: () => admission });
  const offer = await host.attempt.send(descriptions.offer);
  admission.hostConsent = false;
  host.attempt.cancel();
  await assert.rejects(guest.attempt.receive(offer), /Señalización no disponible/);
  assert.deepEqual(host.fallbacks, ["Consentimiento revocado"]);
  assert.deepEqual(guest.fallbacks, ["Admisión o consentimiento vencido"]);
});
