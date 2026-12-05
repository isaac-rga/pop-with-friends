"use strict";

const { Miniflare, Log, LogLevel } = require("miniflare");
const { createHash, randomBytes } = require("node:crypto");
const { readFile, readdir } = require("node:fs/promises");
const path = require("node:path");

const sitesChromiumArgs = [
  "--ignore-certificate-errors" // This browser only visits the local Miniflare Worker.
];

async function openRuntime({ dual = false, https = false, beforeTrialMigration,
  bindings, additionalBindings = {}, outboundService, port, extraWorkers = [] } = {}) {
  const root = path.resolve(__dirname, "../..");
  const output = path.join(root, "dist");
  const manifest = JSON.parse(await readFile(path.join(output, ".openai/hosting.json"), "utf8"));
  const binding = manifest.d1;
  const options = {
    modules: true,
    scriptPath: path.join(output, "server/index.js"),
    compatibilityDate: "2026-07-01",
    d1Databases: { [binding]: "carrera-tests" },
    outboundService
  };
  const workerBindings = { first: bindings, ...(dual ? { second: bindings } : {}), ...additionalBindings };
  const siteWorkers = Object.entries(workerBindings).map(([name, bindings]) => ({ ...options, name, bindings }));
  const mf = new Miniflare({
    host: "127.0.0.1",
    port,
    https,
    log: new Log(LogLevel.NONE),
    workers: [...siteWorkers, ...extraWorkers]
  });
  try {
    const db = await mf.getD1Database(binding, "first");
    const base = (await mf.ready).origin + "/";
    const migrations = path.join(root, "drizzle");
    for (const file of (await readdir(migrations)).filter((name) => name.endsWith(".sql")).sort()) {
      if (file === "0002_carrera_trial_admission.sql") {
        await beforeTrialMigration?.({ mf, db, base });
      }
      const migration = await readFile(path.join(migrations, file), "utf8");
      await db.batch(migration.split("--> statement-breakpoint").map((part) => db.prepare(part.trim())));
    }
    function ageRaceStart(startedAtMs, elapsedMs) {
      // Advance the fixture's race age without changing the live heartbeats.
      return db.prepare(`
        UPDATE carrera_rooms
        SET state = json_set(state, '$.deadline', CAST(ROUND(unixepoch('subsec') * 1000) AS INTEGER) - ?),
            version = version + 1
        WHERE json_extract(state, '$.deadline') = ?
      `).bind(elapsedMs, startedAtMs).run();
    }
    return { mf, db, base, ageRaceStart, close: () => mf.dispose() };
  } catch (error) {
    await mf.dispose();
    throw error;
  }
}

function trialConfiguration(expiresAt = Date.now() + 5 * 60 * 1000) {
  const [host, guest] = Array.from({ length: 2 }, () => randomBytes(24).toString("base64url"));
  const digest = (token) => createHash("sha256").update(token).digest("hex");
  return {
    host, guest,
    bindings: {
      CARRERA_TRIAL_HOST_INVITATION_SHA256: digest(host),
      CARRERA_TRIAL_GUEST_INVITATION_SHA256: digest(guest),
      CARRERA_TRIAL_EXPIRES_AT_MS: String(expiresAt)
    }
  };
}

async function provisionTrial(db, expiresAt = Date.now() + 60000) {
  const { host, guest, bindings } = trialConfiguration(expiresAt);
  await db.prepare(`
    INSERT INTO carrera_trial_admission (slot, host_invitation, guest_invitation, expires_at)
    VALUES (1, ?, ?, ?)
  `).bind(bindings.CARRERA_TRIAL_HOST_INVITATION_SHA256, bindings.CARRERA_TRIAL_GUEST_INVITATION_SHA256, expiresAt).run();
  return { host, guest };
}

module.exports = { openRuntime, provisionTrial, sitesChromiumArgs, trialConfiguration };
