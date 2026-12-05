"use strict";

const assert = require("node:assert/strict");
const { generateKeyPairSync } = require("node:crypto");
const { createServer } = require("node:net");
const path = require("node:path");
const { test } = require("node:test");
const { chromium } = require("playwright");
const { openRuntime, sitesChromiumArgs, trialConfiguration } = require("./support/sites-runtime.cjs");
const { spawnAtLevelOneExit, climbLevelOneExit } = require("./support/prince-level-one.cjs");
const relayConfig = require("../cloudflare-relay/wrangler.json");

const transport = (page, label) => page.locator("#ghost-transport-mode").and(page.getByText(label, { exact: true }));

async function loopbackPort() {
  const socket = createServer();
  try {
    return await new Promise((resolve, reject) => {
      socket.once("error", reject);
      socket.listen(0, "127.0.0.1", () => resolve(socket.address().port));
    });
  } finally {
    await new Promise((resolve) => socket.close(resolve));
  }
}

async function fixture(t, mode) {
  const port = await loopbackPort();
  const siteOrigin = `https://127.0.0.1:${port}`;
  const relayOrigin = `https://relay.test:${port}`;
  const endpoint = `wss://relay.test:${port}/signal`;
  const keys = generateKeyPairSync("ed25519");
  const { host: hostInvitation, guest: guestInvitation, bindings } = trialConfiguration();
  const invitations = { host: hostInvitation, guest: guestInvitation };
  const wk = {
    name: "relay", modules: true,
    scriptPath: path.resolve(__dirname, "../cloudflare-relay", relayConfig.main),
    compatibilityDate: relayConfig.compatibility_date,
    bindings: {
      ALLOWED_ORIGIN: siteOrigin,
      AUTHORITY_PUBLIC_KEY: keys.publicKey.export({ type: "spki", format: "der" }).toString("base64url")
    },
    durableObjects: { ATTEMPTS: { className: "SignalingAttempt", useSQLite: true } }
  };
  const runtime = await openRuntime({
    port, https: true,
    bindings: {
      ...bindings,
      CARRERA_RTC_RELAY_ORIGIN: relayOrigin,
      CARRERA_RTC_SIGNING_KEY: keys.privateKey.export({ type: "pkcs8", format: "der" }).toString("base64url")
    },
    outboundService: "relay-front",
    extraWorkers: [wk, {
      name: "relay-front", routes: ["relay.test/*"], modules: true, serviceBindings: { RELAY: "relay" },
      script: `export default { async fetch(request, env) {
        const url = new URL(request.url);
        if (url.origin !== "${relayOrigin}" || url.search || !["/arm", "/revoke", "/signal"].includes(url.pathname)) {
          return new Response(null, { status: 400 });
        }
        if ("${mode}" === "revocation" && url.pathname === "/revoke") return new Response(null, { status: 503 });
        const result = await env.RELAY.fetch(request);
        if ("${mode}" !== "substitution" || !result.webSocket) return result;
        const upstream = result.webSocket;
        const [client, proxy] = Object.values(new WebSocketPair());
        upstream.accept();
        proxy.accept();
        proxy.addEventListener("message", ({ data }) => upstream.send(data));
        upstream.addEventListener("message", ({ data }) => {
          const frame = JSON.parse(data);
          if (frame.type === "offer") frame.publicKey = "key-from-relay";
          proxy.send(JSON.stringify(frame));
        });
        upstream.addEventListener("close", ({ code, reason }) => proxy.close(code, reason));
        proxy.addEventListener("close", () => upstream.close());
        return new Response(null, { status: 101, webSocket: client, headers: result.headers });
      } };`
    }]
  });
  t.after(() => runtime.close());
  assert.equal(new URL(runtime.base).origin, siteOrigin);
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
    args: [...sitesChromiumArgs, "--host-resolver-rules=MAP relay.test 127.0.0.1", "--no-proxy-server"]
  });
  t.after(() => browser.close());
  const stats = { sockets: [], envelopes: [], directPaths: [], noStore: [], console: [], errors: [], offsite: [] };
  const contexts = await Promise.all(["host", "guest"].map(() => browser.newContext({ ignoreHTTPSErrors: true })));
  const pages = await Promise.all(contexts.map((context) => context.newPage()));
  for (const [index, page] of pages.entries()) {
    await page.exposeBinding("deliverLocalChannel", async (_source, kind, data) => {
      if (mode === "revocation" && kind === "close") return;
      await pages[1 - index].evaluate(([event, payload]) => rtcFixture.deliver(event, payload), [kind, data]);
    });
    await page.addInitScript(({ native }) => {
      const fixture = window.rtcFixture = { config: [], remoteDescriptions: 0, invalidFrames: [], channels: [] };
      function instrument(channel) {
        fixture.channels.push(channel);
        const send = channel.send.bind(channel);
        channel.send = (data) => {
          if (fixture.offCamera) {
            const message = JSON.parse(data);
            if (message.sample.pose) message.sample.pose.x = 640;
            data = JSON.stringify(message);
          }
          if (fixture.rejectPoses) {
            const message = JSON.parse(data);
            const choice = fixture.invalidFrames.length % 3;
            if (choice === 0) message.room = "z".repeat(22);
            if (choice === 1) message.attemptId = "z".repeat(22);
            if (choice === 2 && message.sample.pose) message.sample.pose.room = 999999;
            fixture.invalidFrames.push(choice);
            data = JSON.stringify(message);
          }
          send(data);
        };
      }

      const NativePeer = window.RTCPeerConnection;
      if (native) {
        window.RTCPeerConnection = class extends NativePeer {
          constructor(config) {
            fixture.config.push(config);
            // Reproduce an empty ICE result independently of the host's policy.
            super({ ...config, iceServers: [], iceTransportPolicy: "relay" });
          }
        };
        return;
      }

      class LocalChannel extends EventTarget {
        constructor(label, options) {
          super();
          Object.assign(this, { label, ...options, readyState: "connecting", bufferedAmount: 0 });
          instrument(this);
        }
        open() {
          this.readyState = "open";
          this.dispatchEvent(new Event("open"));
        }
        send(data) {
          void window.deliverLocalChannel("message", data).catch(() => {});
        }
        close(notify = true) {
          if (this.readyState === "closed") return;
          this.readyState = "closed";
          this.dispatchEvent(new Event("close"));
          if (notify) void window.deliverLocalChannel("close").catch(() => {});
        }
      }

      fixture.deliver = (kind, data) => {
        const channel = fixture.channels[0];
        if (kind === "close") channel?.close(false);
        else if (channel?.readyState === "open") channel.dispatchEvent(new MessageEvent("message", { data }));
      };

      // The Chromium application still generates and authenticates its real keys
      // and runs HTTPS/WSS signaling. Replace only the ICE/DataChannel adapter.
      const sdp = "v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=candidate:1 1 udp 1 192.0.2.1 9 typ host\r\n";
      window.RTCPeerConnection = class extends EventTarget {
        constructor(config) {
          super();
          fixture.config.push(config);
        }
        createDataChannel(label, options) {
          return new LocalChannel(label, options);
        }
        async createOffer() {
          return { type: "offer", sdp };
        }
        async createAnswer() {
          return { type: "answer", sdp };
        }
        async setLocalDescription(description) {
          this.localDescription = description;
          this.iceGatheringState = "complete";
          if (description.type === "answer") fixture.channels[0].open();
        }
        async setRemoteDescription({ type, sdp: received }) {
          if (received !== sdp) throw new Error("SDP fixture mismatch");
          ++fixture.remoteDescriptions;
          if (type === "offer") {
            const event = new Event("datachannel");
            event.channel = this.createDataChannel("carrera-ghost", { ordered: false, maxRetransmits: 0 });
            this.dispatchEvent(event);
          } else {
            fixture.channels[0].open();
          }
        }
        close() {
          fixture.channels[0]?.close();
        }
      };
    }, { native: mode === "blocked-ice" });
    await page.route((url) => url.origin !== siteOrigin, async (route) => {
      stats.offsite.push(true);
      await route.abort();
    });
    page.on("websocket", (socket) => {
      stats.sockets.push(socket.url() === endpoint);
      socket.on("framesent", ({ payload }) => stats.envelopes.push(payload));
    });
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.pathname.startsWith("/api/carrera/room/direct/")) stats.directPaths.push({ index, path: url.pathname, search: !!url.search });
    });
    page.on("response", (response) => {
      if (new URL(response.url()).pathname.startsWith("/api/carrera/room/direct/")) {
        stats.noStore.push(response.headers()["cache-control"]?.includes("no-store"));
      }
    });
    page.on("console", (message) => {
      // Keep only a Boolean. Browser diagnostics can contain certificate or asset information.
      if (/v=0|a=candidate|typ (host|srflx|relay)|cap\.[\w-]+/.test(message.text())) stats.console.push(true);
    });
    page.on("pageerror", () => stats.errors.push(true));
    await spawnAtLevelOneExit(page);
  }
  const [host, guest] = pages;
  const labels = { host: "Anfitrión local", guest: "Invitado local" };
  async function enter(role, page) {
    try {
      await page.goto(runtime.base + `carrera.html#trial=${role}.${invitations[role]}`);
      await page.locator("#trial-ip-note").waitFor();
      assert.match(await page.locator("#trial-ip-note").textContent(), /dirección IP/);
      await page.getByLabel("Tu nombre").fill(labels[role]);
      await page.locator("#submit").click();
      await page.getByRole("list", { name: "Jugadores" }).getByText(labels[role]).waitFor();
      assert.equal(page.url(), runtime.base + "carrera.html");
    } catch (error) {
      for (const invitation of Object.values(invitations)) {
        error.message = error.message.replaceAll(invitation, "[invitación omitida]");
        error.stack = error.stack?.replaceAll(invitation, "[invitación omitida]");
      }
      throw error;
    }
  }
  async function noIce() {
    assert.equal(stats.directPaths.length, 0);
    assert.equal(stats.sockets.length, 0);
    for (const page of pages) assert.equal(await page.evaluate(() => rtcFixture.config.length), 0);
  }
  async function race({ beforeReady } = {}) {
    // No room or authenticated seats yet, even on the public Carrera page.
    await host.goto(runtime.base + "carrera.html");
    assert(await host.locator("#trial-ip-note").isHidden());
    await guest.goto(runtime.base + "carrera.html#trial=guest." + "x".repeat(32));
    await guest.getByLabel("Tu nombre").fill("Invitación inválida");
    await guest.locator("#submit").click();
    await guest.getByRole("alert").getByText("Enlace de invitación no válido.").waitFor();
    await noIce();
    await enter("host", host);
    await noIce();
    await enter("guest", guest);
    const ready = (page) => page.getByRole("button", { name: "Listo", exact: true });
    for (const page of pages) await page.waitForFunction(() => !document.getElementById("ready").disabled);
    await noIce();
    await beforeReady?.();
    await Promise.all(pages.map((page) => ready(page).click()));
    await Promise.all(pages.map((page) => page.getByText("Nivel 1 en marcha", { exact: true }).waitFor()));
  }
  async function assertDrawn() {
    try {
      for (const page of pages) {
        await transport(page, "WebRTC directo").waitFor({ timeout: 12000 });
        await page.frameLocator("[data-carrera-level]").locator("canvas").waitFor();
        assert(await page.evaluate(() => {
          const { Phaser } = document.querySelector("[data-carrera-level]").contentWindow;
          return Phaser.GAMES[0].world.children.some(({ name, visible, inCamera }) => name === "Carrera Ghost" && visible && inCamera);
        }));
      }
    } catch (error) {
      const diagnostic = await Promise.all(pages.map((page) => page.evaluate(() => ({
        mode: document.querySelector("#ghost-transport-mode").textContent,
        peers: rtcFixture.config.length,
        descriptions: rtcFixture.remoteDescriptions,
        channels: rtcFixture.channels.map(({ readyState }) => readyState)
      }))));
      throw new Error("No se dibujó el Ghost directo. " + JSON.stringify({
        diagnostic, sockets: stats.sockets, frames: stats.envelopes.map((frame) => JSON.parse(frame).type),
        actions: stats.directPaths.map(({ index, path }) => [index, path.split("/").at(-1)])
      }), { cause: error });
    }
  }
  async function fallback() {
    await Promise.all(pages.map((page) => transport(page, "HTTPS de respaldo").waitFor({ timeout: 7000 })));
  }
  return { runtime, browser, host, guest, pages, stats, race, assertDrawn, fallback };
}

