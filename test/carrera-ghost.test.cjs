"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");

const { createGhostTimeline } = require("../assets/carrera/ghost-timeline.mjs");
const { createGhostCapture } = require("../assets/carrera/ghost-capture.mjs");

function observation(sequence, observedMs, x, overrides = {}) {
  return {
    sequence, observedMs, life: 1,
    pose: { room: 1, x, y: 50, face: 1, frame: "kid-15" },
    ...overrides
  };
}

const clear = () => true;

test("capture time is relative to the departure and missing observations leave a sequence gap", () => {
  const capture = createGhostCapture();
  const { pose } = observation(1, 100, 50);
  capture.record({ room: 1, life: 1, pose }, 490);
  assert.equal(capture.sample(500), undefined);
  capture.record({ room: null, life: 1, pose: null }, 570);
  assert.equal(capture.sample(500), undefined);
  capture.record({ room: 1, life: 1, pose }, 650);
  assert.deepEqual(capture.sample(500), observation(3, 150, 50));
});

test("draws between real capture times using the observed frame, facing and crop", () => {
  const timeline = createGhostTimeline("race");
  const first = observation(1, 100, 50);
  first.pose.crop = [0, 3, 20, 40];
  const second = observation(2, 180, 70);
  second.pose.y = 34;
  second.pose.frame = "kid-16";
  timeline.accept("race", first, 500, 2000);
  timeline.accept("race", second, 550, 2050);

  assert.deepEqual(timeline.poseAt(300, 600, 1, clear), { ...first.pose, x: 60, y: 42 });
  assert.deepEqual(timeline.poseAt(430, 730, 1, clear), second.pose);
});

test("wrong-race, duplicate, late and invalid samples cannot refresh or reorder playback", () => {
  const timeline = createGhostTimeline("race");
  const keep = observation(2, 180, 70);
  assert(timeline.accept("race", keep, 550, 2400));
  for (const [race, sample] of [
    ["other", observation(3, 260, 80)],
    ["race", observation(2, 260, 80)],
    ["race", observation(3, 180, 80)],
    ["race", observation(3, 140, 80)],
    ["race", observation(3, 260, Infinity)]
  ]) {
    assert(!timeline.accept(race, sample, 630, 2500));
  }
  assert.deepEqual(timeline.poseAt(300, 2399, 1, clear), keep.pose);
  assert.equal(timeline.poseAt(300, 2400, 1, clear), null);
});

test("transport changes drop the path and keep Carrera sequence and life progression", () => {
  const timeline = createGhostTimeline("race");
  const https = observation(1, 100, 50);
  const direct = observation(2, 180, 70);
  assert(timeline.accept("race", https, 500, 2000));
  assert(timeline.accept("race", direct, 550, 2100, "direct"));
  assert.deepEqual(timeline.poseAt(300, 600, 1, clear), direct.pose);
  const next = observation(3, 260, 90);
  assert(!timeline.accept("race", next, 650, 2200), "HTTPS cannot replace an active direct pose");
  assert.deepEqual(timeline.poseAt(380, 650, 1, clear), direct.pose);

  timeline.fallbackToHttps();
  assert.equal(timeline.poseAt(380, 650, 1, clear), null);
  assert(!timeline.accept("race", next, 650, 2200, "direct"), "a late direct pose cannot reopen the channel");
  assert(!timeline.accept("race", direct, 650, 2200), "the last direct pose is not replayed by HTTPS");
  assert(!timeline.accept("race", next, 650, 650), "an expired pose cannot repopulate the Ghost");
  assert(timeline.accept("race", next, 650, 2200));
  assert.deepEqual(timeline.poseAt(380, 650, 1, clear), next.pose);
});

test("Habitación and life changes or gaps draw the current observation without a connecting path", () => {
  const first = observation(1, 100, 50);
  const regular = observation(2, 180, 70);
  for (const next of [
    observation(2, 180, 70, { pose: { ...regular.pose, room: 2 } }),
    observation(2, 180, 70, { life: 2 }),
    observation(3, 180, 70),
    observation(2, 280, 70),
    observation(2, 180, 150)
  ]) {
    const timeline = createGhostTimeline("race");
    timeline.accept("race", first, 500, 2000);
    timeline.accept("race", next, 550, 2100);
    assert.deepEqual(timeline.poseAt(300, 600, next.pose.room, clear), next.pose);
  }

  const timeline = createGhostTimeline("race");
  timeline.accept("race", first, 500, 2000);
  timeline.accept("race", observation(2, 180, 0, { pose: null }), 550, 2100);
  assert.equal(timeline.poseAt(300, 600, 1, clear), null);
  assert(!timeline.accept("race", observation(3, 260, 60), 620, 2200));
  const respawn = observation(4, 340, 80, { life: 2 });
  assert(timeline.accept("race", respawn, 700, 2300));
  assert.deepEqual(timeline.poseAt(450, 710, 1, clear), respawn.pose);
});

test("a local cut, blocked path, or expired endpoint skips playback through the old poses", () => {
  const first = observation(1, 100, 50);
  const second = observation(2, 180, 70);
  for (const scenario of ["local cut", "blocked path", "expired endpoint"]) {
    const timeline = createGhostTimeline("race");
    timeline.accept("race", first, 500, 2000);
    timeline.accept("race", second, 550, 2100);
    if (scenario === "local cut") {
      timeline.resetPath();
    }
    const endpointExpired = scenario === "expired endpoint";
    assert.deepEqual(timeline.poseAt(endpointExpired ? 260 : 300, endpointExpired ? 2000 : 600, 1,
      () => scenario !== "blocked path"), second.pose);
    assert.deepEqual(timeline.poseAt(310, 2001, 1, clear), second.pose);
  }
});

test("returning to a Habitación never plays a path captured while the observer was away", () => {
  const timeline = createGhostTimeline("race");
  const outside = observation(2, 180, 50);
  const afterReturn = observation(3, 260, 70);
  const next = observation(4, 340, 90);
  timeline.accept("race", observation(1, 100, 30), 520, 2000);
  timeline.resetPath(220);
  timeline.accept("race", outside, 620, 2100);
  assert.deepEqual(timeline.poseAt(330, 640, 1, clear), outside.pose);
  timeline.accept("race", afterReturn, 650, 2200);
  assert.deepEqual(timeline.poseAt(380, 660, 1, clear), afterReturn.pose);
  timeline.accept("race", next, 720, 2300);
  assert.deepEqual(timeline.poseAt(460, 735, 1, clear), { ...next.pose, x: 80 });
});
