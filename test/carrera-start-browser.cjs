"use strict";

const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { performance } = require("node:perf_hooks");
const { setTimeout: wait } = require("node:timers/promises");
const { createPrototypeServer } = require("../prototype/server.cjs");
const { dieAtFirstGuard, spawnAtLevelOneExit, climbLevelOneExit } = require("./support/prince-level-one.cjs");
const {
  captureGhostSweep, checkGhost, checkGhostInterpolation, checkGhostJumps, checkGhostWallSweep,
  checkRoomsAndStaleGhost, readScene, recordPrinceAndGhost, settle, spawnInRoom, waitForGhost
} = require("./support/carrera-ghost.cjs");
const useSitesWorker = process.argv.includes("--sites-worker");
const sitesRuntime = useSitesWorker ? require("./support/sites-runtime.cjs") : null;
const useHosted = process.argv.includes("--hosted");
const ghostOnly = process.argv.includes("--ghost");
const sweepOnly = useSitesWorker && process.argv.includes("--ghost-sweep");
const preloadOnly = process.argv.includes("--preload");
const interpolationOnly = process.argv.includes("--ghost-interpolation");
const trialAdmissionOnly = process.argv.includes("--trial-admission");
const hostName = "Anfitrión de prueba";
const guestName = "Invitado de prueba";

async function takeSeat(page, name, button) {
  await page.getByLabel("Tu nombre").fill(name);
  await page.getByRole("button", { name: button, exact: true }).click();
  await page.getByRole("heading", { name: "Tu sala" }).waitFor();
}