async function finishBoth(pages) {
  for (const page of pages) {
    const iframe = await page.locator("[data-carrera-level]").elementHandle();
    assert.equal((await climbLevelOneExit(page, await iframe.contentFrame())).at(-1).number, 1);
  }
  const results = await Promise.all(pages.map(async (page) => {
    await page.getByRole("heading", { name: "Resultado de Carrera" }).waitFor({ timeout: 6000 });
    return page.getByRole("list", { name: "Marcas y desenlaces" }).innerText();
  }));
  assert.equal(results[0], results[1]);
  assert.equal((results[0].match(/\d{2}:\d{2},\d/g) || []).length, 2);
}

test("the invitation automatically draws both Ghosts, and revocation preserves the real finish", { timeout: 45000 }, async (t) => {
  const { runtime, host, guest, pages, stats, race, assertDrawn, fallback } = await fixture(t, "revocation");
  await race();
  await assertDrawn();
  const clocks = await Promise.all(pages.map((page) => page.getByRole("timer").textContent()));
  const revokedStatus = guest.waitForResponse(async (response) =>
    response.url().endsWith("/room/direct/status") && response.ok() && (await response.json()).state === "closed");
  const httpsGhost = guest.waitForRequest((request) => request.url().endsWith("/room/ghost") && request.postDataJSON().sample);
  await host.getByRole("button", { name: "Usar solo HTTPS" }).click();
  await fallback();
  await revokedStatus;
  await httpsGhost;
  for (const [index, page] of pages.entries()) {
    await page.waitForFunction((previous) => document.querySelector("#race-clock").textContent !== previous, clocks[index]);
    const state = await page.evaluate(async () => ({
      keys: Object.keys(sessionStorage), stored: Object.keys(localStorage), caches: await caches.keys(),
      databases: (await indexedDB.databases()).map(({ name }) => name),
      config: rtcFixture.config
    }));
    assert.deepEqual(state.keys, ["pop-carrera-trial-resume:" + (index === 0 ? "host" : "guest")]);
    assert.deepEqual([state.stored, state.caches, state.databases], [[], [], []]);
    assert.deepEqual(state.config, [{ iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }] }]);
  }
  await finishBoth(pages);
  const wire = stats.envelopes.map((frame) => JSON.parse(frame));
  assert.deepEqual(wire.map(({ type }) => type).sort(), ["answer", "offer", "received", "received"]);
  for (const frame of wire.filter(({ ciphertext }) => ciphertext)) {
    assert.deepEqual(Object.keys(frame).sort(), ["ciphertext", "type"]);
    assert(/^[A-Za-z0-9_-]+$/.test(frame.ciphertext));
  }
  const history = JSON.stringify((await runtime.db.prepare("SELECT state FROM carrera_rooms").all()).results);
  assert(!/a=candidate|webrtc-datachannel|publicKey/.test(history) && wire.every(({ ciphertext }) => !ciphertext || !history.includes(ciphertext)));
  assert.deepEqual(stats.sockets, [true, true]);
  assert(stats.noStore.length && stats.noStore.every(Boolean));
  assert(stats.directPaths.every(({ search }) => !search));
  assert.deepEqual([stats.offsite, stats.errors, stats.console], [[], [], []]);
});

