"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium, webkit } = require("playwright");
const repo = path.resolve(process.env.REPO_DIR || path.join(__dirname, "../.."));
const { createPrototypeServer } = require(path.join(repo, "prototype/server.cjs"));
const errors = [];

function check(condition, message) {
  if (!condition) {
    errors.push(message);
  }
}

async function enter(page, name, action) {
  await page.getByLabel("Tu nombre").fill(name);
  await page.getByRole("button", { name: action, exact: true }).click();
  await page.locator("#ready:enabled").waitFor();
}

async function measure(page, label) {
  const frame = page.locator("iframe[title='Nivel 1 de Carrera']");
  await frame.scrollIntoViewIfNeeded();
  const metrics = await frame.evaluate((iframe) => {
    const doc = iframe.contentDocument;
    const canvas = doc.querySelector("canvas");
    const bounds = canvas.getBoundingClientRect();
    const frameBounds = iframe.getBoundingClientRect();
    const { documentElement: root, body } = doc;
    const style = doc.defaultView.getComputedStyle(canvas);
    const outer = document.scrollingElement;
    const dimensions = (element) => [element.clientWidth, element.clientHeight, element.scrollWidth, element.scrollHeight];
    return {
      frame: [frameBounds.width, frameBounds.height],
      viewport: [iframe.clientWidth, iframe.clientHeight],
      canvas: [bounds.x, bounds.y, bounds.width, bounds.height, bounds.right, bounds.bottom],
      native: [canvas.width, canvas.height],
      root: dimensions(root),
      body: dimensions(body),
      innerOverflow: [getComputedStyle(root).overflowX, getComputedStyle(root).overflowY],
      render: [style.objectFit, style.imageRendering],
      outer: dimensions(outer),
      outerScrollY: outer.scrollTop,
      clock: document.querySelector('[role="timer"]').getBoundingClientRect().height > 0
    };
  });
  console.log(JSON.stringify({ label, ...metrics }));
  if (process.env.SCREENSHOTS) {
    await frame.screenshot({ path: path.join(process.env.SCREENSHOTS, label + ".png") });
  }
  const [width, height] = metrics.viewport;
  const [x, y, canvasWidth, canvasHeight, right, bottom] = metrics.canvas;
  check(metrics.native.join() === "640,400", label + " native canvas size");
  check(x >= 0 && y >= 0 && right <= width + 0.51 && bottom <= height + 0.51, label + " canvas inside the frame");
  check(Math.abs(canvasWidth - canvasHeight * 1.6) <= 1.1, label + " canvas aspect ratio");
  check(width - canvasWidth <= 0.51 && height - canvasHeight <= 0.51, label + " canvas fills the frame");
  check(metrics.render.join() === "contain,pixelated", label + " pixel-art rendering");
  for (const [part, [cw, ch, sw, sh]] of [["document", metrics.root], ["body", metrics.body]]) {
    check(cw === sw && ch === sh, label + " " + part + " has no scrollable overflow");
  }
  check(metrics.root[0] === width && metrics.root[1] === height, label + " no space consumed by iframe scrollbars");
  check(metrics.clock && metrics.outer[1] < metrics.outer[3] && metrics.outerScrollY > 0, label + " clock rendered and outer page scrolls");
  check(metrics.frame[1] <= page.viewportSize().height, label + " frame fits the available height");
  return metrics;
}

async function run() {
  const engine = process.env.BROWSER === "webkit" ? webkit : chromium;
  const browser = await engine.launch(engine === chromium ? {
    executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
    ignoreDefaultArgs: ["--hide-scrollbars"],
    args: ["--no-sandbox", "--disable-features=OverlayScrollbar"]
  } : {});
  const server = createPrototypeServer({});
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    console.log(JSON.stringify({ browser: engine.name(), version: browser.version() }));
    const base = `http://127.0.0.1:${server.address().port}/`;
    const host = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const guest = await browser.newPage({
      viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true
    });
    for (const page of [host, guest]) {
      page.setDefaultTimeout(15000);
      page.on("pageerror", (error) => errors.push(error.message));
    }
    await host.goto(base);
    await host.getByRole("link", { name: "Entrar a Carrera", exact: true }).click();
    await enter(host, "Anfitrión de prueba", "Crear sala");
    await guest.goto(await host.getByLabel("Enlace de invitación").inputValue());
    await enter(guest, "Invitado de prueba", "Entrar a la sala");
    const selector = "iframe[title='Nivel 1 de Carrera']";
    const hostFrame = await host.locator(selector).elementHandle();
    const guestFrame = await guest.locator(selector).elementHandle();
    const preload = await hostFrame.evaluate((iframe) => ({
      outer: [iframe.offsetWidth, iframe.offsetHeight],
      inner: [iframe.clientWidth, iframe.clientHeight],
      native: [iframe.contentDocument.querySelector("canvas").width, iframe.contentDocument.querySelector("canvas").height]
    }));
    console.log(JSON.stringify({ label: "preload", ...preload }));
    check(preload.outer.join() === "1,1" && preload.inner.join() === "1,1", "preload iframe is 1 × 1");
    for (const page of [host, guest]) {
      await page.getByRole("button", { name: "Listo", exact: true }).click();
    }
    await Promise.all([host, guest].map((page) => page.getByText("Nivel 1 en marcha", { exact: true }).waitFor()));
    const desktop = await measure(host, "desktop");
    const portrait = await measure(guest, "phone-portrait");
    await host.setViewportSize({ width: 420, height: 700 });
    const narrow = await measure(host, "narrow");
    // Force a fractional containing block. The iframe still goes through its production styles.
    const containerStyle = await host.locator("#race-game").evaluate((region) => {
      region.style.maxWidth = "333.375px";
      return region.getBoundingClientRect().width;
    });
    check(containerStyle % 1 !== 0, "fractional containing block");
    await measure(host, "fractional");
    await guest.setViewportSize({ width: 844, height: 290 });
    const landscape = await measure(guest, "phone-landscape-short");
    await guest.setViewportSize({ width: 844, height: 390 });
    await measure(guest, "phone-landscape");
    await guest.setViewportSize({ width: 390, height: 844 });
    await measure(guest, "phone-portrait-again");
    check(narrow.frame[0] < desktop.frame[0] && landscape.frame[0] > portrait.frame[0], "frame responds to resizing");
    for (const [iframe, page] of [[hostFrame, host], [guestFrame, guest]]) {
      check(await iframe.evaluate((element) => document.contains(element)), "race kept the preloaded iframe");
      await page.getByText("Nivel 1 en marcha", { exact: true }).waitFor();
    }
    await host.bringToFront();
    const child = await hostFrame.contentFrame();
    await child.locator("canvas").click();
    await child.evaluate(() => {
      window.addEventListener("keydown", (event) => { window.lastViewportTestKey = event.key; }, { once: true, capture: true });
    });
    await host.keyboard.press("ArrowRight");
    assert.equal(await child.evaluate(() => window.lastViewportTestKey), "ArrowRight");

    const mobileChild = await guestFrame.contentFrame();
    const mobileCanvas = mobileChild.locator("canvas");
    await mobileCanvas.evaluate((canvas) => {
      canvas.addEventListener("touchstart", () => { window.viewportTestTouch = true; }, { once: true, capture: true });
    });
    await mobileCanvas.tap();
    assert.equal(await mobileChild.evaluate(() => window.viewportTestTouch), true);
    console.log(JSON.stringify({ keyboardAfterResize: true, touchAfterRotation: true }));
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
