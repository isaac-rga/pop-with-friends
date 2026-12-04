"use strict";

const { Miniflare, Log, LogLevel } = require("miniflare");
const { readFile, readdir } = require("node:fs/promises");
const path = require("node:path");

async function openRuntime({ dual = false } = {}) {
  const root = path.resolve(__dirname, "../..");
  const output = path.join(root, "dist");
  const manifest = JSON.parse(await readFile(path.join(output, ".openai/hosting.json"), "utf8"));
  const binding = manifest.d1.binding;
  const options = {
    modules: true,
    scriptPath: path.join(output, "server/index.js"),
    compatibilityDate: "2026-07-01",
    d1Databases: { [binding]: "carrera-tests" }
  };
  const mf = new Miniflare({
    host: "127.0.0.1",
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
    return { mf, db, base, close: () => mf.dispose() };
  } catch (error) {
    await mf.dispose();
    throw error;
  }
}

module.exports = { openRuntime };
