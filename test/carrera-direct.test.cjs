"use strict";

const assert = require("node:assert/strict");
const { setTimeout: wait } = require("node:timers/promises");
const { test } = require("node:test");
const { createGhostExchange } = require("../assets/carrera/ghost.js");

class PoseChannel extends EventTarget {
  label = "carrera-ghost";
  ordered = false;
  maxRetransmits = 0;
  bufferedAmount = 0;
  readyState = "connecting";
  sent = [];

  open() {
    this.readyState = "open";
    this.dispatchEvent(new Event("open"));
  }

  close() {
    this.readyState = "closed";
    this.dispatchEvent(new Event("close"));
  }

  send(data) {
    this.sent.push(JSON.parse(data));
  }

  receive(data) {
    this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(data) }));
  }
}

async function playDirect(t) {
  const channel = new PoseChannel();
  const previousWindow = globalThis.window;
  const previousPeer = globalThis.RTCPeerConnection;
  let ghost;
  t.after(() => {
    ghost?.stop();
    globalThis.window = previousWindow;
    globalThis.RTCPeerConnection = previousPeer;
  });
  globalThis.window = globalThis;
  globalThis.RTCPeerConnection = class extends EventTarget {
    iceGatheringState = "complete";
    constructor(configuration) {
      super();
      assert.deepEqual(configuration, { iceServers: [] });
    }
    createDataChannel(label, options) {
      assert.equal(label, channel.label);
      assert.deepEqual(options, { ordered: false, maxRetransmits: 0 });
      return channel;
    }
    createOffer() {
      return { type: "offer", sdp: "test-description" };
    }
    setLocalDescription(description) {
      this.localDescription = description;
    }
    close() {}
  };

  const frame = new EventTarget();
  const modes = [];
  const requests = [];
  const sentByHttps = [];
  const arrived = new Map();
  const departedAt = performance.now() - 250;
  const nowInRace = () => performance.now() - departedAt;
  const body = (sequence, x, observedMs = nowInRace() - 20) => ({
    sequence, observedMs, life: 1, pose: { room: 1, x, y: 50, face: 1, frame: "kid-15" }
  });
  let sampleGhost;
  let publishHttps;
  frame.addEventListener("carrera:ghost-sampler", ({ detail }) => { sampleGhost = detail; });
  ghost = createGhostExchange(frame, async (raceId, sample) => {
    const elapsedMs = nowInRace();
    sentByHttps.push(sample);
    return { raceId, elapsedMs, ...(publishHttps ? {
      sample: { ...publishHttps, ageMs: elapsedMs - publishHttps.observedMs }
    } : {}) };
  }, {}, () => {}, {
    role: "host",
    async request(action, body) {
      requests.push(action);
      arrived.get(action)?.();
      return { attemptId: body.attemptId ?? "attempt" };
    },
    onTransport: (mode) => modes.push(mode)
  });
  frame.dispatchEvent(new CustomEvent("carrera:loaded", {
    detail: (pose) => pose.room === 1 && pose.frame === "kid-15"
  }));
  const offered = new Promise((resolve) => arrived.set("offer", resolve));
  ghost.allowDirect(true);
  ghost.watch("race", { name: "Invitado", outcome: "racing" }, true);
  await offered;
  channel.open();
  function observeLocal(room) {
    const { pose } = body(1, 40);
    frame.dispatchEvent(new CustomEvent("carrera:pose", { detail: { room, life: 1, pose: { ...pose, room } } }));
  }
  observeLocal(1);
  return {
    channel, body, modes, requests, sentByHttps, observeLocal,
    draw: () => sampleGhost(() => true),
    fallbackPose(sample) { publishHttps = sample; }
  };
}

test("the Ghost confirms direct transport only after drawing a valid channel pose and recovers via HTTPS", async (t) => {
  const { channel, body, modes, requests, draw, fallbackPose, sentByHttps, observeLocal } = await playDirect(t);
  assert.equal(channel.sent.length, 1);
  assert(channel.sent[0].sample.pose);
  channel.receive({ raceId: "old-race", sample: body(8, 90) });
  channel.receive({ raceId: "race", sample: body(8, 90, 10000) });
  const invalid = body(8, 90);
  invalid.pose.frame = "kid-99999";
  channel.receive({ raceId: "race", sample: invalid });
  assert.equal(draw(), null);
  assert.deepEqual(modes, ["connecting"]);
  const direct = body(1, 50);
  channel.receive({ raceId: "race", sample: direct });
  assert.deepEqual(modes, ["connecting"]);
  assert.deepEqual(draw(), direct.pose);
  assert.deepEqual(modes, ["connecting", "direct"]);
  observeLocal(2);
  assert.equal(draw(), null);
  assert.equal(modes.at(-1), "waitingPose");
  observeLocal(1);
  assert.deepEqual(draw(), direct.pose);
  assert.equal(modes.at(-1), "direct");

  channel.close();
  assert.equal(draw(), null);
  assert.equal(modes.at(-1), "fallback");
  assert(requests.includes("close"));
  const https = body(2, 75, direct.observedMs + 1);
  fallbackPose(https);
  await wait(170);
  assert.deepEqual(draw(), https.pose);
  assert(sentByHttps.some((sample) => sample?.pose.x === 40));
  assert.equal(modes.at(-1), "fallback");
});

test("an open channel with no new valid visual poses switches back permanently", async (t) => {
  const { channel, body, modes, draw } = await playDirect(t);
  const last = body(1, 50);
  channel.receive({ raceId: "race", sample: last });
  assert.deepEqual(draw(), last.pose);
  await wait(1100);
  channel.receive({ raceId: "race", sample: last });
  await wait(1000);
  assert.equal(channel.readyState, "closed");
  assert.equal(draw(), null);
  assert.equal(modes.at(-1), "fallback");
});
