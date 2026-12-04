"use strict";

const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { performance } = require("node:perf_hooks");
const { createPrototypeServer } = require("../prototype/server.cjs");
const useSitesWorker = process.argv.includes("--sites-worker");

async function enter(page, url, name, button) {
  await page.goto(url);
  await page.getByLabel("Tu nombre").fill(name);
  await page.getByRole("button", { name: button, exact: true }).click();
  await page.getByRole("heading", { name: "Tu sala" }).waitFor();
}

async function pair(browser, base, check, configureGuest) {
  const roomHeaders = (role) => useSitesWorker ? { extraHTTPHeaders: require("./support/sites-runtime.cjs").identity(role) } : {};
  const first = await browser.newContext(roomHeaders("host"));
  const second = await browser.newContext(roomHeaders("guest"));
  try {
    for (const context of [first, second]) {
      await context.addInitScript(() => {
        window.raceTicks = [];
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
    }
    await configureGuest?.(guest);
    // Inject conflicting solo query presets to verify they don't alter the frame's level.
    await enter(host, base + "carrera.html?level=4&health=10&strength=0", "Anfitrión", "Crear sala");
    const invitation = new URL(await host.getByLabel("Enlace de invitación").inputValue());
    invitation.search = "?level=3&health=5&strength=50";
    await enter(guest, invitation.href, "Invitado", "Entrar a la sala");
    await check(host, guest);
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

  process.stdout.write(JSON.stringify({
    check: "first-world-tick", trial, route, deltaMs, uncertaintyMs, upperMs, initial: ticks[0][0].initial
  }) + "\n");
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

async function run() {
  const trials = Number(process.env.CARRERA_TRIALS || 3);
  assert(Number.isInteger(trials) && trials > 0, "CARRERA_TRIALS must be a positive integer");
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium", headless: true, args: ["--no-sandbox"]
  });
  try {
    process.stdout.write(JSON.stringify({ chromium: browser.version(), node: process.version }) + "\n");
    for (const basePath of useSitesWorker ? [""] : ["", "/pop-with-friends"]) {
      const runtime = useSitesWorker ? await require("./support/sites-runtime.cjs").openRuntime() : null;
      const server = runtime ? null : createPrototypeServer({ basePath });
      if (server) {
        await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
      }
      const base = runtime ? runtime.base : `http://127.0.0.1:${server.address().port}${basePath}/`;
      try {
        for (let trial = 1; trial <= trials; trial++) {
          let release;
          let seen;
          const delayMap = { seen: new Promise((resolve) => { seen = resolve; }), release: () => release() };
          const mapGate = new Promise((resolve) => { release = resolve; });
          await pair(browser, base, (host, guest) => measure(host, guest, trial, basePath || "/", delayMap),
            (page) => page.route("**/assets/maps/level1.json", async (route) => {
              seen();
              await mapGate;
              await route.continue();
            }));
        }
        await pair(browser, base, async (host, guest) => {
          await guest.getByText("No se pudo cargar el nivel 1.", { exact: false }).waitFor();
          assert(await ready(guest).isDisabled());
          await waitReady(host);
          await ready(host).click();
          await host.getByText("Esperando a que tu rival pulse Listo.").waitFor();
          assert.equal(await guest.evaluate(() => window.raceTicks.length), 0);
        }, (page) => page.route("**/assets/maps/level1.json", (route) => route.abort()));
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
  } finally {
    await browser.close();
  }
}

run().catch((error) => { process.stderr.write(`${error.stack}\n`); process.exitCode = 1; });
