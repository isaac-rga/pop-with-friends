"use strict";

const assert = require("node:assert/strict");
const { setTimeout: wait } = require("node:timers/promises");

const frame = (page) => page.frame({ url: /\/jugar\.html/ });
const ghostRequests = "**/api/carrera/room/ghost";

function readScene(page) {
  return frame(page).evaluate(() => {
    const game = Phaser.GAMES[0];
    const { kid, currentCameraRoom, level } = game.state.getCurrentState();
    const ghost = game.world.children.find((sprite) => sprite.name === "Carrera Ghost");
    function appearance(sprite) {
      return { frame: sprite.frameName, x: sprite.x, y: sprite.y, face: -sprite.scale.x };
    }
    return {
      room: kid.room, action: kid.action, tile: [kid.charBlockX, kid.charBlockY],
      kid: appearance(kid), camera: [currentCameraRoom, game.camera.x, game.camera.y],
      doors: [level.getTileAt(9, 0, 7).state, level.getTileAt(4, 1, 9).state],
      ghost: ghost?.visible ? appearance(ghost) : null, alpha: ghost?.alpha, tint: ghost?.tint,
      drawnInViewport: Boolean(ghost?.visible && ghost.inCamera && ghost.renderable),
      drawnOverPrince: game.world.getIndex(ghost) > game.world.getIndex(kid),
      hasPhysics: Boolean(ghost?.body)
    };
  });
}

function waitForGhost(page, pose) {
  return frame(page).waitForFunction((expected) => {
    const game = Phaser.GAMES[0];
    const ghost = game.world.children.find((sprite) => sprite.name === "Carrera Ghost");
    if (!expected) {
      return !ghost?.visible;
    }
    return ghost?.visible && ghost.frameName === expected.frame && ghost.x === expected.x &&
      ghost.y === expected.y && -ghost.scale.x === expected.face;
  }, pose);
}

async function recordPrinceAndGhost(page) {
  await frame(page).evaluate(() => {
    const game = Phaser.GAMES[0];
    const traces = window.ghostTraces = { prince: [], ghost: [] };
    function record(sprite, trace, extra) {
      const crop = sprite?.cropRect;
      const pose = sprite?.visible ? [sprite.x, sprite.y, -sprite.scale.x, sprite.frameName,
        ...(crop ? [[crop.x, crop.y, crop.width, crop.height]] : [])] : null;
      if (JSON.stringify(pose) !== JSON.stringify(trace.at(-1)?.pose) || extra?.action !== trace.at(-1)?.action) {
        trace.push({ at: performance.timeOrigin + performance.now(), pose, ...extra });
      }
    }
    function capturePrince() {
      const { kid } = game.state.getCurrentState();
      record(kid, traces.prince, { action: kid.action, room: kid.room });
    }
    function captureGhost() {
      const ghost = game.world.children.find((sprite) => sprite.name === "Carrera Ghost");
      record(ghost, traces.ghost);
      requestAnimationFrame(captureGhost);
    }
    // Read the actual Prince at the end of each simulation tick, including ticks Chromium
    // can process between two paints. Read the other world's Ghost on its render loop.
    window.frameElement.addEventListener("carrera:pose", capturePrince);
    capturePrince();
    captureGhost();
  });
}

function settle(page, face) {
  return frame(page).waitForFunction((face) => {
    const { kid } = Phaser.GAMES[0].state.getCurrentState();
    return kid.alive && kid.action === "stand" && (!face || kid.charFace === face);
  }, face);
}

async function pressUntil(page, keys, condition, argument) {
  for (const key of keys) {
    await page.keyboard.down(key);
  }
  try {
    await frame(page).waitForFunction(condition, argument, { timeout: 4000 });
  } catch (error) {
    throw new Error(`Did not reach position with ${keys.join("+")}: ${JSON.stringify(await readScene(page))}`, { cause: error });
  } finally {
    for (const key of keys.toReversed()) {
      await page.keyboard.up(key);
    }
  }
}

