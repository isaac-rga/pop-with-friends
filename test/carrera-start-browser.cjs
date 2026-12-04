"use strict";

const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { performance } = require("node:perf_hooks");
const { setTimeout: wait } = require("node:timers/promises");
const { createPrototypeServer } = require("../prototype/server.cjs");
const { dieAtFirstGuard, spawnAtLevelOneExit, climbLevelOneExit } = require("./support/prince-level-one.cjs");
const { checkGhost, checkRoomsAndStaleGhost, spawnInRoom20 } = require("./support/carrera-ghost.cjs");
const useSitesWorker = process.argv.includes("--sites-worker");
const useHosted = process.argv.includes("--hosted");
const ghostOnly = process.argv.includes("--ghost");
const hostName = "Anfitrión de prueba";
const guestName = "Invitado de prueba";

async function takeSeat(page, name, button) {
  await page.getByLabel("Tu nombre").fill(name);
  await page.getByRole("button", { name: button, exact: true }).click();
  await page.getByRole("heading", { name: "Tu sala" }).waitFor();
}

async function pair(browser, base, check, { configureHost, configureGuest, hosted } = {}) {
  const first = await browser.newContext();
  const second = await browser.newContext();
  try {
    for (const context of [first, second]) {
      await context.addInitScript(() => {
        window.raceTicks = [];
        window.raceStarts = 0;
        document.addEventListener("carrera:start", () => { window.raceStarts++; }, true);
        document.addEventListener("carrera:playing", (event) => {
          const now = performance.now();
          const child = event.target.contentWindow;
          const state = child.Phaser.GAMES[0].state.getCurrentState();
          const params = new URLSearchParams(child.location.search);
          window.raceTicks.push({
            now,
            initial: {
              level: state.level.number,
              room: state.kid.room,
              x: state.kid.charX,
              y: state.kid.charY,
              direction: state.kid.charFace,
              health: state.kid.health,
              sword: state.kid.hasSword,
              strength: Number(params.get("strength")),
              minutes: Number(params.get("time"))
            }
          });
        }, true);
      });
    }
    const host = await first.newPage();
    const guest = await second.newPage();
    const errors = [];
    for (const page of [host, guest]) {
      page.setDefaultTimeout(15000);
      page.on("pageerror", (error) => errors.push(error.message));
      hosted?.watch(page);
    }
    await configureHost?.(host);
    await configureGuest?.(guest);
    if (hosted) {
      await hosted.openHome(host);
      await host.getByRole("link", { name: "Entrar a Carrera", exact: true }).click();
      assert.equal(host.url(), base + "carrera.html");
    } else {
      // Conflicting solo presets must not alter Carrera's initial state.
      await host.goto(base + "carrera.html?level=4&health=10&strength=0");
    }
    await takeSeat(host, hostName, "Crear sala");
    const invitation = new URL(await host.getByLabel("Enlace de invitación").inputValue());
    assert.equal(invitation.origin, new URL(base).origin);
    assert.match(invitation.hash, /^#invitation=[A-Za-z0-9_-]{32}$/);
    if (!hosted) {
      invitation.search = "?level=3&health=5&strength=50";
    }
    await guest.goto(invitation.href);
    await takeSeat(guest, guestName, "Entrar a la sala");
    if (hosted) {
      for (const page of [host, guest]) {
        const roster = page.getByRole("list", { name: "Jugadores" });
        await roster.getByText(hostName, { exact: true }).waitFor();
        await roster.getByText(guestName, { exact: true }).waitFor();
        assert.equal(await roster.getByRole("listitem").count(), 2);
      }
    }
    await check(host, guest, invitation.href);
    assert.deepEqual(errors, []);
  } finally {
    await Promise.all([first.close(), second.close()]);
  }
}

const ready = (page) => page.getByRole("button", { name: "Listo", exact: true });

async function waitReady(page) {
  await page.locator("#ready:enabled").waitFor();
}

async function alignClock(page) {
  let best;
  for (let i = 0; i < 8; i++) {
    const before = performance.now();
    const remote = await page.evaluate(() => performance.now());
    const after = performance.now();
    const sample = { offset: (before + after) / 2 - remote, uncertainty: (after - before) / 2 };
    if (!best || sample.uncertainty < best.uncertainty) {
      best = sample;
    }
  }
  return best;
}

async function measure(host, guest, trial, route, delayMap) {
  if (delayMap) {
    const timeout = AbortSignal.timeout(15000);
    await Promise.race([delayMap.seen, new Promise((_, reject) => {
      timeout.addEventListener("abort", () => reject(new Error("Chromium never requested the level 1 map")), { once: true });
    })]);
    assert(await ready(guest).isDisabled());
    assert.equal(await guest.evaluate(() => window.raceTicks.length), 0);
    delayMap.release();
  }
  await Promise.all([waitReady(host), waitReady(guest)]);
  await ready(host).click();
  await host.getByText("Esperando a que tu rival pulse Listo.").waitFor();
  assert.equal(await guest.evaluate(() => window.raceTicks.length), 0);
  assert.equal(await host.evaluate(() => window.raceTicks.length), 0);
  const clocks = await Promise.all([host, guest].map(alignClock));
  const before = performance.now();
  await ready(guest).click();
  await Promise.all([host, guest].map(async (page) => {
    await page.getByText("Salida en 3…", { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => window.raceTicks.length), 0);
    await page.getByText("Nivel 1 en marcha", { exact: true }).waitFor();
  }));
  const ticks = await Promise.all([host, guest].map((page) => page.evaluate(() => window.raceTicks)));
  for (const tick of ticks) {
    assert.equal(tick.length, 1);
    assert.equal(tick[0].initial.level, 1);
    assert.equal(tick[0].initial.health, 3);
    assert.equal(tick[0].initial.strength, 100);
    assert.equal(tick[0].initial.minutes, 60);
  }
  assert.deepEqual(ticks[0][0].initial, ticks[1][0].initial);
  const [hostStart, guestStart] = ticks.map(([tick], i) => tick.now + clocks[i].offset);
  const deltaMs = Math.abs(hostStart - guestStart);
  const uncertaintyMs = clocks.reduce((sum, clock) => sum + clock.uncertainty, 0);
  const upperMs = deltaMs + uncertaintyMs;
  process.stdout.write(JSON.stringify({
    check: "first-world-tick", trial, route, deltaMs, uncertaintyMs, upperMs, initial: ticks[0][0].initial
  }) + "\n");
  assert(upperMs <= 500, `Observed delta upper bound ${upperMs.toFixed(2)} ms exceeds 500 ms`);
  assert(Math.min(hostStart, guestStart) - before >= 3000 - uncertaintyMs, "started before three seconds elapsed");

  const standing = (page) => page.waitForFunction(() => {
    const game = document.querySelector("[data-carrera-level]").contentWindow.Phaser.GAMES[0];
    return game.state.getCurrentState().kid.action === "stand";
  });
  await Promise.all([standing(host), standing(guest)]);
  const position = (page) => page.evaluate(() => {
    const game = document.querySelector("[data-carrera-level]").contentWindow.Phaser.GAMES[0];
    return game.state.getCurrentState().kid.charX;
  });
  const [hostX, guestX] = await Promise.all([position(host), position(guest)]);
  const frame = host.frameLocator("[data-carrera-level]");
  await frame.locator("canvas").click();
  await host.keyboard.down("ArrowRight");
  try {
    await host.waitForFunction((x) => {
      const game = document.querySelector("[data-carrera-level]").contentWindow.Phaser.GAMES[0];
      return game.state.getCurrentState().kid.charX >= x + 10;
    }, hostX);
  } finally {
    await host.keyboard.up("ArrowRight");
  }
  assert.equal(await position(guest), guestX);
}

const clock = (page) => page.getByRole("timer", { name: "Cronómetro" });

function clockMilliseconds(value) {
  assert.match(value, /^\d{2,}:\d{2},\d$/);
  const [minutes, seconds, tenths] = value.split(/[:,]/).map(Number);
  return (minutes * 60 + seconds) * 1000 + tenths * 100;
}

async function readClock(page) {
  return clockMilliseconds(await clock(page).textContent());
}

function watchForRaceExitRequests(page) {
  const requests = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if ((request.method() === "POST" && pathname.includes("/api/carrera/") && !pathname.endsWith("/room/ghost")) ||
        pathname.endsWith("/assets/maps/level2.json")) {
      requests.push(pathname);
    }
  });
  return requests;
}