test("a relay-supplied replacement key fails closed and does not stop Carrera", { timeout: 34000 }, async (t) => {
  const { pages, stats, race, fallback } = await fixture(t, "substitution");
  await race();
  await Promise.all(pages.map((page) => page.waitForFunction(() => rtcFixture.config.length === 1)));
  await fallback();
  assert.equal(await pages[1].evaluate(() => rtcFixture.remoteDescriptions), 0);
  assert(stats.envelopes.some((frame) => JSON.parse(frame).type === "offer"));
  for (const page of pages) assert(await page.getByRole("timer").isVisible());
  await finishBoth(pages);
});

test("invalid room, old attempt and invalid Habitación cannot refresh the direct Ghost", { timeout: 34000 }, async (t) => {
  const { host, guest, race, assertDrawn, fallback } = await fixture(t, "loss");
  await race();
  await assertDrawn();
  await host.evaluate(() => { rtcFixture.offCamera = true; });
  await transport(guest, "Canal WebRTC abierto, sin pose visible").waitFor();
  assert(await transport(guest, "WebRTC directo").isHidden());
  await host.evaluate(() => { rtcFixture.offCamera = false; });
  await assertDrawn();
  await host.evaluate(() => { rtcFixture.rejectPoses = true; });
  await fallback();
  assert.deepEqual(await host.evaluate(() => [...new Set(rtcFixture.invalidFrames)]), [0, 1, 2]);
  assert(await guest.getByRole("timer").isVisible());
});