async function focusCanvas(page) {
  await page.bringToFront();
  await frame(page).locator("canvas").evaluate((canvas) => {
    canvas.tabIndex = 0;
    canvas.focus();
  });
}

async function checkGhost(host, guest) {
  await Promise.all([settle(host), settle(guest)]);
  const rival = await readScene(guest);
  await waitForGhost(host, rival.kid);
  const observer = await readScene(host);
  assert.equal(observer.room, rival.room);
  assert.deepEqual(observer.ghost, rival.kid);
  assert(observer.drawnOverPrince);
  assert(observer.alpha > 0 && observer.alpha < 1);
  assert.notEqual(observer.tint, 0xffffff);

  await focusCanvas(guest);
  await recordPrinceAndGhost(guest);
  await recordPrinceAndGhost(host);
  const exchanges = [];
  const onRequest = (request) => {
    if (request.url().endsWith("/api/carrera/room/ghost")) {
      exchanges.push(performance.now());
    }
  };
  guest.on("request", onRequest);
  await pressUntil(guest, ["Shift", "ArrowRight"], () => {
    const { kid } = Phaser.GAMES[0].state.getCurrentState();
    return kid.action.startsWith("step") && kid.charFrame !== 15;
  });
  await settle(guest);
  await pressUntil(guest, ["ArrowLeft"], () => Phaser.GAMES[0].state.getCurrentState().kid.action === "turn");
  await settle(guest, -1);
  await pressUntil(guest, ["ArrowRight"], () => Phaser.GAMES[0].state.getCurrentState().kid.action === "turn");
  await settle(guest, 1);
  await pressUntil(guest, ["ArrowUp"], () => /jump/.test(Phaser.GAMES[0].state.getCurrentState().kid.action));
  await settle(guest);
  await pressUntil(guest, ["ArrowRight"], () => {
    const { kid } = Phaser.GAMES[0].state.getCurrentState();
    return kid.inFallDown;
  });
  await settle(guest);
  await wait(250);
  guest.off("request", onRequest);

  const [seen, actual] = await Promise.all([
    frame(host).evaluate(() => window.ghostTraces.ghost.filter(({ pose }) => pose)),
    frame(guest).evaluate(() => window.ghostTraces.prince)
  ]);
  const matches = seen.map(({ at, pose }) => {
    const observation = actual.findLast((entry) => entry.at <= at + 25 &&
      JSON.stringify(entry.pose) === JSON.stringify(pose));
    assert(observation, `Ghost drew an unobserved pose ${JSON.stringify(pose)}`);
    return { ...observation, lagMs: Math.round(at - observation.at) };
  });
  const observed = matches.map(({ action }) => action);
  for (const action of [/^stand$/, /^step/, /^turn/, /jump/, /^running$/, /fall/, /land/]) {
    assert(observed.some((pose) => action.test(pose)), `Missing ${action} in ${observed.join(", ")}`);
  }
  assert(matches.some(({ pose, action }) => action === "turn" && pose[2] === -1));
  assert(matches.some(({ pose, action }) => action === "turn" && pose[2] === 1));
  const after = await readScene(host);
  assert.deepEqual(after.kid, observer.kid);
  assert.deepEqual(after.camera, observer.camera);
  assert.deepEqual(after.doors, observer.doors);
  const settledPose = (await readScene(guest)).kid;
  await waitForGhost(host, settledPose);
  const beforeSilence = await host.locator("#race-clock").textContent();
  await host.route(ghostRequests, (route) => route.abort());
  const signal = host.getByText("Señal intermitente", { exact: true });
  try {
    await signal.waitFor({ timeout: 4000 });
    await waitForGhost(host, null);
    const heartbeat = await host.waitForResponse((response) => response.ok() && response.url().endsWith("/api/carrera/room"));
    assert((await heartbeat.json()).members.every(({ intermittent }) => !intermittent));
    assert.notEqual(await host.locator("#race-clock").textContent(), beforeSilence);
  } finally {
    await host.unroute(ghostRequests);
  }
  await waitForGhost(host, settledPose);
  await signal.waitFor({ state: "hidden" });
  function summarize(values) {
    const sorted = values.toSorted((a, b) => a - b);
    return { median: sorted[Math.floor(sorted.length / 2)], p95: sorted[Math.floor(sorted.length * 0.95)], max: sorted.at(-1) };
  }
  const movementLag = matches.filter(({ action }) => action !== "stand").map(({ lagMs }) => lagMs);
  console.log(JSON.stringify({
    check: "ghost-motion", route: new URL(host.url()).pathname, contexts: 2,
    observedFrames: matches.length, actions: [...new Set(observed)], visibleGhostExpiredAndRecovered: true,
    movementLagMs: summarize(movementLag),
    exchangeIntervalMs: summarize(exchanges.slice(1).map((time, index) => Math.round(time - exchanges[index])))
  }));
}