async function checkRaceClock(host, guest) {
  await Promise.all([waitReady(host), waitReady(guest)]);
  await ready(host).click();
  await host.getByText("Esperando a que tu rival pulse Listo.").waitFor();
  await ready(guest).click();
  await Promise.all([host, guest].map(async (page) => {
    await page.getByText(/^Salida en [123]…$/).waitFor();
    assert.equal(await clock(page).count(), 0);
  }));

  let delayedStart = false;
  await guest.route("**/api/carrera/room", async (route) => {
    const response = await route.fetch();
    const delay = !delayedStart && (await response.json()).phase === "started";
    if (delay) {
      await wait(600);
    }
    await route.fulfill({ response });
    delayedStart ||= delay;
  });
  try {
    await Promise.all([host, guest].map((page) => page.getByText("Nivel 1 en marcha", { exact: true }).waitFor()));
  } finally {
    await guest.unrouteAll({ behavior: "wait" });
  }
  assert(delayedStart);
  assert(await clock(host).isVisible());
  assert(await clock(guest).isVisible());
  const [hostTime, guestTime] = await Promise.all([readClock(host), readClock(guest)]);
  assert(Math.abs(hostTime - guestTime) <= 300, "a delayed start response must not offset the clock");

  const frame = host.locator("[data-carrera-level]");
  const exitRequests = watchForRaceExitRequests(host);
  await frame.evaluate((element) => {
    const child = element.contentWindow;
    const { kid } = child.Phaser.GAMES[0].state.getCurrentState();
    child.kidBeforeRestart = kid;
    child.finishSignals = 0;
    kid.onLevelFinished.add(() => { child.finishSignals++; });
  });
  const setPaused = (paused) => frame.evaluate((element, value) => {
    element.contentWindow.Phaser.GAMES[0].paused = value;
  }, paused);
  await setPaused(true);
  try {
    const pausedTime = await readClock(host);
    await wait(450);
    assert(await readClock(host) >= pausedTime + 300, "clock must advance while PrinceJS is paused");
    assert.equal(await host.locator("#race-status").textContent(), "Nivel 1 en marcha");
    assert.equal(await frame.evaluate((element) =>
      element.contentWindow.Phaser.GAMES[0].state.getCurrentState().level.number), 1);
  } finally {
    await setPaused(false);
  }

  const restartTime = await readClock(host);
  await host.frameLocator("[data-carrera-level]").locator("canvas").click();
  await host.keyboard.press("Shift+a");
  await host.waitForFunction(() => {
    const child = document.querySelector("[data-carrera-level]").contentWindow;
    const state = child.Phaser.GAMES[0].state.getCurrentState();
    return state.kid && state.kid !== child.kidBeforeRestart && state.level.number === 1;
  });
  assert(await readClock(host) >= restartTime, "the existing level restart must not reset the clock");
  assert.equal(await host.locator("#race-status").textContent(), "Nivel 1 en marcha");
  assert.equal(await frame.evaluate((element) =>
    element.contentWindow.Phaser.GAMES[0].state.getCurrentState().pressButtonToNext), false);
  assert.equal(await frame.evaluate((element) => element.contentWindow.finishSignals), 0);
  await host.keyboard.press("Shift+l");
  assert.equal(await frame.evaluate((element) =>
    element.contentWindow.Phaser.GAMES[0].state.getCurrentState().level.number), 1);
  assert.deepEqual(exitRequests, []);

  const tab = await host.context().newPage();
  const cdp = await host.context().newCDPSession(host);
  let backgroundAdvanceMs;
  try {
    await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: false });
    await host.bringToFront();
    const tabTime = await readClock(host);
    await tab.bringToFront();
    await host.waitForFunction(() => !document.hasFocus());
    // Headless Chromium keeps background tabs visible. Suspend their lifecycle explicitly.
    await cdp.send("Page.setWebLifecycleState", { state: "frozen" });
    await wait(600);
    await cdp.send("Page.setWebLifecycleState", { state: "active" });
    await host.bringToFront();
    await host.waitForFunction(() => document.hasFocus());
    const repainted = await clock(host).evaluate((element) => new Promise((resolve) => {
      requestAnimationFrame(() => resolve(element.textContent));
    }));
    backgroundAdvanceMs = clockMilliseconds(repainted) - tabTime;
    assert(backgroundAdvanceMs >= 450, "the first repaint must include time spent away");
  } finally {
    await cdp.send("Page.setWebLifecycleState", { state: "active" });
    await cdp.detach();
    await tab.close();
  }
  process.stdout.write(JSON.stringify({
    check: "common-clock", contexts: 2, delayedStartResponseMs: 600,
    clockDifferenceMs: Math.abs(hostTime - guestTime), pause: true, restart: true, backgroundAdvanceMs
  }) + "\n");
}

