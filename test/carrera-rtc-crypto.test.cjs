const assert = require("node:assert/strict");
const { test } = require("node:test");

const modules = import("../assets/carrera/rtc-crypto.mjs");
const sdp = "v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=candidate:1 1 udp 1 192.0.2.1 9 typ host\r\n";

async function pair() {
  const { createDirectIdentity } = await modules;
  const host = await createDirectIdentity();
  const guest = await createDirectIdentity();
  const scope = {
    site: "https://carrera.test", room: "a".repeat(22), race: "b".repeat(22), attempt: "c".repeat(22),
    epoch: crypto.randomUUID(), exp: Date.now() + 4000, revision: 3,
    seats: {
      host: { id: "d".repeat(22), publicKey: host.publicKey },
      guest: { id: "e".repeat(22), publicKey: guest.publicKey }
    }
  };
  return { host, guest, scope, createDirectIdentity };
}

test("only the two authenticated keys in the same signaling scope can open each direction", async () => {
  const { host, guest, scope, createDirectIdentity } = await pair();
  const [sender, receiver] = await Promise.all([host.signaling(scope, "host"), guest.signaling(scope, "guest")]);
  const offer = await sender.seal(sdp);
  assert(!offer.includes("192.0.2.1"));
  assert.equal(await receiver.open(offer), sdp);
  await assert.rejects(receiver.open(offer));
  assert.equal(await sender.open(await receiver.seal(sdp)), sdp);
  await assert.rejects(sender.seal(sdp));

  const attacker = await createDirectIdentity();
  const substituted = { ...scope, seats: { ...scope.seats, host: { ...scope.seats.host, publicKey: attacker.publicKey } } };
  await assert.rejects(guest.signaling(scope, "host"));
  await assert.rejects(host.signaling(substituted, "host"));
  await assert.rejects((await guest.signaling(substituted, "guest")).open(offer));
  const forged = await (await attacker.signaling(substituted, "host")).seal(sdp);
  await assert.rejects((await guest.signaling(scope, "guest")).open(forged));
  for (const change of [
    { room: "z".repeat(22) }, { race: "z".repeat(22) }, { attempt: "z".repeat(22) },
    { exp: scope.exp + 1 }, { revision: 4 }, { site: "https://other.test" }, { epoch: crypto.randomUUID() }
  ]) {
    await assert.rejects((await guest.signaling({ ...scope, ...change }, "guest")).open(offer));
  }
});

test("signaling accepts data-channel SDP with host and STUN candidates only", async () => {
  const { host, scope } = await pair();
  for (const description of [sdp.replace("typ host", "typ relay"), sdp + "m=audio 9 RTP/AVP 0\r\n", "x".repeat(6145)]) {
    await assert.rejects((await host.signaling(scope, "host")).seal(description));
  }
  assert(await (await host.signaling(scope, "host")).seal(sdp.replace("typ host", "typ srflx")));
});