test("a lost opt-out before Listo survives recovery and prevents ICE on both seats", { timeout: 30000 }, async (t) => {
  const { host, pages, stats, race, fallback } = await fixture(t, "opt-out");
  await race({ beforeReady: async () => {
    const optOutRoute = "**/api/carrera/room/direct/opt-out";
    await host.route(optOutRoute, (route) => route.abort(), { times: 1 });
    const lost = host.waitForEvent("requestfailed", (request) => request.url().endsWith("/room/direct/opt-out"));
    await host.getByRole("button", { name: "Usar solo HTTPS" }).click();
    await lost;
    assert(await host.locator("#ghost-transport-status").evaluate((status) => status === document.activeElement));
    const retried = host.waitForResponse((response) => response.url().endsWith("/room/direct/opt-out"));
    await host.reload();
    assert.equal((await retried).status(), 200);
    await host.waitForFunction(() => !document.getElementById("ready").disabled);
  } });
  await fallback();
  assert.deepEqual(stats.sockets, []);
  for (const page of pages) assert.equal(await page.evaluate(() => rtcFixture.config.length), 0);
});


test("an empty native ICE result preserves HTTPS with no transmitted offer", { timeout: 30000 }, async (t) => {
  const { pages, stats, race, fallback } = await fixture(t, "blocked-ice");
  await race();
  await Promise.all(pages.map((page) => page.waitForFunction(() => rtcFixture.config.length === 1)));
  await fallback();
  assert.deepEqual(stats.envelopes, []);
  assert.deepEqual(stats.sockets, [true, true]);
  for (const page of pages) assert(await page.getByRole("timer").isVisible());
});