async function checkRaceRetry(host, guest) {
  const status = (page) => page.locator("#race-status");

  await Promise.all([waitReady(host), waitReady(guest)]);
  await ready(host).click();
  await ready(guest).click();
  const exitRequests = [];
  const frames = await Promise.all([host, guest].map(async (page) => {
    await page.getByText("Nivel 1 en marcha", { exact: true }).waitFor();
    exitRequests.push(watchForRaceExitRequests(page));
    await status(page).evaluate((element) => {
      window.raceStatuses = [];
      new MutationObserver(() => {
        window.raceStatuses.push({
          text: element.textContent,
          at: performance.timeOrigin + performance.now(),
          clock: document.getElementById("race-clock").textContent
        });
      }).observe(element, { childList: true });
    });
    const iframe = await page.locator("[data-carrera-level]").elementHandle();
    const frame = await iframe.contentFrame();
    await frame.evaluate(() => {
      const state = Phaser.GAMES[0].state.getCurrentState();
      window.originalLevel = state.level;
      window.originalKid = state.kid;
      window.finishSignals = 0;
      state.kid.onLevelFinished.add(() => { window.finishSignals++; });
      state.kid.onDamageLife.add(() => {
        if (state.kid.health === 0) {
          const clock = window.parent.performance;
          window.lethalAt = clock.timeOrigin + clock.now();
        }
      });
    });
    return frame;
  }));
  const [hostGame, guestGame] = frames;
  await guestGame.locator("canvas").click();
  await dieAtFirstGuard(host, hostGame);
  assert.deepEqual(await hostGame.evaluate(() => ({
    room: window.originalKid.room, alive: window.originalKid.alive, health: window.originalKid.health
  })), { room: 3, alive: false, health: 0 });
  await host.getByText("Reintento en 3…", { exact: true }).waitFor({ timeout: 6000 });
  const guestBefore = await readClock(guest);
  const guestX = await guestGame.evaluate(() => window.originalKid.charX);
  await guest.keyboard.down("ArrowRight");
  let rivalMoveAt;
  try {
    const movement = await guestGame.waitForFunction((x) => {
      if (window.originalKid.charX >= x + 10) {
        const clock = window.parent.performance;
        return clock.timeOrigin + clock.now();
      }
      return false;
    }, guestX, { timeout: 2500 });
    rivalMoveAt = await movement.jsonValue();
  } finally {
    await guest.keyboard.up("ArrowRight");
  }

  await hostGame.waitForFunction(() => {
    const state = Phaser.GAMES[0].state.getCurrentState();
    return state.kid && state.kid !== window.originalKid && state.kid.alive;
  });
  await host.getByText("Nivel 1 en marcha", { exact: true }).waitFor();
  const transitions = await host.evaluate(() => window.raceStatuses);
  assert.deepEqual(transitions.map(({ text }) => text), [
    "Reintento en 3…", "Reintento en 2…", "Reintento en 1…", "Reiniciando el nivel 1…", "Nivel 1 en marcha"
  ]);
  const deathToCountdownMs = transitions[0].at - await hostGame.evaluate(() => window.lethalAt);
  assert(deathToCountdownMs >= 0 && deathToCountdownMs <= 500, `countdown began ${deathToCountdownMs} ms after lethal damage`);
  const retryMs = transitions[3].at - transitions[0].at;
  assert(retryMs >= 2950 && retryMs <= 3500, `retry took ${retryMs} ms`);
  assert(rivalMoveAt >= transitions[0].at && rivalMoveAt < transitions[3].at,
    "the rival must be able to move during the local countdown");
  const after = await Promise.all([host, guest].map(readClock));
  const clockAdvancesMs = [
    clockMilliseconds(transitions[3].clock) - clockMilliseconds(transitions[0].clock),
    after[1] - guestBefore
  ];
  assert(clockAdvancesMs[0] >= 2800 && clockAdvancesMs[1] >= 2000);
  assert(Math.abs(after[0] - after[1]) <= 300, "both clocks must still refer to the common departure");

  assert.deepEqual(await guest.evaluate(() => window.raceStatuses), []);
  assert.deepEqual(await Promise.all([host, guest].map((page) => page.evaluate(() => window.raceStarts))), [1, 1]);
  for (const [index, frame] of frames.entries()) {
    const world = await frame.evaluate(() => {
      const { kid, level, pressButtonToNext } = Phaser.GAMES[0].state.getCurrentState();
      return { sameWorld: level === window.originalLevel, level: level.number, alive: kid.alive,
        health: kid.health, finishSignals: window.finishSignals, pressButtonToNext };
    });
    assert.deepEqual(world, {
      sameWorld: index === 1, level: 1, alive: true, health: 3, finishSignals: 0, pressButtonToNext: false
    });
  }
  assert.deepEqual(exitRequests.flat(), []);
  process.stdout.write(JSON.stringify({ check: "local-retry", contexts: 2, deathToCountdownMs, retryMs,
    clockAdvancesMs, rivalMoved: true, starts: [1, 1] }) + "\n");
}

async function startRace(host, guest) {
  await Promise.all([waitReady(host), waitReady(guest)]);
  await ready(host).click();
  await ready(guest).click();
  await Promise.all([host, guest].map((page) => page.getByText("Nivel 1 en marcha", { exact: true }).waitFor()));
}

