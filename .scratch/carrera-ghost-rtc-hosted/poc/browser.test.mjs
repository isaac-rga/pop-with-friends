import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { serve } from "./serve.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const routes = new Set(["/", "/page.mjs", "/manual.mjs", "/fixtures.mjs"]);

async function openBoth(t) {
  const server = await serve();
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const origin = "http://127.0.0.1:" + server.address().port;
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium" });
  t.after(() => browser.close());
  const unexpectedRequests = [];
  const pageErrors = [];
  const makePage = async () => {
    const context = await browser.newContext({ serviceWorkers: "block" });
    await context.route("**/*", (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (request.method() === "GET" && url.origin === origin && routes.has(url.pathname) && !url.search) {
        return route.continue();
      }
      unexpectedRequests.push(request.method());
      return route.abort();
    });
    const page = await context.newPage();
    page.on("websocket", () => unexpectedRequests.push("WebSocket"));
    page.on("console", (message) => pageErrors.push(message.type()));
    page.on("pageerror", () => pageErrors.push("exception"));
    page.on("response", (response) => assert.equal(response.headers()["cache-control"], "no-store"));
    await page.clock.install();
    await page.goto(origin + "/");
    return page;
  };
  const [host, guest] = await Promise.all([makePage(), makePage()]);
  t.after(() => {
    assert.deepEqual(unexpectedRequests, []);
    assert.deepEqual(pageErrors, []);
  });
  return { host, guest };
}

const output = (page) => page.getByLabel("Texto saliente").inputValue();
const status = (page, text) => page.getByRole("status").filter({ hasText: text }).waitFor();
const click = (page, name) => page.getByRole("button", { name, exact: true }).click();

async function paste(page, token) {
  await page.getByLabel("Texto recibido").fill(token);
  await click(page, "Aceptar texto recibido");
}

async function pair(host, guest) {
  await guest.getByLabel("Asiento simulado").selectOption("guest");
  await Promise.all([host, guest].map(async (page) => {
    await click(page, "Abrir intento simulado");
    await status(page, "Intercambia las claves públicas");
  }));
  const [hostKey, guestKey] = await Promise.all([output(host), output(guest)]);
  await Promise.all([paste(host, guestKey), paste(guest, hostKey)]);
  await Promise.all([host, guest].map((page) => status(page, "Verifica las huellas")));
  return Promise.all([host, guest].map((page) => page.locator("#fingerprint").textContent()));
}

async function confirm(page, code) {
  await page.getByLabel("Huella leída por el rival").fill(code);
  await click(page, "Confirmar huella");
  await status(page, "Intercambia las confirmaciones cifradas");
  return output(page);
}

test("dos contextos de Chromium copian y reciben sobres sin tráfico de señalización", async (t) => {
  const { host, guest } = await openBoth(t);
  const [hostCode, guestCode] = await pair(host, guest);
  assert.equal(hostCode, guestCode);
  const [hostProof, guestProof] = await Promise.all([confirm(host, guestCode), confirm(guest, hostCode)]);
  await Promise.all([paste(host, guestProof), paste(guest, hostProof)]);
  await click(host, "Cifrar y mostrar descripción sintética");
  await status(host, "Oferta sintética cifrada");
  const offer = await output(host);
  assert.doesNotMatch(offer, /192\.0\.2\.1|candidate/);
  await paste(guest, offer);
  await status(guest, "Oferta sintética recibida");
  await click(guest, "Cifrar y mostrar descripción sintética");
  await status(guest, "Respuesta sintética cifrada");
  const answer = await output(guest);
  assert.doesNotMatch(answer, /198\.51\.100\.1|candidate/);
  await paste(host, answer);
  await status(host, "Respuesta sintética recibida");
  await click(guest, "Retirar consentimiento");
  await status(guest, "HTTPS de respaldo");
  assert.equal(await output(guest), "");
});

test("Chromium vuelve al estado HTTPS tras perder consentimiento o vencer sin tráfico", async (t) => {
  const { host, guest } = await openBoth(t);
  const [hostCode, guestCode] = await pair(host, guest);
  const [hostProof] = await Promise.all([confirm(host, guestCode), confirm(guest, hostCode)]);
  await click(guest, "Retirar consentimiento");
  await status(guest, "HTTPS de respaldo");
  assert.equal(await output(guest), "");
  assert.ok(hostProof);
  await host.clock.fastForward(31_000);
  assert.equal(await output(host), "");
  await host.clock.fastForward(150_000);
  await status(host, "HTTPS de respaldo");
  assert.equal(await output(host), "");
});
