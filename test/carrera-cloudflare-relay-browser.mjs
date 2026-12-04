import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { test } from "node:test";
import { protocol, runtime, scope, seatCapability } from "./support/cloudflare-relay.cjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");
const { Miniflare, Log, LogLevel } = require("miniflare");
const { sitesChromiumArgs } = require("./support/sites-runtime.cjs");
async function browserSeats(t) {
  const site = new Miniflare({
    host: "127.0.0.1", https: true, cf: false, log: new Log(LogLevel.NONE), modules: true,
    script: `let sequence = 0;
      export default { fetch(request) {
        const headers = { 'cache-control': 'no-store' };
        const path = new URL(request.url).pathname;
        if (path === '/https-state') return Response.json({ sequence: ++sequence }, { headers });
        if (path === '/fixture') return new Response('<!doctype html><title>Local signaling fixture</title>', {
          headers: { ...headers, 'content-type': 'text/html' }
        });
        return new Response(null, { status: 404, headers });
      } };`
  });
  t.after(() => site.dispose());
  const origin = (await site.ready).origin;
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium", args: sitesChromiumArgs });
  t.after(() => browser.close());
  const seats = await Promise.all(["host", "guest"].map(async (role) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    const socketUrls = [];
    const handshakeStatuses = [];
    const network = await context.newCDPSession(page);
    await network.send("Network.enable");
    network.on("Network.webSocketHandshakeResponseReceived", ({ response }) => handshakeStatuses.push(response.status));
    network.on("Network.webSocketFrameError", ({ errorMessage }) => {
      const status = /Unexpected response code: (\d+)/i.exec(errorMessage)?.[1];
      if (status) handshakeStatuses.push(Number(status));
    });
    page.on("websocket", (socket) => socketUrls.push(socket.url()));
    await page.goto(`${origin}/fixture`);
    return { page, role, socketUrls, handshakeStatuses };
  }));
  return { seats, origin };
}