async function checkRaceSignal(host, guest) {
  await startRace(host, guest);
  const heartbeat = "**/api/carrera/room";
  const signal = (page) => page.getByText("Señal intermitente", { exact: true });
  const disconnected = (page) => page.getByText("Rival desconectado", { exact: true });
  const initialClocks = await Promise.all([host, guest].map(readClock));
  const world = guest.locator("[data-carrera-level]");
  await world.evaluate((iframe) => {
    const child = iframe.contentWindow;
    child.kidBeforeSilence = child.Phaser.GAMES[0].state.getCurrentState().kid;
  });

  const firstDrop = guest.waitForEvent("requestfailed", (request) => request.url().endsWith("/api/carrera/room"));
  await guest.route(heartbeat, (route) => route.abort(), { times: 1 });
  await firstDrop;
  await guest.waitForResponse((response) => response.ok() && response.url().endsWith("/api/carrera/room"));
  assert(!(await signal(guest).isVisible()));
  assert(!(await signal(host).isVisible()));

  let acceptedWithoutReply = false;
  let lostRequests = 0;
  await guest.route(heartbeat, async (route) => {
    if (!acceptedWithoutReply) {
      acceptedWithoutReply = (await route.fetch()).ok();
    } else {
      lostRequests++;
    }
    await route.abort();
  });
  try {
    await Promise.all([host, guest].map((page) => signal(page).waitFor({ timeout: 4500 })));
    assert(acceptedWithoutReply && lostRequests > 1);
    assert(!(await disconnected(host).isVisible()));
    assert(!(await host.getByText("El rival no terminó.", { exact: true }).isVisible()));
    await guest.bringToFront();
    await guest.frameLocator("[data-carrera-level]").locator("canvas").click();
    await guest.keyboard.down("ArrowRight");
    try {
      await guest.waitForFunction(() => {
        const iframe = document.querySelector("[data-carrera-level]");
        return iframe.contentWindow.kidBeforeSilence.charX >= window.raceTicks[0].initial.x + 10;
      });
    } finally {
      await guest.keyboard.up("ArrowRight");
    }
  } finally {
    await guest.unrouteAll({ behavior: "wait" });
  }
  for (const [index, page] of [host, guest].entries()) {
    await signal(page).waitFor({ state: "hidden" });
    assert(await readClock(page) >= initialClocks[index] + 1500);
    assert.equal(await page.evaluate(() => window.raceStarts), 1);
    assert(!(await disconnected(page).isVisible()));
  }
  assert(await world.evaluate((iframe) => {
    const child = iframe.contentWindow;
    return child.Phaser.GAMES[0].state.getCurrentState().kid === child.kidBeforeSilence;
  }));

  // Deliver the heartbeats to Sala but hold every response beyond the signal window.
  // Sala still sees an active guest, while the guest has no fresh reply to display.
  const release = Promise.withResolvers();
  const accepted = Promise.withResolvers();
  await guest.route(heartbeat, async (route) => {
    const response = await route.fetch();
    accepted.resolve(response.ok());
    await release.promise;
    await route.abort().catch(() => {});
  });
  try {
    assert(await accepted.promise);
    await signal(guest).waitFor({ timeout: 4500 });
    assert(!(await signal(host).isVisible()));
    assert(!(await disconnected(guest).isVisible()));
  } finally {
    release.resolve();
    await guest.unrouteAll({ behavior: "wait" });
  }
  await signal(guest).waitFor({ state: "hidden" });
  assert(await clock(guest).isVisible());
  process.stdout.write(JSON.stringify({ check: "race-signal", route: new URL(host.url()).pathname, contexts: 2,
    isolatedFailure: true, lostAcceptedReply: true, lostRequests, totalResponseSilence: true, sameLevelAndClock: true }) + "\n");
}

async function checkSilentDeparture(host, guest, invitation, closeTab) {
  await startRace(host, guest);
  const before = await readClock(host);
  // Chromium can keep a navigation's keepalive fetch outside Playwright routing.
  await guest.evaluate(() => {
    const fetch = window.fetch.bind(window);
    window.fetch = (resource, options) => {
      if (options?.keepalive && new URL(resource, location.href).pathname.endsWith("/room/unavailable")) {
        return Promise.reject(new TypeError("Lost departure request"));
      }
      return fetch(resource, options);
    };
  });
  const context = guest.context();
  if (closeTab) {
    await Promise.all([guest.waitForEvent("close"), guest.close({ runBeforeUnload: true })]);
  } else {
    await guest.getByRole("link", { name: "Crear una sala nueva", exact: true }).click();
    await guest.getByRole("button", { name: "Crear sala", exact: true }).waitFor();
  }
  await host.getByText("Señal intermitente", { exact: true }).waitFor();
  const disconnected = host.getByText("Rival desconectado", { exact: true });
  assert(!(await disconnected.isVisible()));

  const restored = closeTab ? await context.newPage() : guest;
  if (closeTab) {
    await restored.goto(invitation);
  } else {
    await restored.goBack();
  }
  await restored.getByRole("alert").filter({ hasText: "Esta sala ya arrancó." }).waitFor();
  assert.equal(await restored.evaluate(() => window.raceStarts), 0);
  const newTab = await context.newPage();
  await newTab.goto(invitation);
  await newTab.getByLabel("Tu nombre").fill(guestName);
  await newTab.getByRole("button", { name: "Entrar a la sala", exact: true }).click();
  await newTab.getByRole("alert").filter({ hasText: "Esta sala ya arrancó." }).waitFor();
  await newTab.close();

  await disconnected.waitFor({ timeout: 16000 });
  assert(await host.getByText("El rival no terminó.", { exact: true }).isVisible());
  assert(!(await host.getByText("Señal intermitente", { exact: true }).isVisible()));
  assert(!(await host.getByText("Se agotó el tiempo de Carrera.", { exact: true }).isVisible()));
  assert(await readClock(host) >= before + 14000);
  assert.equal(await host.evaluate(() => window.raceStarts), 1);
  process.stdout.write(JSON.stringify({ check: "silent-departure", route: new URL(host.url()).pathname, contexts: 2,
    action: closeTab ? "close" : "navigation", provisionalThenTerminal: true, recoveredPageRejected: true, newTabRejected: true }) + "\n");
}