async function spawnInRoom20(page, location) {
  await page.route("**/assets/maps/level1.json", async (route) => {
    const response = await route.fetch();
    const map = await response.json();
    map.prince = { ...map.prince, room: 20, location, offset: 0 };
    await route.fulfill({ response, json: map });
  });
}

async function crossTo(page, key, room, cameraX) {
  await focusCanvas(page);
  // The camera can switch a tick before the Prince changes logical Habitación.
  await pressUntil(page, [key], (target) => Phaser.GAMES[0].state.getCurrentState().kid.room === target, room);
  await settle(page);
  assert.equal((await readScene(page)).camera[1], cameraX);
}

async function checkRoomsAndStaleGhost(host, guest, guestName, hostName) {
  await Promise.all([settle(host), settle(guest)]);
  const hostStart = await readScene(host);
  const guestStart = await readScene(guest);
  const camera20 = hostStart.camera[1];
  const camera7 = camera20 + 2 * 320; // Same map row, one scaled viewport to the right.
  assert(guestStart.kid.x < hostStart.kid.x);
  await waitForGhost(host, guestStart.kid);
  assert((await readScene(host)).drawnInViewport);
  assert(!(await readScene(host)).hasPhysics);

  const location = (page, name, room) => page.getByText(`${name} · Habitación ${room}`, { exact: true });
  let lastSample;
  await guest.route(ghostRequests, async (route) => {
    const { sample } = route.request().postDataJSON();
    if (sample?.pose?.room === 7) {
      lastSample = sample;
    }
    await route.continue();
  });
  await crossTo(guest, "ArrowRight", 7, camera7);
  await location(host, guestName, 7).waitFor();
  await location(guest, hostName, 20).waitFor();
  await waitForGhost(host, null);
  assert.deepEqual((await readScene(host)).kid, hostStart.kid);
  assert.deepEqual((await readScene(host)).camera, hostStart.camera);
  await guest.unroute(ghostRequests);

  // Repeating an actual old pose through the public API does not keep its location alive.
  assert(lastSample);
  let duplicates = 0;
  let lastHeartbeat;
  const observeHeartbeat = async (response) => {
    if (response.ok() && response.url().endsWith("/api/carrera/room")) {
      lastHeartbeat = await response.json().catch(() => null);
    }
  };
  guest.on("response", observeHeartbeat);
  await guest.route(ghostRequests, async (route) => {
    const body = route.request().postDataJSON();
    duplicates++;
    await route.continue({ postData: { ...body, sample: lastSample } });
  });
  const signal = host.getByText("Señal intermitente", { exact: true });
  const replayStarted = performance.now();
  let staleAfterMs;
  try {
    await signal.waitFor({ timeout: 4000 });
    staleAfterMs = Math.round(performance.now() - replayStarted);
    assert(staleAfterMs >= 1300 && staleAfterMs < 3000);
    assert(duplicates > 3);
    assert(!(await location(host, guestName, 7).isVisible()));
    await waitForGhost(host, null);
    assert(lastHeartbeat.result.members.every(({ outcome }) => outcome === "racing"));
    assert(lastHeartbeat.members.every(({ intermittent }) => !intermittent));
    await pressUntil(guest, ["ArrowRight"], () => Phaser.GAMES[0].state.getCurrentState().kid.charBlockX >= 3);
    await settle(guest);
  } finally {
    await guest.unroute(ghostRequests);
    guest.off("response", observeHeartbeat);
  }
  await location(host, guestName, 7).waitFor();
  await signal.waitFor({ state: "hidden" });

  // Fire room 7's original gate event in B's world while A is still independently in room 20.
  await frame(guest).evaluate(() => {
    const { level } = Phaser.GAMES[0].state.getCurrentState();
    level.fireEvent(4, PrinceJS.Level.TILE_RAISE_BUTTON);
  });
  assert.notEqual((await readScene(guest)).doors[0], guestStart.doors[0]);
  assert.deepEqual((await readScene(host)).doors, hostStart.doors);

  const currentGuest = await readScene(guest);
  assert.notEqual(currentGuest.kid.x, guestStart.kid.x);
  await recordPrinceAndGhost(host);
  await crossTo(host, "ArrowRight", 7, camera7);
  await waitForGhost(host, currentGuest.kid);
  const firstReappearance = await frame(host).evaluate(() => window.ghostTraces.ghost.find(({ pose }) => pose)?.pose);
  assert.deepEqual(firstReappearance, [currentGuest.kid.x, currentGuest.kid.y, currentGuest.kid.face, currentGuest.kid.frame]);
  assert((await readScene(host)).drawnInViewport);
  assert.deepEqual((await readScene(host)).doors, hostStart.doors);
  await location(host, guestName, 7).waitFor({ state: "hidden" });
  await waitForGhost(guest, (await readScene(host)).kid);

  await focusCanvas(guest);
  await recordPrinceAndGhost(guest);
  await pressUntil(guest, ["ArrowUp"], () => Phaser.GAMES[0].state.getCurrentState().kid.action === "jumpup");
  await settle(guest);
  await wait(250);
  const [sourceCrops, ghostCrops] = await Promise.all([
    frame(guest).evaluate(() => window.ghostTraces.prince.map(({ pose }) => pose).filter((pose) => pose?.length === 5)),
    frame(host).evaluate(() => window.ghostTraces.ghost.map(({ pose }) => pose).filter((pose) => pose?.length === 5))
  ]);
  assert(sourceCrops.length && ghostCrops.length, "The regular jump should show a cropped Ghost frame");
  for (const crop of ghostCrops) {
    assert(sourceCrops.some((source) => JSON.stringify(source) === JSON.stringify(crop)));
  }

  await crossTo(guest, "ArrowLeft", 20, camera20);
  await location(host, guestName, 20).waitFor();
  await waitForGhost(host, null);
  await crossTo(guest, "ArrowRight", 7, camera7);
  await waitForGhost(host, (await readScene(guest)).kid);
  await crossTo(host, "ArrowLeft", 20, camera20);
  await location(host, guestName, 7).waitFor();
  await location(guest, hostName, 20).waitFor();
  await waitForGhost(host, null);
  await waitForGhost(guest, null);
  console.log(JSON.stringify({ check: "ghost-rooms", route: new URL(host.url()).pathname, contexts: 2,
    rooms: [20, 7], observerAndRunnerCrossedBothDirections: true, isolatedCameraAndDoors: true, croppedFrames: ghostCrops.length,
    staleAfterMs, duplicates, heartbeatStillActive: true }));
}

module.exports = { checkGhost, checkRoomsAndStaleGhost, readScene, recordPrinceAndGhost, settle, spawnInRoom20, waitForGhost };