async function start({ page, role }, { endpoint, token, context, keys }) {
  await page.evaluate(async ({ endpoint, token, context, keys, protocol, role }) => {
    async function httpsSample() {
      const response = await fetch("/https-state", { cache: "no-store" });
      if (!response.ok) throw new Error("HTTPS fixture failed");
      return (await response.json()).sequence;
    }
    const state = { firstSample: await httpsSample(), phase: "waiting", received: false, wireBytes: 0 };
    const encoder = new TextEncoder();
    const text = (type) => `synthetic:${type}:`.padEnd(6144, "x");
    const aad = (type) => encoder.encode(JSON.stringify(["fixture-v1", context, type]));
    let cryptoKeys = Object.fromEntries(await Promise.all(Object.entries(keys).map(async ([type, key]) =>
      [type, await crypto.subtle.importKey("raw", new Uint8Array(key), "AES-GCM", false, ["encrypt", "decrypt"])])));
    const socket = new WebSocket(endpoint, [protocol, `cap.${token}`]);
    const timeout = setTimeout(() => void finish("fallback", "timeout"), 6000);
    let terminal = false;
    async function finish(phase, cause) {
      if (terminal) return;
      terminal = true;
      clearTimeout(timeout);
      cryptoKeys = undefined;
      if (socket.readyState < WebSocket.CLOSING) socket.close();
      if (phase === "fallback") state.fallbackSample = await httpsSample();
      state.cause = cause;
      state.phase = phase;
    }
    socket.addEventListener("error", () => void finish("fallback", "socket error"));
    socket.addEventListener("close", ({ code, reason }) => {
      void finish(code === 1000 && reason === "complete" ? "signaled" : "fallback", code);
    });
    socket.addEventListener("message", async ({ data }) => {
      const frame = JSON.parse(data);
      if (frame.type === "ready") {
        state.phase = "ready";
        return;
      }
      const peerType = role === "host" ? "answer" : "offer";
      if (!cryptoKeys || frame.type !== peerType) return finish("fallback", "unexpected frame");
      try {
        const bytes = Uint8Array.from(atob(frame.ciphertext.replaceAll("-", "+").replaceAll("_", "/")), (value) => value.charCodeAt(0));
        const plain = await crypto.subtle.decrypt({
          name: "AES-GCM", iv: bytes.slice(0, 12), additionalData: aad(peerType)
        }, cryptoKeys[peerType], bytes.slice(12));
        if (!cryptoKeys) return;
        state.received = new TextDecoder().decode(plain) === text(peerType);
        if (!state.received) return finish("fallback", "unexpected contents");
        socket.send(JSON.stringify({ type: "received" }));
      } catch {
        await finish("fallback", "decrypt error");
      }
    });
    window.signalFixture = {
      state,
      async send() {
        const type = role === "host" ? "offer" : "answer";
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const cipher = new Uint8Array(await crypto.subtle.encrypt(
          { name: "AES-GCM", iv, additionalData: aad(type) }, cryptoKeys[type], encoder.encode(text(type))
        ));
        if (!cryptoKeys) return;
        const ciphertext = btoa(String.fromCharCode(...iv, ...cipher)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
        const frame = JSON.stringify({ type, ciphertext });
        state.wireBytes = encoder.encode(frame).length;
        socket.send(frame);
      }
    };
  }, { endpoint, token, context, keys, protocol, role });
}

async function openPair(relay, seats, context) {
  const arm = await relay.control("arm", context);
  assert.equal(arm.status, 201);
  const { epoch } = await arm.json();
  const endpoint = relay.base.replace("https:", "wss:") + "/signal";
  const keys = { offer: Array.from(randomBytes(32)), answer: Array.from(randomBytes(32)) };
  await Promise.all(seats.map((seat) => start(seat, { endpoint, token: seatCapability(context, epoch, seat.role), context, keys })));
  await Promise.all(seats.map(({ page }) => page.waitForFunction(() => window.signalFixture.state.phase === "ready", null, { timeout: 3000 })));
  return endpoint;
}

async function statesAt(seats, phase) {
  return Promise.all(seats.map(async ({ page }) => {
    await page.waitForFunction((phase) => window.signalFixture.state.phase === phase, phase, { timeout: 7000 });
    return page.evaluate(() => window.signalFixture.state);
  }));
}

test("two Chromium contexts encrypt and decrypt both directions through the real WSS relay", { timeout: 20_000 }, async (t) => {
  const { seats, origin } = await browserSeats(t);
  const relay = await runtime({ origin });
  t.after(relay.close);
  const endpoint = await openPair(relay, seats, scope());
  const [host, guest] = seats;
  await host.page.evaluate(() => window.signalFixture.send());
  await guest.page.waitForFunction(() => window.signalFixture.state.received, null, { timeout: 3000 });
  await guest.page.evaluate(() => window.signalFixture.send());
  for (const state of await statesAt(seats, "signaled")) {
    assert.equal(state.received, true);
    assert(state.wireBytes > 8192 && state.wireBytes < 12 * 1024);
    assert.equal(state.cause, 1000);
    assert.equal(state.fallbackSample, undefined);
  }
  for (const { socketUrls, handshakeStatuses } of seats) {
    assert.deepEqual(socketUrls, [endpoint]);
    assert.deepEqual(handshakeStatuses, [101]);
  }
});

test("both browser contexts simulate HTTPS fallback on authoritative revocation", { timeout: 20_000 }, async (t) => {
  const { seats, origin } = await browserSeats(t);
  const relay = await runtime({ origin });
  t.after(relay.close);
  const context = scope();
  const endpoint = await openPair(relay, seats, context);
  assert.equal((await relay.control("revoke", context)).status, 204);
  for (const state of await statesAt(seats, "fallback")) {
    assert.equal(state.cause, 4003);
    assert(state.fallbackSample > state.firstSample);
  }
  for (const { socketUrls } of seats) assert.deepEqual(socketUrls, [endpoint]);
});

test("both browser contexts keep HTTPS on simulated provider quota exhaustion", { timeout: 20_000 }, async (t) => {
  const provider = new Miniflare({
    host: "127.0.0.1", https: true, cf: false, log: new Log(LogLevel.NONE), modules: true,
    script: "export default { fetch: () => new Response(null, { status: 429 }) };"
  });
  t.after(() => provider.dispose());
  const endpoint = (await provider.ready).origin.replace("https:", "wss:") + "/signal";
  const { seats } = await browserSeats(t);
  const context = scope();
  const keys = { offer: Array.from(randomBytes(32)), answer: Array.from(randomBytes(32)) };
  await Promise.all(seats.map((seat) => start(seat, { endpoint, token: "synthetic", context, keys })));
  for (const state of await statesAt(seats, "fallback")) {
    assert.equal(state.cause, "socket error");
    assert(state.fallbackSample > state.firstSample);
  }
  for (const { socketUrls, handshakeStatuses } of seats) {
    assert.deepEqual(socketUrls, [endpoint]);
    assert.deepEqual(handshakeStatuses, [429]);
  }
});