async function checkRaceFinish(host, guest) {
  await startRace(host, guest);
  const iframe = await host.locator("[data-carrera-level]").elementHandle();
  const frame = await iframe.contentFrame();
  const requests = watchForRaceExitRequests(host);
  const reports = [];
  let restoreSignal = false;
  await host.route("**/api/carrera/room/finish", async (route) => {
    reports.push(route.request().postDataJSON());
    if (restoreSignal) {
      await route.continue();
    } else {
      await route.abort();
    }
  });
  const guestTime = await readClock(guest);
  assert.deepEqual(await climbLevelOneExit(host, frame), [{ number: 1, action: "climbstairs" }]);
  await host.getByText("Esperando al rival", { exact: true }).waitFor({ timeout: 2500 });
  const mark = await host.getByText(/^Marca \d{2,}:\d{2},\d$/).textContent();
  await guest.getByText("Señal intermitente", { exact: true }).waitFor();
  const rivalMark = guest.getByText(/^Marca del rival \d{2,}:\d{2},\d$/);
  assert(!(await rivalMark.isVisible()));
  const receipt = host.waitForResponse((response) =>
    response.url().endsWith("/api/carrera/room/finish") && response.ok());
  restoreSignal = true;
  const { members } = await (await receipt).json();
  assert(reports.length >= 2);
  assert(reports.every(({ markMs }) => markMs === reports[0].markMs));
  assert.equal(members[0].markMs, reports[0].markMs);
  await rivalMark.waitFor();
  assert.equal(await rivalMark.textContent(), mark.replace("Marca", "Marca del rival"));
  const shownMs = clockMilliseconds(mark.slice("Marca ".length));
  assert(reports[0].markMs >= shownMs - 50 && reports[0].markMs < shownMs + 50);
  await host.keyboard.press("Shift+l");
  await host.keyboard.press("Shift+a");
  await frame.waitForFunction(() => window.campaignTransitions.length > 0, null, { timeout: 18000 });
  assert.deepEqual(await frame.evaluate(() => window.campaignTransitions), [1]);
  await guest.waitForFunction((before) => document.getElementById("race-clock").textContent !== before,
    await clock(guest).textContent());
  assert(await readClock(guest) > guestTime);
  assert.equal(await host.getByText(mark, { exact: true }).count(), 1);
  assert.equal(await guest.getByText("Nivel 1 en marcha", { exact: true }).count(), 1);
  assert.equal(await frame.evaluate(() => Phaser.GAMES[0].state.getCurrentState().level.number), 1);
  assert.equal(await frame.evaluate(() => PrinceJS.currentLevel), 1);
  assert.equal(requests.length, reports.length);
  assert(requests.every((pathname) => pathname.endsWith("/finish")));
  process.stdout.write(JSON.stringify({ check: "level-one-finish", route: new URL(host.url()).pathname, mark,
    reportedMs: reports[0].markMs, retry: true, rivalRunning: true, campaignTransitionBlocked: true }) + "\n");

  const guestFrame = await (await guest.locator("[data-carrera-level]").elementHandle()).contentFrame();
  const panels = [host, guest].map((page) => page.getByRole("region", { name: "Resultado de Carrera" }));
  assert.deepEqual(await Promise.all(panels.map((panel) => panel.count())), [0, 0]);
  const guestReceipt = guest.waitForResponse((response) =>
    response.url().endsWith("/api/carrera/room/finish") && response.ok());
  assert.deepEqual(await climbLevelOneExit(guest, guestFrame), [{ number: 1, action: "climbstairs" }]);
  const { result } = await (await guestReceipt).json();
  assert.equal(result.members[0].markTenths * 100, shownMs);
  for (const panel of panels) {
    await panel.getByText(`Ganó ${hostName} (Anfitrión).`, { exact: true }).waitFor();
    const rows = await panel.getByRole("listitem").all();
    assert.equal(rows.length, 2);
    for (const [index, row] of rows.entries()) {
      const { name, markTenths } = result.members[index];
      assert(await row.getByText(name, { exact: true }).isVisible());
      const displayed = await row.getByText(/^\d{2,}:\d{2},\d$/).textContent();
      assert.equal(clockMilliseconds(displayed), markTenths * 100);
    }
  }
  assert.equal(await panels[0].innerText(), await panels[1].innerText());
  for (const page of [host, guest]) {
    assert.equal(await page.getByText("Esperando al rival", { exact: true }).isVisible(), false);
    assert.equal(await page.getByRole("timer", { name: "Cronómetro" }).count(), 0);
  }
  process.stdout.write(JSON.stringify({ check: "shared-result", contexts: 2, sameResult: true,
    winner: "host", marks: 2 }) + "\n");
}

async function finishThenLeave(host, guest) {
  await startRace(host, guest);
  const iframe = await guest.locator("[data-carrera-level]").elementHandle();
  const frame = await iframe.contentFrame();
  const releaseReport = Promise.withResolvers();
  const finishRoute = "**/api/carrera/room/finish";
  await guest.route(finishRoute, async (route) => {
    await releaseReport.promise;
    await route.abort().catch(() => {});
  });
  try {
    const [request] = await Promise.all([
      guest.waitForRequest(finishRoute), climbLevelOneExit(guest, frame)
    ]);
    await guest.getByText("Esperando al rival", { exact: true }).waitFor();
    const { markMs } = request.postDataJSON();
    const [response] = await Promise.all([
      host.waitForResponse(async (response) => {
        if (!response.ok() || !response.url().endsWith("/api/carrera/room")) {
          return false;
        }
        const { members } = await response.json();
        return members[1].connected === false;
      }),
      guest.getByRole("link", { name: "Crear una sala nueva", exact: true }).click()
    ]);
    const { members } = await response.json();
    assert.equal(members[1].markMs, markMs);
    await host.getByText(/^Marca del rival \d{2,}:\d{2},\d$/).waitFor();
    assert(!(await host.getByText("Rival desconectado", { exact: true }).isVisible()));
    assert(await clock(host).isVisible());
    process.stdout.write(JSON.stringify({ check: "finish-then-leave", pendingMarkPreserved: true }) + "\n");
  } finally {
    releaseReport.resolve();
    await guest.unroute(finishRoute);
  }
}

