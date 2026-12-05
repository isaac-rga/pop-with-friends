"use strict";

const assert = require("node:assert/strict");
const { performance } = require("node:perf_hooks");
const { setTimeout: wait } = require("node:timers/promises");
const { frames: kidFrames } = require("../../assets/gfx/kid.json");
const { frames: shadowFrames } = require("../../assets/gfx/shadow.json");

const frame = (page) => page.frame({ url: /\/jugar\.html/ });
const ghostRequests = "**/api/carrera/room/ghost";
const interpolationFrom = { room: 20, x: 253, y: 55, face: -1, frame: "kid-151" };
const interpolationTo = { ...interpolationFrom, x: 274 };

function ghostFrame(frame) {
  const shadow = frame.replace("kid-", "shadow-");
  return Object.hasOwn(shadowFrames, shadow) ? shadow : frame;
}

function ghostPose([x, y, face, frame, crop]) {
  const name = ghostFrame(frame);
  const { w, h } = (shadowFrames[name] ?? kidFrames[name]).frame;
  return [x, y, face, name, ...(crop ? [[crop[0], crop[1], Math.min(crop[2], w - crop[0]),
    Math.min(crop[3], h - crop[1])]] : [])];
}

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
      ghost: ghost?.visible ? { ...appearance(ghost), atlas: ghost.key } : null, alpha: ghost?.alpha, tint: ghost?.tint,
      drawnInViewport: Boolean(ghost?.visible && ghost.inCamera && ghost.renderable),
      betweenPrinceAndForeground: game.world.getIndex(kid) < game.world.getIndex(ghost) &&
        game.world.getIndex(ghost) < game.world.getIndex(level.front),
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
  }, pose && { ...pose, frame: ghostFrame(pose.frame) });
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
      record(ghost, traces.ghost, { atlas: ghost?.key });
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

function findGhostObservation(actual, at, pose, allowInterpolation) {
  const expected = JSON.stringify(pose);
  const exact = actual.findLast((entry) => entry.at <= at + 25 &&
    entry.pose && JSON.stringify(ghostPose(entry.pose)) === expected);
  if (exact || !allowInterpolation) {
    return exact;
  }

  const [x, y, ...appearance] = pose;
  const index = actual.findLastIndex(({ at: time, room, pose: source }, i) => {
    const next = actual[i + 1];
    if (!source || !next?.pose || next.room !== room || next.at > at + 25 ||
        next.at - time > 120 || source[2] !== next.pose[2]) {
      return false;
    }
    const [fromX, fromY, ...fromAppearance] = ghostPose(source);
    if (JSON.stringify(fromAppearance) !== JSON.stringify(appearance)) {
      return false;
    }
    const [toX, toY] = next.pose;
    const progress = fromX === toX ? (y - fromY) / (toY - fromY) : (x - fromX) / (toX - fromX);
    return progress > 0 && progress < 1 &&
      Math.abs(fromX + (toX - fromX) * progress - x) < 0.0001 &&
      Math.abs(fromY + (toY - fromY) * progress - y) < 0.0001;
  });
  return index === -1 ? undefined : { ...actual[index], interpolated: true };
}

async function waitForBriefGhostPose(observer, runner, { action, face, croppedFrame }, move) {
  await frame(runner).evaluate(({ action, face, croppedFrame }) => {
    const game = Phaser.GAMES[0];
    const matches = action && new RegExp(action);
    function hold({ detail: { pose } }) {
      const { kid } = game.state.getCurrentState();
      if (!pose || (matches && !matches.test(kid.action)) || (face !== undefined && pose.face !== face) ||
          (croppedFrame && (pose.frame !== croppedFrame || !pose.crop))) {
        return;
      }
      window.frameElement.removeEventListener("carrera:pose", hold);
      game.paused = true;
    }
    // A brief frame can otherwise fall entirely between two HTTPS exchanges.
    window.frameElement.addEventListener("carrera:pose", hold);
  }, { action: action?.source, face, croppedFrame });
  try {
    await move();
    await frame(runner).waitForFunction(() => Phaser.GAMES[0].paused);
    if (croppedFrame) {
      await frame(observer).waitForFunction((name) => window.ghostTraces.ghost.some(({ pose }) =>
        pose?.length === 5 && pose[3] === name), croppedFrame);
    } else {
      await waitForGhost(observer, (await readScene(runner)).kid);
    }
  } finally {
    await frame(runner).evaluate(() => { Phaser.GAMES[0].paused = false; });
  }
}

