"use strict";

const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { createPrototypeServer } = require("../prototype/server.cjs");
const { dieAtFirstGuard } = require("./support/prince-level-one.cjs");
const fs = require("node:fs/promises");
const path = require("node:path");
const useSitesWorker = process.argv.includes("--sites-worker");
const sitesRuntime = useSitesWorker ? require("./support/sites-runtime.cjs") : null;

async function openLink(page, url) {
  if (page.url().split("#")[0] === url.split("#")[0] && page.url() !== url) {
    await Promise.all([page.waitForEvent("load"), page.goto(url)]);
  } else {
    await page.goto(url);
  }
}

async function check(browser, basePath) {
  const runtime = await sitesRuntime?.openRuntime({ https: true });
  const server = runtime ? null : createPrototypeServer({ basePath });
  if (server) {
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  }
  const base = runtime ? runtime.base : `http://127.0.0.1:${server.address().port}${basePath}/`;
  const contextOptions = { ignoreHTTPSErrors: useSitesWorker }; // The local Worker uses Miniflare's certificate.
  const hostContext = await browser.newContext(contextOptions);
  const guestContext = await browser.newContext(contextOptions);
  const thirdContext = await browser.newContext(contextOptions);
  const errors = [];
  try {
    const host = await hostContext.newPage();
    const guest = await guestContext.newPage();
    const third = await thirdContext.newPage();
    for (const page of [host, guest, third]) {
      page.on("pageerror", (error) => errors.push(error.message));
      page.setDefaultTimeout(5000);
    }
    host.setDefaultTimeout(5000);
    guest.setDefaultTimeout(5000);
    await host.goto(base);
    await host.getByRole("link", { name: "Entrar a Carrera", exact: true }).click();
    await host.getByLabel("Tu nombre").fill("Anfitrión de prueba");
    await host.getByRole("button", { name: "Crear sala", exact: true }).click();
    await host.getByRole("heading", { name: "Tu sala" }).waitFor();
    const invitation = await host.getByLabel("Enlace de invitación").inputValue();
    assert.match(invitation, /#invitation=[A-Za-z0-9_-]{32}$/);
    await guest.goto(invitation);
    await guest.getByRole("link", { name: "Saltar al contenido" }).focus();
    await guest.keyboard.press("Enter");
    assert.equal(guest.url(), invitation, "skip navigation must preserve the private invitation");
    await guest.getByLabel("Tu nombre").fill("Invitado de prueba");
    await guest.getByRole("button", { name: "Entrar a la sala", exact: true }).click();
    await guest.getByRole("heading", { name: "Tu sala" }).waitFor();
    await host.getByText("Invitado de prueba", { exact: true }).waitFor();
    await host.getByRole("link", { name: "Saltar al contenido" }).focus();
    await host.keyboard.press("Enter");
    assert(await host.getByRole("heading", { name: "Tu sala" }).isVisible());
    for (const page of [host, guest]) {
      assert.equal(await page.getByRole("list", { name: "Jugadores" }).getByRole("listitem").count(), 2);
      const storage = await page.evaluate(() => Object.entries(window.localStorage));
      assert.equal(storage.length, 1);
      assert.match(storage[0][0], /^pop-carrera-resume:[A-Za-z0-9_-]{32}$/);
      assert.match(storage[0][1], /^[A-Za-z0-9_-]{43}$/);
      assert.equal(await page.evaluate(() => window.sessionStorage.length), 0);
    }
    await third.goto(invitation);
    await third.getByLabel("Tu nombre").fill("Tercero de prueba");
    await third.getByRole("button", { name: "Entrar a la sala", exact: true }).click();
    await third.getByRole("alert").filter({ hasText: "Esta sala ya tiene dos jugadores." }).waitFor();
    assert.equal(await third.getByRole("list", { name: "Jugadores" }).count(), 0);
    await openLink(third, base + "carrera.html#invitation=" + "A".repeat(32));
    await third.getByLabel("Tu nombre").fill("Visitante de prueba");
    await third.getByRole("button", { name: "Entrar a la sala", exact: true }).click();
    await third.getByRole("alert").filter({ hasText: "Enlace de invitación no válido." }).waitFor();
    await openLink(third, base + "carrera.html#invitation=invalid");
    await third.getByRole("alert").filter({ hasText: "Enlace de invitación no válido." }).waitFor();
    assert(await third.getByRole("button", { name: "Entrar a la sala", exact: true }).isDisabled());
    await openLink(third, base + "carrera.html");
    const markupName = "<img src=x onerror=window.pwned=1>";
    await third.getByLabel("Tu nombre").fill(markupName);
    await third.getByRole("button", { name: "Crear sala", exact: true }).click();
    await third.getByText(markupName, { exact: true }).waitFor();
    assert.equal(await third.locator("#members img").count(), 0);
    assert.equal(await third.evaluate(() => window.pwned), undefined);
    for (const width of [390, 320]) {
      await third.setViewportSize({ width, height: 844 });
      assert(await third.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    if (process.env.EVIDENCE_DIR) {
      await fs.mkdir(process.env.EVIDENCE_DIR, { recursive: true });
      await host.screenshot({ path: path.join(process.env.EVIDENCE_DIR, "carrera-room.png"), fullPage: true, mask: [host.getByLabel("Enlace de invitación")] });
      await third.screenshot({ path: path.join(process.env.EVIDENCE_DIR, "carrera-mobile.png"), fullPage: true, mask: [third.getByLabel("Enlace de invitación")] });
    }
    await Promise.all([guestContext.close(), thirdContext.close()]);
    // Legacy plan links and persistence still use the same origin and storage key.
    await host.goto(base);
    await host.evaluate(() => localStorage.setItem("pop-planning-checks-v1", '{"r1":true}'));
    await host.goto(base + "planning/?legacy=yes#validation");
    await host.waitForURL(base + "?legacy=yes#validation");
    assert(await host.locator('[data-check="r1"]').isChecked());
    await host.goto(base);
    await host.bringToFront();
    await host.getByRole("link", { name: "Jugar", exact: true }).click();
    await host.waitForSelector("#gameContainer canvas");
    await host.waitForFunction(() => typeof Phaser !== "undefined" && Phaser.GAMES[0]?.state.getCurrentState().text?.text === "Press to Start", null, { timeout: 30000 });
    const brokenResources = [];
    const gameResources = new Set();
    // Check already-loaded game assets too, using the browser's resource entries.
    const resourceURLs = await host.evaluate(() => performance.getEntriesByType("resource").map((r) => r.name));
    for (const url of resourceURLs) {
      const response = await hostContext.request.get(url);
      if (response.status() >= 400) brokenResources.push(url);
      gameResources.add(url);
    }
    host.on("response", (response) => {
      if (response.status() >= 400) brokenResources.push(response.url());
      gameResources.add(response.url());
    });
    await host.keyboard.press("Enter");
    await host.waitForFunction(() => {
      const game = Phaser.GAMES[0];
      return game.state.current === "Title" && typeof game.input.keyboard.onDownCallback === "function";
    });
    await host.keyboard.press("Enter");
    await host.waitForURL((url) => url.pathname === basePath + "/jugar.html" && url.searchParams.get("level") === "1", { timeout: 30000 });
    if (process.env.EVIDENCE_DIR) {
      await host.screenshot({ path: path.join(process.env.EVIDENCE_DIR, "carrera-individual-level1.png") });
    }
    await dieAtFirstGuard(host, host);
    await host.waitForFunction(() =>
      Phaser.GAMES[0].state.getCurrentState().ui.text.text === "Press Button to Continue", null, { timeout: 10000 });
    await host.keyboard.press("Enter");
    await host.waitForFunction(() => {
      const { kid, level } = Phaser.GAMES[0].state.getCurrentState();
      return level.number === 1 && kid.alive && kid.health === 3 && kid.room === 1;
    });
    assert.deepEqual(brokenResources, []);
    assert.deepEqual(errors, []);
    process.stdout.write(JSON.stringify({ basePath: basePath || "/", independentContexts: 3, sharedRoom: true, thirdRejected: true, invalidRejected: true, textNames: true, mobileWidths: [390, 320], individualLevel: 1, individualDeathAndContinue: true, gameResources: gameResources.size, errors }) + "\n");
  } finally {
    await hostContext.close();
    await guestContext.close();
    await thirdContext.close();
    if (runtime) {
      await runtime.close();
    } else {
      await new Promise((resolve) => server.close(resolve));
    }
  }
}

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium", headless: true,
    args: ["--no-sandbox", ...(sitesRuntime?.sitesChromiumArgs ?? [])]
  });
  try {
    await check(browser, "");
    if (!useSitesWorker) {
      await check(browser, "/pop-with-friends");
    }
  } finally {
    await browser.close();
  }
})().catch((error) => { process.stderr.write(`${error.stack}\n`); process.exitCode = 1; });