async function checkExpiredRace(host, guest, ageRaceStart) {
  const response = await host.waitForResponse((reply) => reply.ok() && reply.url().endsWith("/api/carrera/room"));
  const { startedAtMs } = await response.json();
  const pages = [host, guest];
  const requests = pages.map(watchForRaceExitRequests);
  const heartbeat = "**/api/carrera/room";
  await guest.route(heartbeat, (route) => route.abort());
  try {
    await host.getByText("Señal intermitente", { exact: true }).waitFor();
    await host.getByText("El rival no terminó.", { exact: true }).waitFor({ timeout: 16000 });
  } finally {
    await guest.unroute(heartbeat);
  }
  await guest.getByText("No terminaste. Esperando al rival.", { exact: true }).waitFor();
  assert(await clock(host).isVisible());
  assert.equal(await clock(guest).isVisible(), false);
  assert.equal((await ageRaceStart(startedAtMs, 600000)).meta.changes, 1);
  const panels = await Promise.all(pages.map(async (page) => {
    const panel = page.getByRole("region", { name: "Resultado de Carrera" });
    await panel.getByText("Sin ganador.", { exact: true }).waitFor();
    assert(await page.getByText("Se agotó el tiempo de Carrera.", { exact: true }).isVisible());
    assert(!(await page.getByText("Rival desconectado", { exact: true }).isVisible()));
    assert(!(await page.getByText("Señal intermitente", { exact: true }).isVisible()));
    assert.equal(await panel.getByText("No terminó", { exact: true }).count(), 2);
    assert.equal(await page.getByRole("timer", { name: "Cronómetro" }).count(), 0);
    assert.equal(await page.locator("[data-carrera-level]").evaluate((frame) => frame.inert), true);
    return panel.innerText();
  }));
  assert.equal(panels[0], panels[1]);
  assert.deepEqual(requests.flat(), []);
  process.stdout.write(JSON.stringify({ check: "shared-expiry", contexts: 2, sameResult: true,
    noWinner: true, stop: true, droppedSeatReadsResultWithoutResuming: true }) + "\n");
}

async function checkRaceLimitWithoutReplies(host, guest, ageRaceStart) {
  await startRace(host, guest);
  const response = await host.waitForResponse((reply) => reply.ok() && reply.url().endsWith("/api/carrera/room"));
  const { startedAtMs } = await response.json();
  const contacts = /\/api\/carrera\/room(?:\/result)?$/;
  const terminalReply = Promise.withResolvers();
  // Delay delivery of a real, buffered 410 to the lobby beyond its local timer.
  await host.evaluate(() => {
    const fetch = window.fetch.bind(window);
    window.fetch = async (resource, options) => {
      const response = await fetch(resource, options);
      if (response.status !== 410 || !new URL(resource, location.href).pathname.endsWith("/room")) {
        return response;
      }
      const buffered = new Response(await response.text(), { status: response.status });
      await new Promise((deliver) => { window.deliverTerminalReply = deliver; });
      return buffered;
    };
  });
  let holdTerminalReply = false;
  await host.route(contacts, async (route) => {
    if (!holdTerminalReply || route.request().url().endsWith("/result")) {
      await route.abort();
      return;
    }
    holdTerminalReply = false;
    const url = new URL(route.request().url());
    const departure = await route.fetch({ url: url.href + "/unavailable", method: "POST",
      headers: { ...await route.request().allHeaders(), origin: url.origin } });
    const expiredHeartbeat = await route.fetch();
    terminalReply.resolve([departure.status(), expiredHeartbeat.status()]);
    await route.fulfill({ response: expiredHeartbeat });
  });
  try {
    await host.getByText("Señal intermitente", { exact: true }).waitFor();
    holdTerminalReply = true;
    assert.deepEqual(await terminalReply.promise, [200, 410]);
    await host.waitForFunction(() => typeof window.deliverTerminalReply === "function");
    await host.clock.fastForward(600000);
    await host.getByText("Se alcanzó el límite de 10 minutos.", { exact: true }).waitFor({ timeout: 2500 });
    assert(!(await clock(host).isVisible()));
    assert(!(await host.getByText("Rival desconectado", { exact: true }).isVisible()));
    assert.equal(await host.getByRole("region", { name: "Resultado de Carrera" }).count(), 0);
    const resultQuery = host.waitForRequest((request) => request.url().endsWith("/api/carrera/room/result"), { timeout: 5000 });
    await host.evaluate(() => window.deliverTerminalReply());
    await resultQuery;
    assert.equal((await ageRaceStart(startedAtMs, 600000)).meta.changes, 1);
  } finally {
    await host.unrouteAll({ behavior: "wait" });
  }
  for (const page of [host, guest]) {
    await page.getByText("Se agotó el tiempo de Carrera.", { exact: true }).waitFor();
    await page.getByRole("region", { name: "Resultado de Carrera" }).getByText("Sin ganador.").waitFor();
  }
  process.stdout.write(JSON.stringify({ check: "race-limit-during-silence", contexts: 2,
    terminalReplyAfterLimit: true, resultAfterRecovery: true }) + "\n");
}

async function checkSoloFinish(browser, base) {
  const page = await browser.newPage();
  try {
    await spawnAtLevelOneExit(page);
    await page.goto(base + "jugar.html");
    await page.waitForFunction(() => Phaser.GAMES[0]?.state.getCurrentState()?.text?.text === "Press to Start");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(200);
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => Phaser.GAMES[0]?.state.getCurrentState()?.level?.number === 1);
    assert.deepEqual(await climbLevelOneExit(page, page.mainFrame()), [{ number: 1, action: "climbstairs" }]);
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => PrinceJS.currentLevel === 2);
    process.stdout.write(JSON.stringify({ check: "solo-level-one-exit", advancedTo: 2 }) + "\n");
  } finally {
    await page.close();
  }
}

async function cancelBeforeStart(host, guest, depart, restored) {
  await Promise.all([waitReady(host), waitReady(guest)]);
  await ready(host).click();
  await host.getByText("Esperando a que tu rival pulse Listo.").waitFor();
  await ready(guest).click();
  await host.getByText("Salida en 3…", { exact: true }).waitFor();
  const staying = depart.role === "host" ? guest : host;
  const leaving = depart.role === "host" ? host : guest;
  await depart.action(leaving);
  await staying.getByText("Preparación cancelada.", { exact: false }).waitFor();
  await waitReady(staying);
  assert.equal(await staying.getByRole("list", { name: "Jugadores" }).getByText("Listo", { exact: true }).count(), 0);
  await new Promise((resolve) => setTimeout(resolve, 3100));
  assert.equal(await staying.evaluate(() => window.raceTicks.length), 0);
  assert(await ready(staying).isEnabled());
  await restored?.(leaving);
  if (restored) {
    await waitReady(leaving);
    await staying.getByRole("list", { name: "Jugadores" }).getByText("Nivel cargado", { exact: true }).nth(1).waitFor();
    assert.equal(await leaving.getByRole("list", { name: "Jugadores" }).getByText("Listo", { exact: true }).count(), 0);
    assert.equal(await leaving.evaluate(() => window.raceTicks.length), 0);
    await ready(staying).click();
    await staying.getByText("Esperando a que tu rival pulse Listo.").waitFor();
    await ready(leaving).click();
    await Promise.all([staying, leaving].map((page) => page.getByText("Nivel 1 en marcha", { exact: true }).waitFor()));
    assert.equal(await leaving.evaluate(() => window.raceTicks.length), 1);
    assert.equal(await staying.evaluate(() => window.raceTicks.length), 1);
  }
}