async function pair(browser, base, check, { configureHost, configureGuest, hosted } = {}) {
  const contextOptions = { ignoreHTTPSErrors: useSitesWorker }; // These fixtures fetch from local Miniflare.
  const first = await browser.newContext(contextOptions);
  const second = await browser.newContext(contextOptions);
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
    if (useSitesWorker) {
      assert.equal(invitation.protocol, "https:");
      for (const page of [host, guest]) {
        assert.deepEqual(await page.context().cookies(), []);
        assert(await page.locator("#trial-transport").isHidden());
        assert.equal(await page.getByRole("checkbox", { name: /WebRTC/ }).count(), 0);
      }
    }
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

async function checkTrialAdmission(browser, runtime) {
  const { base, db } = runtime;
  const invitations = await sitesRuntime.provisionTrial(db);
  const contexts = await Promise.all([0, 1].map(() => browser.newContext({ ignoreHTTPSErrors: true })));
  const [host, guest] = await Promise.all(contexts.map((context) => context.newPage()));
  const map = "**/assets/maps/level1.json";
  const requests = [];
  try {
    const insecure = await sitesRuntime.openRuntime();
    const httpPage = await contexts[0].newPage();
    try {
      let requestedAdmission = false;
      httpPage.on("request", (request) => {
        if (new URL(request.url()).pathname.startsWith("/api/carrera/")) {
          requestedAdmission = true;
        }
      });
      await httpPage.goto(insecure.base + "carrera.html#trial=host." + invitations.host);
      await httpPage.getByLabel("Tu nombre").fill(hostName);
      await httpPage.locator("#submit").click();
      await httpPage.getByText("Abre la sala de prueba por HTTPS.", { exact: true }).waitFor();
      assert.equal(requestedAdmission, false);
    } finally {
      await httpPage.close();
      await insecure.close();
    }
    for (const [page, role, name] of [[host, "host", hostName], [guest, "guest", guestName]]) {
      page.on("request", (request) => {
        const url = request.url();
        requests.push({
          route: new URL(url).pathname,
          containedInvitation: Object.values(invitations).some((token) => url.includes(token))
        });
      });
      // Commit admission on the real Worker and simulate losing just the reply.
      await page.route("**/api/carrera/trial/" + role, async (route) => {
        const response = await route.fetch();
        try {
          assert.equal(response.status(), 201);
        } finally {
          await response.dispose();
          await route.abort();
        }
      }, { times: 1 });
      await page.route(map, (route) => route.abort());
      await page.goto(base + "carrera.html#trial=" + role + "." + invitations[role]);
      await page.getByRole("heading", { name: "Sala de prueba" }).waitFor({ timeout: 5000 });
      assert(page.url() === base + "carrera.html");
      await page.getByLabel("Tu nombre").fill(name);
      await page.locator("#submit").click();
      await page.getByRole("list", { name: "Jugadores" }).getByText(name, { exact: true }).waitFor({ timeout: 5000 });
      await page.getByRole("button", { name: "Reintentar carga" }).waitFor();
      assert(await ready(page).isDisabled());
      assert(await page.locator("#invitation-panel").isHidden());
      assert(await page.locator("#ghost-transport-mode").isVisible());
      assert.equal(await page.locator("#ghost-transport-mode").textContent(), "HTTPS de respaldo");
      assert.equal(await page.getByRole("checkbox", { name: /WebRTC/ }).count(), 0);
      await page.unroute(map);
      await page.getByRole("button", { name: "Reintentar carga" }).click();
      await waitReady(page);
    }
    for (const page of [host, guest]) {
      await page.reload();
      await waitReady(page);
      const roster = page.getByRole("list", { name: "Jugadores" });
      assert.equal(await roster.getByRole("listitem").count(), 2);
      assert(await roster.getByText(hostName, { exact: true }).isVisible());
      assert(await roster.getByText(guestName, { exact: true }).isVisible());
    }
    await Promise.all([ready(host).click(), ready(guest).click()]);
    await Promise.all([host, guest].map((page) => page.getByText("Nivel 1 en marcha", { exact: true }).waitFor()));
    assert(requests.every(({ containedInvitation }) => !containedInvitation));
    assert(!requests.some(({ route }) => route.startsWith("/api/carrera/room/direct/")));
    for (const role of ["host", "guest"]) {
      assert.equal(requests.filter(({ route }) => route === "/api/carrera/trial/" + role).length, 1);
    }
    assert.equal(requests.filter(({ route }) => route === "/api/carrera/trial/resume").length, 4);
    console.log(JSON.stringify({ check: "trial-admission", contexts: 2, transport: "HTTPS", blockedCleartext: true,
      bothRolesRecoveredLostReply: true, bothRolesRetriedLoad: true, bothRolesReloaded: true, bothRolesPlaying: true }));
  } catch (error) {
    // Playwright navigation errors can include the full URL passed to goto.
    for (const invitation of Object.values(invitations)) {
      error.message = error.message.replaceAll(invitation, "[invitación omitida]");
      error.stack = error.stack?.replaceAll(invitation, "[invitación omitida]");
    }
    throw error;
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
}

async function checkSlowHostPreload(browser, base) {
  const context = await browser.newContext({ ignoreHTTPSErrors: useSitesWorker });
  const host = await context.newPage();
  host.setDefaultTimeout(10000);
  let releaseMap;
  const deferredMap = new Promise((resolve) => { releaseMap = resolve; });
  try {
    await host.clock.install();
    await host.route("**/assets/maps/level1.json", async (route) => {
      await deferredMap;
      await route.continue();
    });
    await host.goto(base + "carrera.html");
    await Promise.all([
      host.waitForRequest("**/assets/maps/level1.json"),
      takeSeat(host, hostName, "Crear sala")
    ]);
    const invitation = await host.getByLabel("Enlace de invitación").inputValue();
    await host.clock.fastForward(21000);
    assert(await ready(host).isDisabled());
    await host.getByText("El nivel 1 está tardando más de lo habitual.", { exact: true }).waitFor({ timeout: 3000 });
    releaseMap();
    await waitReady(host);
    assert(await host.getByLabel("Enlace de invitación").inputValue() === invitation);
    assert.equal(await host.getByRole("list", { name: "Jugadores" }).getByRole("listitem").count(), 1);
  } finally {
    releaseMap();
    await context.close();
  }
}

async function checkHostPreloadFailure(browser, base, asset, response, message) {
  const host = await browser.newPage({ ignoreHTTPSErrors: useSitesWorker });
  host.setDefaultTimeout(10000);
  try {
    await host.route(asset, (route) => route.fulfill(response));
    await host.goto(base + "carrera.html");
    await takeSeat(host, hostName, "Crear sala");
    const invitation = await host.getByLabel("Enlace de invitación").inputValue();
    await host.getByText(message, { exact: true }).waitFor({ timeout: 5000 });
    assert(await ready(host).isDisabled());
    await host.unroute(asset);
    await host.getByRole("button", { name: "Reintentar carga" }).click();
    await waitReady(host);
    assert(await host.getByLabel("Enlace de invitación").inputValue() === invitation);
  } finally {
    await host.context().close();
  }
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

async function checkRaceRetry(runner, observer, runnerName, replayOldLife = false) {
  const status = (page) => page.locator("#race-status");

  await Promise.all([settle(runner), settle(observer)]);
  const startingScene = await readScene(runner);
  await waitForGhost(observer, startingScene.kid);
  const retryMessage = observer.getByText(`${runnerName} reintentando`, { exact: true });
  const ghostRoute = "**/api/carrera/room/ghost";
  let previousLife;
  let death;
  let replays = 0;
  const newLife = Promise.withResolvers();
  if (replayOldLife) {
    await runner.route(ghostRoute, async (route) => {
      const body = route.request().postDataJSON();
      const { sample } = body;
      if (death && previousLife) {
        if (sample?.pose && sample.life > death.life) {
          newLife.resolve();
        }
        // Replay real samples over the normal HTTP connection, including during respawn.
        await route.continue({ postData: { ...body, sample: ++replays % 2 ? previousLife : death } });
        return;
      }
      if (sample?.pose?.room === startingScene.room) {
        previousLife = sample;
      } else if (sample?.pose === null) {
        death = sample;
      }
      await route.continue();
    });
    await runner.waitForRequest((request) => request.url().endsWith("/room/ghost") &&
      request.postDataJSON().sample?.pose?.room === startingScene.room);
  }
  const exitRequests = [];
  const frames = await Promise.all([runner, observer].map(async (page) => {
    await page.getByText("Nivel 1 en marcha", { exact: true }).waitFor();
    exitRequests.push(watchForRaceExitRequests(page));
    await status(page).evaluate((element) => {
      window.raceStatuses = [];
      window.retryObserver?.disconnect();
      window.retryObserver = new MutationObserver(() => {
        window.raceStatuses.push({
          text: element.textContent,
          at: performance.timeOrigin + performance.now(),
          clock: document.getElementById("race-clock").textContent
        });
      });
      window.retryObserver.observe(element, { childList: true });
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
  const [runnerFrame, observerFrame] = frames;
  await observerFrame.locator("canvas").click();
  await dieAtFirstGuard(runner, runnerFrame);
  assert.deepEqual(await runnerFrame.evaluate(() => ({
    room: window.originalKid.room, alive: window.originalKid.alive, health: window.originalKid.health
  })), { room: 3, alive: false, health: 0 });
  await runner.getByText("Reintento en 3…", { exact: true }).waitFor({ timeout: 6000 });
  await retryMessage.waitFor({ timeout: 1500 });
  await waitForGhost(observer, null);
  if (replayOldLife) {
    await recordPrinceAndGhost(observer);
  }
  assert.equal((await readScene(observer)).room, startingScene.room);
  const observerBefore = await readClock(observer);
  const observerX = await observerFrame.evaluate(() => window.originalKid.charX);
  await observer.keyboard.down("ArrowRight");
  let observerMovedAt;
  try {
    const movement = await observerFrame.waitForFunction((x) => {
      if (window.originalKid.charX >= x + 10) {
        const clock = window.parent.performance;
        return clock.timeOrigin + clock.now();
      }
      return false;
    }, observerX, { timeout: 2500 });
    observerMovedAt = await movement.jsonValue();
  } finally {
    await observer.keyboard.up("ArrowRight");
  }

  if (replayOldLife) {
    await observer.getByText("Señal intermitente", { exact: true }).waitFor({ timeout: 3500 });
    await retryMessage.waitFor({ state: "hidden" });
    assert(await runner.getByText("Reintento en 1…", { exact: true }).isVisible());
    await waitForGhost(observer, null);
  } else {
    await runner.getByText("Reintento en 1…", { exact: true }).waitFor();
    assert(await retryMessage.isVisible());
    await waitForGhost(observer, null);
  }
  await runnerFrame.waitForFunction(() => {
    const state = Phaser.GAMES[0].state.getCurrentState();
    return state.kid && state.kid !== window.originalKid && state.kid.alive;
  });
  await runner.getByText("Nivel 1 en marcha", { exact: true }).waitFor();
  if (replayOldLife) {
    await Promise.race([newLife.promise, wait(3000).then(() => assert.fail("No new-life pose was sent after respawn"))]);
    assert(replays > 3);
    await waitForGhost(observer, null);
    assert(await observerFrame.evaluate(() => window.ghostTraces.ghost.every(({ pose }) => pose === null)));
    assert(!(await retryMessage.isVisible()));
    assert(await observer.getByText("Señal intermitente", { exact: true }).isVisible());
    await runner.unroute(ghostRoute);
  }
  await settle(runner);
  await waitForGhost(observer, (await readScene(runner)).kid);
  await retryMessage.waitFor({ state: "hidden" });
  const transitions = await runner.evaluate(() => window.raceStatuses);
  assert.deepEqual(transitions.map(({ text }) => text), [
    "Reintento en 3…", "Reintento en 2…", "Reintento en 1…", "Reiniciando el nivel 1…", "Nivel 1 en marcha"
  ]);
  const deathToCountdownMs = transitions[0].at - await runnerFrame.evaluate(() => window.lethalAt);
  assert(deathToCountdownMs >= 0 && deathToCountdownMs <= 500, `countdown began ${deathToCountdownMs} ms after lethal damage`);
  const retryMs = transitions[3].at - transitions[0].at;
  assert(retryMs >= 2950 && retryMs <= 3500, `retry took ${retryMs} ms`);
  assert(observerMovedAt >= transitions[0].at && observerMovedAt < transitions[3].at,
    "the rival must be able to move during the local countdown");
  const after = await Promise.all([runner, observer].map(readClock));
  const clockAdvancesMs = [
    clockMilliseconds(transitions[3].clock) - clockMilliseconds(transitions[0].clock),
    after[1] - observerBefore
  ];
  assert(clockAdvancesMs[0] >= 2800 && clockAdvancesMs[1] >= 2000);
  assert(Math.abs(after[0] - after[1]) <= 300, "both clocks must still refer to the common departure");

  assert.deepEqual(await observer.evaluate(() => window.raceStatuses), []);
  assert.deepEqual(await Promise.all([runner, observer].map((page) => page.evaluate(() => window.raceStarts))), [1, 1]);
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
  process.stdout.write(JSON.stringify({ check: "rival-retry", contexts: 2, runner: runnerName, deathToCountdownMs, retryMs,
    clockAdvancesMs, observerMoved: true, respawnObserved: true, replays, starts: [1, 1] }) + "\n");
}

async function startRace(host, guest) {
  await Promise.all([waitReady(host), waitReady(guest)]);
  await ready(host).click();
  await ready(guest).click();
  await Promise.all([host, guest].map((page) => page.getByText("Nivel 1 en marcha", { exact: true }).waitFor()));
}

async function checkSitesGhostInterpolation(browser, runtime) {
  await pair(browser, runtime.base, async (host, guest) => {
    await startRace(host, guest);
    await checkGhostInterpolation(host, guest, runtime.mf);
  }, {
    configureHost: async (page) => {
      await captureGhostSweep(page);
      await spawnInRoom(page, 20, 18);
    },
    configureGuest: (page) => spawnInRoom(page, 20, 17)
  });
}

async function checkRaceSignal(host, guest) {
  const heartbeat = "**/api/carrera/room";
  const ghostRoute = "**/api/carrera/room/ghost";
  const signal = (page) => page.getByText("Señal intermitente", { exact: true });
  const disconnected = (page) => page.getByText("Rival desconectado", { exact: true });
  const initialClocks = await Promise.all([host, guest].map(readClock));
  const oldPose = (await readScene(guest)).kid;
  await waitForGhost(host, oldPose);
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
  await guest.route(ghostRoute, (route) => route.abort());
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
    await waitForGhost(host, null);
    assert(acceptedWithoutReply && lostRequests > 1);
    assert(!(await disconnected(host).isVisible()));
    assert(!(await host.getByText("El rival no terminó.", { exact: true }).isVisible()));
    await guest.bringToFront();
    await guest.frameLocator("[data-carrera-level]").locator("canvas").click();
    const position = await world.evaluate((iframe) => iframe.contentWindow.kidBeforeSilence.charX);
    await guest.keyboard.down("ArrowRight");
    try {
      await guest.waitForFunction((previousX) => {
        const iframe = document.querySelector("[data-carrera-level]");
        return iframe.contentWindow.kidBeforeSilence.charX >= previousX + 10;
      }, position);
    } finally {
      await guest.keyboard.up("ArrowRight");
    }
  } finally {
    await guest.unrouteAll({ behavior: "wait" });
  }
  await settle(guest);
  const currentPose = (await readScene(guest)).kid;
  assert.notDeepEqual(currentPose, oldPose);
  await waitForGhost(host, currentPose);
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
    isolatedFailure: true, lostAcceptedReply: true, lostRequests, totalResponseSilence: true,
    sameLevelAndClock: true, recoveredCurrentGhost: true }) + "\n");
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
  for (const page of [host, guest]) {
    await spawnAtLevelOneExit(page);
    await page.frameLocator("[data-carrera-level]").locator("canvas").click();
    await page.keyboard.press("Shift+a");
    await page.frame({ url: /\/jugar\.html/ }).waitForFunction(() =>
      Phaser.GAMES[0].state.getCurrentState().kid?.room === 9);
  }
  await settle(host);
  await waitForGhost(guest, (await readScene(host)).kid);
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
  await waitForGhost(guest, null);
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
  await waitForGhost(guest, null);
  const heartbeat = "**/api/carrera/room";
  await guest.route(heartbeat, (route) => route.abort());
  try {
    await wait(2300);
    assert(await rivalMark.isVisible());
    assert(!(await guest.getByText("Señal intermitente", { exact: true }).isVisible()),
      "Heartbeat silence should not obscure a confirmed rival Marca");
    await waitForGhost(guest, null);
  } finally {
    await guest.unroute(heartbeat);
  }
  const guestFrame = await (await guest.locator("[data-carrera-level]").elementHandle()).contentFrame();
  await guestFrame.locator("canvas").click();
  await guest.keyboard.down("ArrowUp");
  try {
    await guestFrame.waitForFunction(() => /jump/.test(Phaser.GAMES[0].state.getCurrentState().kid.action));
  } finally {
    await guest.keyboard.up("ArrowUp");
  }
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
  await settle(guest);
  await waitForGhost(host, (await readScene(guest)).kid);
  await host.evaluate(() => {
    const fetch = window.fetch.bind(window);
    window.fetch = async (resource, options) => {
      const requestedAt = performance.now();
      const response = await fetch(resource, options);
      if (!response.ok || !new URL(resource, location.href).pathname.endsWith("/room/ghost")) {
        return response;
      }
      const { sample, ...clock } = await response.clone().json();
      if (!window.exitPoseDelivery) {
        if (sample) {
          window.lastDeliveredExitSequence = sample.sequence;
        }
        return response;
      }
      if (window.exitPoseDelivery === "hide" || !sample?.pose || sample.sequence <= window.lastDeliveredExitSequence) {
        return Response.json(clock);
      }
      // Hold an authentic reply with a new pose after hiding the intervening updates.
      const buffered = new Response(await response.text(), { status: response.status });
      await new Promise((release) => {
        window.deliverExitPose = () => {
          release();
          return sample.ageMs + performance.now() - requestedAt;
        };
      });
      return buffered;
    };
  });
  await host.waitForFunction(() => window.lastDeliveredExitSequence > 0);
  await host.evaluate(() => { window.exitPoseDelivery = "hide"; });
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
    await host.evaluate(() => { window.exitPoseDelivery = "hold"; });
    await host.waitForFunction(() => typeof window.deliverExitPose === "function", null, { timeout: 1000 });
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
    const rivalMark = host.getByText(/^Marca del rival \d{2,}:\d{2},\d$/);
    await rivalMark.waitFor();
    await waitForGhost(host, null);
    const latePose = await host.locator("[data-carrera-level]").evaluate(async (iframe) => {
      const ageMs = window.deliverExitPose();
      const game = iframe.contentWindow.Phaser.GAMES[0];
      const drawn = [];
      for (let i = 0; i < 3; i++) {
        await new Promise(requestAnimationFrame);
        drawn.push(game.world.children.some((sprite) => sprite.name === "Carrera Ghost" && sprite.visible));
      }
      return { ageMs, drawn };
    });
    assert(latePose.ageMs < 2000, `Held pose aged ${Math.round(latePose.ageMs)} ms before delivery`);
    assert.deepEqual(latePose.drawn, [false, false, false]);
    assert(await rivalMark.isVisible());
    assert(!(await host.getByText("Rival desconectado", { exact: true }).isVisible()));
    assert(await clock(host).isVisible());
    process.stdout.write(JSON.stringify({ check: "finish-then-leave", pendingMarkPreserved: true,
      lateGhostReplyIgnored: true, latePoseAgeMs: Math.round(latePose.ageMs) }) + "\n");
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
  const page = await browser.newPage({ ignoreHTTPSErrors: useSitesWorker });
  try {
    await spawnAtLevelOneExit(page);
    await page.goto(base + "jugar.html");
    await page.waitForFunction(() => Phaser.GAMES[0]?.state.getCurrentState()?.text?.text === "Press to Start");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(200);
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => Phaser.GAMES[0]?.state.getCurrentState()?.level?.number === 1);
    await settle(page);
    const initialX = await page.evaluate(() => Phaser.GAMES[0].state.getCurrentState().kid.charX);
    await page.keyboard.down("ArrowRight");
    try {
      await page.waitForFunction((x) => Phaser.GAMES[0].state.getCurrentState().kid.charX >= x + 10, initialX);
    } finally {
      await page.keyboard.up("ArrowRight");
    }
    await page.keyboard.press("Shift+a");
    await page.waitForFunction((x) => {
      const { kid, level } = Phaser.GAMES[0].state.getCurrentState();
      return level?.number === 1 && kid?.charX === x && kid.action === "stand";
    }, initialX);
    assert.deepEqual(await climbLevelOneExit(page, page.mainFrame()), [{ number: 1, action: "climbstairs" }]);
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => PrinceJS.currentLevel === 2);
    process.stdout.write(JSON.stringify({ check: "solo-level-one-exit", controls: true, restarted: true, advancedTo: 2 }) + "\n");
  } finally {
    await page.close();
  }
}

async function cancelBeforeStart(host, guest, depart, restored) {
  await Promise.all([waitReady(host), waitReady(guest)]);
  await ready(host).click();
  await host.getByText("Esperando a que tu rival pulse Listo.").waitFor();
  // Observe the first second before the click can start the shared countdown.
  await Promise.all([
    host.getByText("Salida en 3…", { exact: true }).waitFor(),
    ready(guest).click()
  ]);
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
    executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium", headless: true,
    args: ["--no-sandbox", ...(sitesRuntime?.sitesChromiumArgs ?? []),
      ...(process.env.CARRERA_CANVAS === "1" ? ["--disable-webgl"] : [])]
  });
  try {
    process.stdout.write(JSON.stringify({ chromium: browser.version(), node: process.version }) + "\n");
    if (target) {
      console.log(JSON.stringify(target));
      await runHosted(browser, target.base, target.mode, diagnostics);
      return;
    }
    for (const basePath of useSitesWorker ? [""] : ["", "/pop-with-friends"]) {
      const runtime = await sitesRuntime?.openRuntime({ https: true });
      const server = runtime ? null : createPrototypeServer({ basePath });
      if (server) {
        await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
      }
      const base = runtime ? runtime.base : `http://127.0.0.1:${server.address().port}${basePath}/`;
      try {
        if (trialAdmissionOnly) {
          assert(runtime, "Trial admission needs the local Sites Worker");
          await checkTrialAdmission(browser, runtime);
          return;
        }
        if (interpolationOnly) {
          assert(runtime, "Ghost interpolation needs the local Sites Worker");
          await checkSitesGhostInterpolation(browser, runtime);
          return;
        }
        if (useSitesWorker && !preloadOnly) {
          await pair(browser, base, async (host, guest) => {
            await startRace(host, guest);
            await checkGhostWallSweep(host, guest);
          }, {
            configureHost: async (page) => {
              await spawnInRoom(page, 20, 18);
              await captureGhostSweep(page);
            },
            configureGuest: (page) => spawnInRoom(page, 20, 11)
          });
          if (sweepOnly) {
            continue;
          }
        }
        if (!ghostOnly) {
          await checkHostPreloadFailure(browser, base, "**/src/LevelBuilder.js", { status: 503 },
            "No se pudo cargar el nivel 1. Falló la carga de un recurso del juego.");
          await checkHostPreloadFailure(browser, base, "**/jugar.html",
            { status: 503, contentType: "text/html", body: "<p>Servicio no disponible</p>" },
            "No se pudo cargar el nivel 1. Falló el inicio del juego.");
          await checkHostPreloadFailure(browser, base, "**/assets/gfx/shadow.png", { status: 503 },
            "No se pudo cargar el nivel 1. Falló la carga de un recurso del juego.");
          await checkHostPreloadFailure(browser, base, "**/assets/maps/level1.json",
            { json: { number: 1, room: [] } },
            "No se pudo cargar el nivel 1. Falló la carga del mapa.");
          await checkHostPreloadFailure(browser, base, "**/assets/maps/level1.json",
            { json: { number: 1, room: [{ id: 1 }] } },
            "No se pudo cargar el nivel 1. Falló la carga del mapa.");
          await checkSlowHostPreload(browser, base);
          const map = "**/assets/maps/level1.json";
          await pair(browser, base, async (host, guest, invitation) => {
            await guest.getByText("No se pudo cargar el nivel 1. Falló la carga del mapa.", { exact: true }).waitFor({ timeout: 3000 });
            assert(await ready(guest).isDisabled());
            await waitReady(host);
            await ready(host).click();
            await host.getByText("Esperando a que tu rival pulse Listo.").waitFor();
            assert.equal(await guest.evaluate(() => window.raceTicks.length), 0);
            await guest.unroute(map);
            await guest.getByRole("button", { name: "Reintentar carga" }).click();
            await waitReady(guest);
            assert(guest.url() === invitation);
            await host.getByText("Esperando a que tu rival pulse Listo.").waitFor();
            await ready(guest).click();
            for (const page of [host, guest]) {
              await page.getByText("Nivel 1 en marcha", { exact: true }).waitFor();
              assert.equal(await page.evaluate(() => window.raceStarts), 1);
            }
          }, { configureGuest: (page) => page.route(map, (route) => route.abort()) });
          console.log(JSON.stringify({ check: "level-preload", route: basePath || "/", slowHostRecovered: true,
            hostDocumentAssetAndMapRetried: true, guestRetriedInSameRoom: true, oneStartPerSeat: true }));
        }
        if (preloadOnly) {
          continue;
        }
        await pair(browser, base, async (host, guest) => {
          await startRace(host, guest);
          await checkGhost(host, guest, useSitesWorker);
          await checkGhost(guest, host, useSitesWorker);
        });
        if (runtime) {
          await checkSitesGhostInterpolation(browser, runtime);
        }
        await pair(browser, base, async (host, guest) => {
          await startRace(host, guest);
          await checkRoomsAndStaleGhost(host, guest, guestName, hostName);
        }, { configureHost: (page) => spawnInRoom(page, 20, 18), configureGuest: (page) => spawnInRoom(page, 20, 17) });
        await pair(browser, base, async (host, guest) => {
          await startRace(host, guest);
          await checkGhostJumps(host, guest, useSitesWorker);
        }, { configureHost: (page) => spawnInRoom(page, 7, 4), configureGuest: (page) => spawnInRoom(page, 7, 3) });
        await pair(browser, base, async (host, guest) => {
          await startRace(host, guest);
          await checkRaceRetry(guest, host, guestName, true);
          await checkRaceRetry(host, guest, hostName);
          if (!ghostOnly) {
            await checkRaceSignal(host, guest);
            await checkRaceFinish(host, guest);
          }
        });
        if (ghostOnly) {
          continue;
        }
        if (runtime) {
          await pair(browser, base, (host, guest) => checkRaceLimitWithoutReplies(host, guest, runtime.ageRaceStart),
            { configureHost: (page) => page.clock.install() });
        }
        await pair(browser, base, (host, guest, invitation) => checkSilentDeparture(host, guest, invitation, Boolean(basePath)));
        await pair(browser, base, finishThenLeave, { configureHost: spawnAtLevelOneExit, configureGuest: spawnAtLevelOneExit });
        await checkSoloFinish(browser, base);
        await pair(browser, base, async (host, guest) => {
          await checkRaceClock(host, guest);
          if (runtime) {
            await checkExpiredRace(host, guest, runtime.ageRaceStart);
          }
        });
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
        if (runtime) {
          await checkTrialAdmission(browser, runtime);
        }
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