test("loss of page visibility closes an open channel and preserves the HTTPS heartbeat", { timeout: 34000 }, async (t) => {
  const { host, guest, race, assertDrawn, fallback } = await fixture(t, "hidden");
  await race();
  await assertDrawn();
  const nextHeartbeat = host.waitForRequest((request) => request.url().endsWith("/api/carrera/room"));
  await host.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await fallback();
  await nextHeartbeat;
  await host.evaluate(() => {
    delete document.visibilityState;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  assert.equal(await guest.evaluate(() => rtcFixture.channels[0].readyState), "closed");
  assert.equal(await host.evaluate(() => rtcFixture.config.length), 1);
});

test("an authority timeout after signaling returns both seats to HTTPS", { timeout: 34000 }, async (t) => {
  const { guest, pages, race, assertDrawn, fallback } = await fixture(t, "timeout");
  await race();
  await assertDrawn();
  const status = "**/api/carrera/room/direct/status";
  await guest.route(status, async (route) => {
    // Leave the request open past the browser's deadline.
    await new Promise((resolve) => setTimeout(resolve, 1600));
    await route.abort().catch(() => {});
  }, { times: 1 });
  const aborted = await guest.waitForEvent("requestfailed", (request) => request.url().endsWith("/room/direct/status"));
  assert.match(aborted.failure().errorText, /ERR_ABORTED/);
  await fallback();
  for (const page of pages) assert(await page.getByRole("timer").isVisible());
});