async function departureAfterStart(host, guest) {
  await Promise.all([waitReady(host), waitReady(guest)]);
  await ready(host).click();
  await ready(guest).click();
  await Promise.all([host, guest].map((page) => page.getByText("Nivel 1 en marcha", { exact: true }).waitFor()));
  await guest.reload();
  await guest.getByRole("alert").filter({ hasText: "Esta sala ya arrancó." }).waitFor();
  assert.equal(await guest.evaluate(() => window.raceTicks.length), 0);
  await host.getByText("Rival desconectado", { exact: true }).waitFor();
  if (!useHosted) {
    await host.getByText("El rival no terminó.", { exact: true }).waitFor();
    assert.equal(await host.getByRole("region", { name: "Resultado de Carrera" }).count(), 0);
  }
  const frame = host.frameLocator("[data-carrera-level]");
  await frame.locator("canvas").click();
  await host.keyboard.down("ArrowRight");
  try {
    await host.waitForFunction(() => {
      const game = document.querySelector("[data-carrera-level]").contentWindow.Phaser.GAMES[0];
      return game.state.getCurrentState().kid.charX >= window.raceTicks[0].initial.x + 10;
    });
  } finally {
    await host.keyboard.up("ArrowRight");
  }
  assert.equal(await host.evaluate(() => window.raceTicks.length), 1);
  await guest.getByRole("link", { name: "Crear una sala nueva", exact: true }).click();
  await guest.getByRole("button", { name: "Crear sala", exact: true }).waitFor();
}

function hostedURL() {
  assert(!useSitesWorker && process.env.CARRERA_HOSTED_URL);
  const url = new URL(process.env.CARRERA_HOSTED_URL);
  const local = url.hostname === "127.0.0.1" || url.hostname === "[::1]" || url.hostname === "localhost";
  assert(url.protocol === "https:" || (local && url.protocol === "http:"));
  assert(url.pathname === "/" && !url.search && !url.hash && !url.username && !url.password);
  return { base: url.href, mode: local ? "loopback" : "hosted" };
}

function hostedDiagnostics(base) {
  const failures = new Set();
  return {
    stage: "chromium",
    failures,
    watch(page) {
      // Avoid raw Playwright errors: invitation URLs and join paths contain credentials.
      page.on("requestfailed", (request) => {
        const code = /^net::ERR_[A-Z_]+$/.test(request.failure()?.errorText) && request.failure().errorText;
        if (code && code !== "net::ERR_ABORTED") failures.add(code);
      });
      page.on("response", (response) => {
        if (response.status() < 400 || failures.size >= 12) return;
        const pathname = new URL(response.url()).pathname;
        if (pathname.startsWith("/api/carrera/")) failures.add(`HTTP ${response.status()} API Carrera`);
        if (["/", "/carrera.html", "/jugar.html", "/assets/maps/level1.json"].includes(pathname)) {
          failures.add(`HTTP ${response.status()} ${pathname}`);
        }
      });
    },
    async openHome(page) {
      const response = await page.goto(base);
      assert(response?.ok());
      assert.equal(page.url(), base);
    }
  };
}

async function rejectThird(browser, invitation, diagnostics) {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    diagnostics.watch(page);
    page.setDefaultTimeout(15000);
    await page.goto(invitation);
    await page.getByLabel("Tu nombre").fill("Tercero de prueba");
    await page.getByRole("button", { name: "Entrar a la sala", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "Esta sala ya tiene dos jugadores." }).waitFor();
    assert.equal(await page.getByRole("list", { name: "Jugadores" }).count(), 0);
    for (const name of [hostName, guestName]) {
      assert.equal(await page.getByText(name, { exact: true }).count(), 0);
    }
  } finally {
    await context.close();
  }
}

async function playSolo(browser, diagnostics) {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    diagnostics.watch(page);
    let pageErrors = 0;
    let failedAssets = 0;
    page.on("pageerror", () => { pageErrors++; });
    const isGameAsset = (url) => /^\/(lib|assets|src)\//.test(new URL(url).pathname);
    page.on("response", (response) => {
      if (response.status() >= 400 && isGameAsset(response.url())) failedAssets++;
    });
    page.on("requestfailed", (request) => {
      if (request.failure()?.errorText !== "net::ERR_ABORTED" && isGameAsset(request.url())) failedAssets++;
    });
    await diagnostics.openHome(page);
    diagnostics.stage = "solo-press-to-start";
    await page.getByRole("link", { name: "Jugar", exact: true }).click();
    await page.waitForSelector("#gameContainer canvas");
    await page.waitForFunction(() => {
      return window.Phaser?.GAMES?.[0]?.state.getCurrentState()?.text?.text === "Press to Start";
    }, null, { timeout: 30000 });
    diagnostics.stage = "solo-level-1";
    await page.keyboard.press("Enter");
    await page.waitForTimeout(200);
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => {
      const state = window.Phaser?.GAMES?.[0]?.state.getCurrentState();
      return state?.level?.number === 1 && state.kid?.action === "stand";
    }, null, { timeout: 30000 });
    assert.equal(new URL(page.url()).pathname, "/jugar.html");
    if (failedAssets || pageErrors) {
      diagnostics.failures.add(`Failed game assets: ${failedAssets}; page errors: ${pageErrors}`);
      assert.fail("Solo had resource or script errors");
    }
  } finally {
    await context.close();
  }
}

