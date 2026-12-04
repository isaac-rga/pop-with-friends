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
  const servedBodies = [];
  const makePage = async () => {
    const context = await browser.newContext({ serviceWorkers: "block" });
    const missingNoStore = [];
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
    page.setDefaultTimeout(5_000);
    page.on("websocket", () => unexpectedRequests.push("WebSocket"));
    page.on("console", (message) => pageErrors.push(message.type()));
    page.on("pageerror", () => pageErrors.push("exception"));
    page.on("response", (response) => {
      if (response.headers()["cache-control"] !== "no-store") missingNoStore.push(response.status());
      servedBodies.push(response.text().then((body) => !/a=candidate:|192\.0\.2\.1|198\.51\.100\.1/.test(body), () => false));
    });
    t.after(() => assert.deepEqual(missingNoStore, []));
    await page.clock.install();
    await page.goto(origin + "/");
    return page;
  };
  const [host, guest] = await Promise.all([makePage(), makePage()]);
  t.after(() => {
    assert.deepEqual(unexpectedRequests, []);
    assert.deepEqual(pageErrors, []);
  });
  return {
    host,
    guest,
    async checkStorage() {
      const cleanBodies = await Promise.all(servedBodies);
      assert.equal(cleanBodies.length, 8);
      assert.ok(cleanBodies.every(Boolean), "Las respuestas estáticas solo sirven código y no contienen señalización");
      for (const page of [host, guest]) {
        assert.equal(page.url(), origin + "/");
        const { cookies, origins } = await page.context().storageState({ indexedDB: true });
        assert.deepEqual(cookies, []);
        assert.deepEqual(origins, []);
        assert.deepEqual(await page.evaluate(async () => [sessionStorage.length, (await caches.keys()).length]), [0, 0]);
      }
    }
  };
}

const output = (page) => page.getByLabel("Texto saliente").inputValue();
const status = (page, text) => page.getByRole("status").filter({ hasText: text }).waitFor();
const click = (page, name) => page.getByRole("button", { name, exact: true }).click();

async function paste(page, token) {
  try {
    await page.getByLabel("Texto recibido").fill(token);
  } catch {
    throw new Error("No se pudo introducir el texto recibido");
  }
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
  const { host, guest, checkStorage } = await openBoth(t);
  const [hostCode, guestCode] = await pair(host, guest);
  assert.equal(hostCode, guestCode);
  const [hostProof, guestProof] = await Promise.all([confirm(host, guestCode), confirm(guest, hostCode)]);
  await Promise.all([paste(host, guestProof), paste(guest, hostProof)]);
  await click(host, "Cifrar y mostrar descripción sintética");
  await status(host, "Oferta sintética cifrada");
  const offer = await output(host);
  assert.ok(!/192\.0\.2\.1|candidate/.test(offer), "La oferta debe viajar cifrada");
  await paste(guest, offer);
  await status(guest, "Oferta sintética recibida");
  await click(guest, "Cifrar y mostrar descripción sintética");
  await status(guest, "Respuesta sintética cifrada");
  const answer = await output(guest);
  assert.ok(!/198\.51\.100\.1|candidate/.test(answer), "La respuesta debe viajar cifrada");
  await paste(host, answer);
  await status(host, "Respuesta sintética recibida");
  await click(guest, "Retirar consentimiento");
  await status(guest, "HTTPS de respaldo");
  assert.equal(await output(guest), "");
  assert.equal(await guest.getByLabel("Texto recibido").isDisabled(), true);
  await checkStorage();
});

test("Chromium vuelve al estado HTTPS tras perder consentimiento o vencer sin tráfico", async (t) => {
  const { host, guest, checkStorage } = await openBoth(t);
  const [hostCode, guestCode] = await pair(host, guest);
  const [hostProof] = await Promise.all([confirm(host, guestCode), confirm(guest, hostCode)]);
  await click(guest, "Retirar consentimiento");
  await status(guest, "HTTPS de respaldo");
  assert.equal(await output(guest), "");
  assert.equal(await guest.getByLabel("Texto recibido").isDisabled(), true);
  assert.ok(hostProof);
  await host.clock.fastForward(31_000);
  assert.equal(await output(host), "");
  await host.clock.fastForward(150_000);
  await status(host, "HTTPS de respaldo");
  assert.equal(await output(host), "");
  await checkStorage();
});
