"use strict";

const { Miniflare, Log, LogLevel } = require("miniflare");
const { readFile, readdir } = require("node:fs/promises");
const path = require("node:path");

const sitesChromiumArgs = [
  "--ignore-certificate-errors" // This browser only visits the local Miniflare Worker.
];

async function openRuntime({ dual = false, https = false } = {}) {
  const root = path.resolve(__dirname, "../..");
  const output = path.join(root, "dist");
  const manifest = JSON.parse(await readFile(path.join(output, ".openai/hosting.json"), "utf8"));
  const binding = manifest.d1;
  const options = {
    modules: true,
    scriptPath: path.join(output, "server/index.js"),
    compatibilityDate: "2026-07-01",
    d1Databases: { [binding]: "carrera-tests" }
  };
  const mf = new Miniflare({
    host: "127.0.0.1",
    https,
    log: new Log(LogLevel.NONE),
    workers: [{ ...options, name: "first" }, ...(dual ? [{ ...options, name: "second" }] : [])]
  });
  try {
    const db = await mf.getD1Database(binding, "first");
    const migrations = path.join(root, "drizzle");
    for (const file of (await readdir(migrations)).filter((name) => name.endsWith(".sql")).sort()) {
      const migration = await readFile(path.join(migrations, file), "utf8");
      await db.batch(migration.split("--> statement-breakpoint").map((part) => db.prepare(part.trim())));
    }
    const base = (await mf.ready).origin + "/";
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

module.exports = { openRuntime, sitesChromiumArgs };