async function runHosted(browser, base, mode, hosted) {
  hosted.stage = "homepage";
  await playSolo(browser, hosted);
  console.log(JSON.stringify({ check: "solo", mode, pressToStart: true, level: 1 }));
  // Exactly six serial room creations. There is no retry or overload scenario.
  for (let trial = 1; trial <= 3; trial++) {
    hosted.stage = "pair-" + trial;
    await pair(browser, base, async (host, guest, invitation) => {
      if (trial === 1) {
        hosted.stage = "third-seat";
        await rejectThird(browser, invitation, hosted);
        console.log(JSON.stringify({ check: "third-seat", mode, rejected: true, rosterHidden: true }));
      }
      hosted.stage = "first-world-tick-" + trial;
      await measure(host, guest, trial, mode);
    }, { hosted });
  }
  for (const role of ["host", "guest"]) {
    hosted.stage = "reload-" + role;
    await pair(browser, base, (host, guest) => cancelBeforeStart(host, guest,
      { role, action: (page) => page.reload() }, async () => {}), { hosted });
    console.log(JSON.stringify({ check: "pre-start-reload", mode, role, canceled: true, seatRecovered: true }));
  }
  hosted.stage = "departure-after-start";
  await pair(browser, base, departureAfterStart, { hosted });
  console.log(JSON.stringify({ check: "departure-after-start", mode, rivalDisconnected: true, survivorCanPlay: true }));
  console.log(JSON.stringify({ mode, result: "passed", roomsCreated: 6 }));
}

async function run() {
  const trials = useHosted ? 3 : Number(process.env.CARRERA_TRIALS || 3);
  assert(Number.isInteger(trials) && trials > 0, "CARRERA_TRIALS must be a positive integer");
  const target = useHosted ? hostedURL() : null;
  const diagnostics = target && hostedDiagnostics(target.base);
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium", headless: true, args: ["--no-sandbox"]
  });
  try {
    process.stdout.write(JSON.stringify({ chromium: browser.version(), node: process.version }) + "\n");
    if (target) {
      console.log(JSON.stringify(target));
      await runHosted(browser, target.base, target.mode, diagnostics);
      return;
    }
    for (const basePath of useSitesWorker ? [""] : ["", "/pop-with-friends"]) {
      const runtime = useSitesWorker ? await require("./support/sites-runtime.cjs").openRuntime() : null;
      const server = runtime ? null : createPrototypeServer({ basePath });
      if (server) {
        await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
      }
      const base = runtime ? runtime.base : `http://127.0.0.1:${server.address().port}${basePath}/`;
      try {
        await pair(browser, base, async (host, guest) => {
          await startRace(host, guest);
          await checkGhost(host, guest);
        });
        await pair(browser, base, async (host, guest) => {
          await startRace(host, guest);
          await checkRoomsAndStaleGhost(host, guest, guestName, hostName);
        }, { configureHost: (page) => spawnInRoom20(page, 18), configureGuest: (page) => spawnInRoom20(page, 17) });
        if (ghostOnly) {
          continue;
        }
        if (runtime) {
          await pair(browser, base, (host, guest) => checkRaceLimitWithoutReplies(host, guest, runtime.ageRaceStart),
            { configureHost: (page) => page.clock.install() });
        }
        await pair(browser, base, checkRaceSignal);
        await pair(browser, base, (host, guest, invitation) => checkSilentDeparture(host, guest, invitation, Boolean(basePath)));
        await pair(browser, base, checkRaceFinish, { configureHost: spawnAtLevelOneExit, configureGuest: spawnAtLevelOneExit });
        await pair(browser, base, finishThenLeave, { configureGuest: spawnAtLevelOneExit });
        await checkSoloFinish(browser, base);
        await pair(browser, base, async (host, guest) => {
          await checkRaceClock(host, guest);
          if (runtime) {
            await checkExpiredRace(host, guest, runtime.ageRaceStart);
          }
        });
        await pair(browser, base, checkRaceRetry);
        for (let trial = 1; trial <= trials; trial++) {
          let release;
          let seen;
          const delayMap = { seen: new Promise((resolve) => { seen = resolve; }), release: () => release() };
          const mapGate = new Promise((resolve) => { release = resolve; });
          await pair(browser, base, (host, guest) => measure(host, guest, trial, basePath || "/", delayMap),
            { configureGuest: (page) => page.route("**/assets/maps/level1.json", async (route) => {
              seen();
              await mapGate;
              await route.continue();
            }) });
        }
        await pair(browser, base, async (host, guest) => {
          await guest.getByText("No se pudo cargar el nivel 1.", { exact: false }).waitFor();
          assert(await ready(guest).isDisabled());
          await waitReady(host);
          await ready(host).click();
          await host.getByText("Esperando a que tu rival pulse Listo.").waitFor();
          assert.equal(await guest.evaluate(() => window.raceTicks.length), 0);
        }, { configureGuest: (page) => page.route("**/assets/maps/level1.json", (route) => route.abort()) });
        for (const role of ["host", "guest"]) {
          await pair(browser, base, (host, guest) => cancelBeforeStart(host, guest,
            { role, action: (page) => page.reload() }, async () => {}));
        }
        const poll = "**/api/carrera/room";
        for (const role of ["host", "guest"]) {
          await pair(browser, base, (host, guest) => cancelBeforeStart(host, guest,
            { role, action: (page) => page.route(poll, (route) => route.abort()) },
            (page) => page.unroute(poll)));
        }
        await pair(browser, base, departureAfterStart);
        process.stdout.write(JSON.stringify({
          route: basePath || "/", failedMapBlocked: true, bothRolesReload: true,
          bothRolesHeartbeatExpiryAndRecovery: true, rivalDisconnectedAndSoloContinues: true
        }) + "\n");
      } finally {
        if (runtime) {
          await runtime.close();
        } else {
          await new Promise((resolve) => server.close(resolve));
        }
      }
    }
  } catch (error) {
    if (!diagnostics) throw error;
    console.error(JSON.stringify({
      mode: target.mode, stage: diagnostics.stage, result: "failed",
      failures: [...diagnostics.failures], timedOut: error.name === "TimeoutError"
    }));
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

run().catch((error) => {
  process.stderr.write(useHosted
    ? 'No se pudo iniciar Chromium o la configuración es inválida. Usa CARRERA_HOSTED_URL con un origen HTTPS.\n'
    : `${error.stack}\n`);
  process.exitCode = 1;
});