async function checkGhost(host, guest, allowInterpolation = false) {
  await Promise.all([settle(host), settle(guest)]);
  const rival = await readScene(guest);
  await waitForGhost(host, rival.kid);
  const observer = await readScene(host);
  assert.equal(observer.room, rival.room);
  assert.deepEqual(observer.ghost, { ...rival.kid, frame: "shadow-15", atlas: "shadow" });
  assert(observer.betweenPrinceAndForeground);
  assert(observer.alpha > 0 && observer.alpha <= 1);
  assert.equal(observer.tint, 0xffffff);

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
  for (const [key, face] of [["ArrowLeft", -1], ["ArrowRight", 1]]) {
    await waitForBriefGhostPose(host, guest, { action: /^turn$/, face }, () =>
      pressUntil(guest, [key], () => Phaser.GAMES[0].state.getCurrentState().kid.action === "turn"));
    await settle(guest, face);
  }
  await pressUntil(guest, ["ArrowUp"], () => /jump/.test(Phaser.GAMES[0].state.getCurrentState().kid.action));
  await settle(guest);
  await waitForBriefGhostPose(host, guest, { action: /land/ }, () =>
    pressUntil(guest, ["ArrowRight"], () => {
      const game = Phaser.GAMES[0];
      return game.state.getCurrentState().kid.inFallDown || game.paused;
    }));
  await settle(guest);
  await wait(250);
  guest.off("request", onRequest);

  const [seen, actual] = await Promise.all([
    frame(host).evaluate(() => window.ghostTraces.ghost.filter(({ pose }) => pose)),
    frame(guest).evaluate(() => window.ghostTraces.prince)
  ]);
  const matches = seen.map(({ at, pose, atlas }) => {
    const observation = findGhostObservation(actual, at, pose, allowInterpolation);
    assert(observation, `Ghost drew an unobserved pose ${JSON.stringify(pose)}`);
    assert.equal(atlas, pose[3].startsWith("shadow-") ? "shadow" : "carrera-ghost-silhouette");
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
  const movementLag = matches.filter(({ action, interpolated }) => action !== "stand" && !interpolated)
    .map(({ lagMs }) => lagMs);
  const interpolatedFrames = matches.filter(({ interpolated }) => interpolated).length;
  console.log(JSON.stringify({
    check: "ghost-motion", route: new URL(host.url()).pathname, contexts: 2,
    observedFrames: matches.length - interpolatedFrames, interpolatedFrames,
    actions: [...new Set(observed)], visibleGhostExpiredAndRecovered: true,
    movementLagMs: summarize(movementLag),
    exchangeIntervalMs: summarize(exchanges.slice(1).map((time, index) => Math.round(time - exchanges[index])))
  }));
}

async function spawnInRoom(page, room, location) {
  await page.route("**/assets/maps/level1.json", async (route) => {
    const response = await route.fetch();
    const map = await response.json();
    map.prince = { ...map.prince, room, location, offset: 0 };
    await route.fulfill({ response, json: map });
  });
}

async function captureGhostSweep(page) {
  await page.addInitScript(() => {
    document.addEventListener("carrera:ghost-sampler", (event) => {
      const sample = event.detail;
      Object.defineProperty(event, "detail", { value(canTraverse) {
        window.ghostCanTraverse ??= canTraverse;
        return sample(canTraverse);
      } });
    }, { capture: true, once: true });
  });
}

async function checkGhostInterpolation(observer, runner, worker) {
  await observer.waitForFunction(() => Boolean(window.ghostCanTraverse));
  const sweep = await observer.evaluate(([from, to]) => {
    const canTraverse = window.ghostCanTraverse;
    const edge = { ...from, x: 289 };
    const wall = { room: 20, x: 60, y: 140, face: -1, frame: "kid-15" };
    return {
      inside: canTraverse(from, to),
      crossesEdge: canTraverse(edge, { ...edge, x: 292 }),
      crossesWall: canTraverse(wall, { ...wall, x: 76 })
    };
  }, [interpolationFrom, interpolationTo]);
  assert.deepEqual(sweep, { inside: true, crossesEdge: false, crossesWall: false });
  await runner.route(ghostRequests, (route) => route.continue({
    postData: { ...route.request().postDataJSON(), sample: null }
  }));
  const publisher = await runner.waitForRequest((request) => request.url().endsWith("/api/carrera/room/ghost"));
  const authorization = (await publisher.allHeaders()).authorization;
  assert(Boolean(authorization), "The fixture needs the local runner's seat");
  const headers = { authorization, origin: new URL(publisher.url()).origin, "content-type": "application/json" };
  const replies = [];
  const expected = new Map();
  let clock;
  let failure;

  async function publishBeforePoll(route) {
    try {
      const { raceId } = route.request().postDataJSON();
      async function publish(sample) {
        const response = await worker.dispatchFetch(publisher.url(), {
          method: "POST", headers, body: JSON.stringify({ raceId, sample })
        });
        assert.equal(response.status, 200);
        const { elapsedMs } = await response.json();
        clock = { elapsedMs, receivedAt: performance.now() };
      }
      // Stage the fixture through the real Worker before the observer's HTTPS poll.
      if (!clock) {
        await publish(null);
      }
      // Advance the last Worker time from its receipt to avoid sending a future pose.
      const observedMs = Math.floor(clock.elapsedMs + (performance.now() - clock.receivedAt));
      const pose = expected.size % 2 === 0 ? interpolationFrom : interpolationTo;
      const sequence = 10001 + expected.size;
      await publish({ sequence, life: 1, observedMs, pose });
      expected.set(sequence, pose);
      await route.continue();
    } catch (error) {
      const detail = error instanceof assert.AssertionError ? error.message : "The local Worker did not deliver the fixture pose";
      failure ??= new Error(detail);
      await route.abort();
    }
  }

  function record(response) {
    if (response.ok() && response.url().endsWith("/api/carrera/room/ghost")) {
      replies.push(response.json().catch(() => ({})));
    }
  }

  observer.on("response", record);
  await observer.route(ghostRequests, publishBeforePoll);
  try {
    const witness = await frame(observer).waitForFunction(([from, to]) => {
      const game = Phaser.GAMES[0];
      const { kid, level } = game.state.getCurrentState();
      const { x: roomX, y: roomY } = level.rooms[from.room];
      const ghost = game.world.children.find(({ name }) => name === "Carrera Ghost");
      if (kid.room !== from.room || !ghost?.visible || !ghost.inCamera || !ghost.renderable || ghost.key !== "shadow" ||
          ghost.frameName !== "shadow-151" || ghost.y - roomY * PrinceJS.ROOM_HEIGHT !== from.y) {
        return false;
      }
      const x = ghost.x - roomX * PrinceJS.ROOM_WIDTH;
      return x > from.x && x < to.x && x;
    }, [interpolationFrom, interpolationTo], { timeout: 5000 });
    if (failure) {
      throw failure;
    }
    const observations = (await Promise.all(replies)).map(({ sample }) => sample)
      .filter((sample) => expected.has(sample?.sequence));
    assert(observations.length >= 2);
    for (const { sequence, pose } of observations) {
      assert.deepEqual(pose, expected.get(sequence));
    }
    console.log(JSON.stringify({
      check: "ghost-https-interpolation", route: new URL(observer.url()).pathname, room: interpolationFrom.room,
      endpoints: [interpolationFrom.x, interpolationTo.x], renderedX: await witness.jsonValue(),
      replies: observations.length, maxAgeMs: Math.max(...observations.map(({ ageMs }) => ageMs)),
      stepMs: observations.slice(1).map(({ observedMs }, index) => Math.round(observedMs - observations[index].observedMs)),
      edgeBlocked: !sweep.crossesEdge, wallBlocked: !sweep.crossesWall
    }));
  } catch (error) {
    throw failure ?? error;
  } finally {
    observer.off("response", record);
    await observer.unroute(ghostRequests, publishBeforePoll);
  }
}

async function checkGhostWallSweep(observer, runner) {
  await Promise.all([settle(observer), settle(runner)]);
  await observer.waitForFunction(() => Boolean(window.ghostCanTraverse));
  await frame(runner).evaluate(() => {
    const game = Phaser.GAMES[0];
    window.princeTicks = [];
    window.frameElement.addEventListener("carrera:pose", ({ detail: { pose } }) => {
      window.princeTicks.push({ action: game.state.getCurrentState().kid.action, pose });
    });
  });
  await focusCanvas(runner);
  await pressUntil(runner, ["ArrowRight"], () => Phaser.GAMES[0].state.getCurrentState().kid.charBlockX >= 8);
  const ticks = await frame(runner).evaluate(() => {
    const first = window.princeTicks.findIndex(({ action }) => action === "running");
    return first < 0 ? [] : window.princeTicks.slice(first, first + 12);
  });
  assert.equal(ticks.length, 12);
  assert(ticks.every(({ action, pose }) => action === "running" && pose?.room === 20 && pose.y === 119));
  const poses = ticks.map(({ pose }) => pose);
  assert(poses.slice(1).every(({ x }, index) => x > poses[index].x));

  const result = await frame(observer).evaluate(async (poses) => {
    const { createGhostTimeline } = await import(new URL("assets/carrera/ghost-timeline.mjs", document.baseURI));
    const canTraverse = window.parent.ghostCanTraverse;
    const delays = [22, 29, 16, 23];
    function replay(poses) {
      const timeline = createGhostTimeline("sweep");
      let index = 0;
      const drawn = [];
      for (let now = 160; now <= 160 + (poses.length - 1) * 80; now += 16) {
        while (index < poses.length) {
          const observedMs = index * 80;
          const receivedAt = observedMs + delays[index % delays.length];
          if (receivedAt > now) {
            break;
          }
          const sample = { sequence: index + 1, life: 1, observedMs, pose: poses[index] };
          if (!timeline.accept("sweep", sample, receivedAt, observedMs + 1500)) {
            throw new Error(`Replay rejected observation ${sample.sequence}`);
          }
          index++;
        }
        drawn.push(timeline.poseAt(now, now, poses[0].room, canTraverse));
      }
      return drawn;
    }

    function fallsBack(from, to) {
      return replay([from, to])[1].x === to.x;
    }

    const game = Phaser.GAMES[0];
    const { level } = game.state.getCurrentState();
    const ghost = game.world.children.find((sprite) => sprite.name === "Carrera Ghost");
    const roomX = level.rooms[20].x * PrinceJS.ROOM_WIDTH;
    const drawnX = replay(poses).map((pose) => {
      window.frameElement.dispatchEvent(new CustomEvent("carrera:ghost", { detail: pose }));
      if (!ghost.visible) {
        throw new Error("Ghost must stay visible during the measured run");
      }
      return ghost.x - roomX;
    });
    const deltas = drawnX.slice(1).map((x, index) => Math.abs(x - drawnX[index]));
    // An empty row in Habitación 20. Shadow-151 is eight pixels wider than kid-151.
    const edge = { room: 20, x: 289, y: 55, face: -1, frame: "kid-151" };
    const solid = { room: 20, x: 60, y: 140, face: -1, frame: "kid-15" };
    const gate = { room: 5, x: 187, y: 49, face: -1, frame: "kid-15" };
    const afterGate = { ...gate, x: 208 };
    const observerGate = level.getTileAt(5, 0, 5);
    return {
      intervals: deltas.length,
      stationary: deltas.filter((dx) => dx === 0).length,
      maxStep: Number(Math.max(...deltas).toFixed(2)),
      interiorInterpolates: !fallsBack({ ...edge, x: 270 }, { ...edge, x: 273 }),
      edgeFallsBack: fallsBack(edge, { ...edge, x: 292 }),
      solidFallsBack: fallsBack(solid, { ...solid, x: 76 }),
      wallInteriorFallsBack: fallsBack({ ...solid, x: 48 }, { ...solid, x: 54 }),
      gateClosed: observerGate.state === PrinceJS.Tile.Gate.STATE_CLOSED,
      blockedGateFallsBack: fallsBack(gate, afterGate)
    };
  }, poses);
  console.log(JSON.stringify({ check: "ghost-wall-sweep", room: 20, inputs: poses.map(({ x, frame }) => [x, frame]), ...result }));
  assert.equal(result.stationary, 0, "Ghost must keep moving along the clear row above the wall");
  assert(result.maxStep <= 3.5, "Ghost must draw positions between running observations");
  assert(result.interiorInterpolates && result.edgeFallsBack, "The full Shadow Man frame must stay within the Habitación");
  assert(result.solidFallsBack && result.wallInteriorFallsBack, "The solid wall must still block interpolation");
  assert(result.gateClosed && result.blockedGateFallsBack, "The observer's closed gate must use the latest observation");
}

async function crossTo(page, key, room, cameraX) {
  await focusCanvas(page);
  // The camera can switch a tick before the Prince changes logical Habitación.
  await pressUntil(page, [key], (target) => Phaser.GAMES[0].state.getCurrentState().kid.room === target, room);
  await settle(page);
  assert.equal((await readScene(page)).camera[1], cameraX);
}

async function checkGhostFrames(page) {
  const frames = await frame(page).evaluate(() => {
    const game = Phaser.GAMES[0];
    const { kid, level } = game.state.getCurrentState();
    const ghost = game.world.children.find((sprite) => sprite.name === "Carrera Ghost");
    const room = level.rooms[kid.room];
    const cases = [
      ["kid-150", 1],
      ["kid-150", -1, [0, 7, 28, 38]],
      ["kid-135r", 1, [0, 3, 9, 53]],
      ["kid-150", -1, [0, 3, 128, 128]],
      ["kid-15", 1],
      ["kid-170", -1]
    ];
    return cases.map(([name, face, crop]) => {
      window.frameElement.dispatchEvent(new CustomEvent("carrera:ghost", {
        detail: { room: kid.room, x: 200, y: 110, face, frame: name, crop }
      }));
      if (!ghost.visible) {
        return null;
      }
      const { texture, cropRect } = ghost;
      const source = texture.baseTexture.source;
      const { x, y, width, height } = texture.crop;
      const pixels = (image, x, y, width, height) => {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        context.drawImage(image, x, y, width, height, 0, 0, width, height);
        return context.getImageData(0, 0, width, height).data;
      };
      let exactMask = null;
      if (name === "kid-135r") {
        const prince = pixels(game.cache.getImage("kid"), 62, 1910, 9, 50);
        const silhouette = pixels(source, x, y, width, height);
        const firstOpaque = prince.findIndex((value, i) => i % 4 === 3 && value === 255);
        const color = silhouette.slice(firstOpaque - 3, firstOpaque);
        const [red, green, blue] = color;
        exactMask = firstOpaque >= 3 && red < green && green < blue && red > 0 && blue < 160 &&
          silhouette.length === prince.length && silhouette.every((value, i) => {
            const channel = i % 4;
            return channel === 3 ? value === prince[i] : prince[i + 3 - channel] !== 255 || value === color[channel];
          });
      }
      return {
        frame: ghost.frameName, usesShadowArt: source === game.cache.getImage("shadow"), exactMask,
        sourceRect: [x, y, width, height], crop: cropRect && [cropRect.x, cropRect.y, cropRect.width, cropRect.height],
        size: [ghost.width, ghost.height], anchor: [ghost.anchor.x, ghost.anchor.y], scale: [ghost.scale.x, ghost.scale.y],
        roomPosition: [ghost.x - room.x * PrinceJS.ROOM_WIDTH, ghost.y - room.y * PrinceJS.ROOM_HEIGHT]
      };
    });
  });
  const shown = (frame, sourceRect, face, crop = null, exactMask = null) => ({
    frame, usesShadowArt: frame.startsWith("shadow-"), exactMask, sourceRect, crop,
    size: [-face * sourceRect[2], sourceRect[3]], anchor: [0, 1], scale: [-face, 1], roomPosition: [200, 110]
  });
  assert.deepEqual(frames, [
    shown("shadow-150", [360, 117, 34, 35], 1),
    shown("shadow-150", [360, 124, 28, 28], -1, [0, 7, 28, 28]),
    shown("kid-135r", [62, 1910, 9, 50], 1, [0, 3, 9, 50], true),
    shown("shadow-150", [360, 120, 34, 32], -1, [0, 3, 34, 32]),
    shown("shadow-15", [279, 386, 12, 41], 1),
    null
  ]);
  console.log(JSON.stringify({ check: "ghost-frame-bounds", route: new URL(page.url()).pathname,
    nativeFrame: "shadow-150", exactSilhouette: "kid-135r", cropCleared: true, unknownFrameHidden: true }));
}

async function checkGhostJumps(host, guest, allowInterpolation = false) {
  await Promise.all([settle(host), settle(guest)]);
  await waitForGhost(host, (await readScene(guest)).kid);
  await recordPrinceAndGhost(host);
  await focusCanvas(guest);
  await recordPrinceAndGhost(guest);
  const jumpFrames = ["kid-78", "kid-79", "kid-81"];
  for (const croppedFrame of jumpFrames) {
    await waitForBriefGhostPose(host, guest, { croppedFrame }, () =>
      pressUntil(guest, ["ArrowUp"], () => Phaser.GAMES[0].state.getCurrentState().kid.action === "jumpup"));
    await settle(guest);
    await waitForGhost(host, (await readScene(guest)).kid);
  }
  const [sourceTicks, ghostJump] = await Promise.all([
    frame(guest).evaluate(() => window.ghostTraces.prince),
    frame(host).evaluate(() => window.ghostTraces.ghost.filter(({ pose }) => pose))
  ]);
  const ghostCrops = ghostJump.filter(({ pose }) => pose.length === 5);
  for (const frameName of jumpFrames) {
    assert(ghostCrops.some(({ pose }) => pose[3] === frameName), `Vertical jump did not draw ${frameName}`);
  }
  for (const { at, pose, atlas } of ghostCrops) {
    assert.equal(atlas, "carrera-ghost-silhouette");
    assert(findGhostObservation(sourceTicks, at, pose, allowInterpolation));
  }
  assert.equal(ghostJump.at(-1).atlas, "shadow");
  assert.equal(ghostJump.at(-1).pose.length, 4);
  console.log(JSON.stringify({ check: "ghost-vertical-jump", route: new URL(host.url()).pathname,
    croppedFrames: [...new Set(ghostCrops.map(({ pose }) => pose[3]))], returnedToFullShadowFrame: true }));

  await pressUntil(guest, ["ArrowRight", "ArrowUp"], () => {
    return /^(stand|run)jump$/.test(Phaser.GAMES[0].state.getCurrentState().kid.action);
  });
  const drawnJump = await frame(host).waitForFunction(() => window.ghostTraces.ghost.find(({ pose, atlas }) => {
    if (!pose || atlas !== "shadow") {
      return false;
    }
    const number = Number(pose[3].slice("shadow-".length));
    return number >= 16 && number <= 44;
  }));
  const { at, pose: drawnPose } = await drawnJump.jsonValue();
  const ticks = await frame(guest).evaluate(() => window.ghostTraces.prince);
  const observation = findGhostObservation(ticks, at, drawnPose, allowInterpolation);
  assert(observation && /^(stand|run)jump$/.test(observation.action),
    `Ghost jump ${drawnPose[3]} must come from an observed Prince jump`);
  console.log(JSON.stringify({ check: "ghost-forward-jump", route: new URL(host.url()).pathname,
    action: observation.action, drawnFrame: drawnPose[3] }));
  await checkGhostFrames(host);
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
  let lastRoomSevenRequest;
  let replaying = false;
  await guest.route(ghostRequests, async (route) => {
    const request = route.request();
    const body = request.postDataJSON();
    if (replaying) {
      return route.continue({ postData: { ...body, sample: null } });
    }
    if (body.sample?.pose?.room === 7) {
      lastRoomSevenRequest = request;
    }
    await route.continue();
  });
  await crossTo(guest, "ArrowRight", 7, camera7);
  await location(host, guestName, 7).waitFor();
  await location(guest, hostName, 20).waitFor();
  await waitForGhost(host, null);
  assert.deepEqual((await readScene(host)).kid, hostStart.kid);
  assert.deepEqual((await readScene(host)).camera, hostStart.camera);
  // Repeating an actual old pose through the public API does not keep its location alive.
  assert(lastRoomSevenRequest);
  const authorization = await lastRoomSevenRequest.headerValue("authorization");
  assert(authorization);
  const replayUrl = lastRoomSevenRequest.url();
  const replayHeaders = { authorization, origin: new URL(replayUrl).origin };
  const replayBody = lastRoomSevenRequest.postDataJSON();
  let lastHeartbeat;
  const observeHeartbeat = async (response) => {
    if (response.ok() && response.url().endsWith("/api/carrera/room")) {
      lastHeartbeat = await response.json().catch(() => null);
    }
  };
  guest.on("response", observeHeartbeat);
  replaying = true;
  const signal = host.getByText("Señal intermitente", { exact: true });
  const replayStarted = performance.now();
  let staleAfterMs;
  let duplicates;
  try {
    // Schedule the fixture's replays independently of when Chromium exchanges live poses.
    const completedReplays = Promise.all([0, 250, 500, 750, 1100].map(async (delay) => {
      await wait(delay);
      const reply = await guest.request.post(replayUrl, {
        headers: replayHeaders,
        data: replayBody,
        maxRedirects: 0,
        timeout: 1200 // Match Carrera's HTTPS request deadline.
      });
      try {
        assert.equal(reply.status(), 200);
        return performance.now() - replayStarted;
      } finally {
        await reply.dispose();
      }
    }));
    const signalAt = signal.waitFor({ timeout: 4000 }).then(() => performance.now() - replayStarted);
    const [signalElapsed, completedAt] = await Promise.all([signalAt, completedReplays]);
    staleAfterMs = Math.round(signalElapsed);
    duplicates = completedAt.filter((elapsed) => elapsed <= signalElapsed).length;
    assert(staleAfterMs >= 1300 && staleAfterMs < 3000);
    assert(duplicates > 3);
    assert(completedAt.at(-1) <= signalElapsed, "The late replay must reach the server before the stale signal");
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
  const { x, y, face, frame: currentFrame } = currentGuest.kid;
  assert.deepEqual(firstReappearance, ghostPose([x, y, face, currentFrame]));
  assert((await readScene(host)).drawnInViewport);
  assert.deepEqual((await readScene(host)).doors, hostStart.doors);
  await location(host, guestName, 7).waitFor({ state: "hidden" });
  await waitForGhost(guest, (await readScene(host)).kid);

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
    rooms: [20, 7], observerAndRunnerCrossedBothDirections: true, isolatedCameraAndDoors: true,
    staleAfterMs, duplicates, heartbeatStillActive: true }));
}

module.exports = {
  captureGhostSweep, checkGhost, checkGhostInterpolation, checkGhostJumps, checkGhostWallSweep,
  checkRoomsAndStaleGhost, readScene, recordPrinceAndGhost, settle, spawnInRoom, waitForGhost
};
