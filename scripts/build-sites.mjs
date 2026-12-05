import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { posix } from "node:path";
import { gzipSync } from "node:zlib";
import { GHOST_FRAMES, GHOST_ROOMS } from "../shared/level-one-art.mjs";

const root = new URL("../", import.meta.url);
const localTemplate = new URL("sites/hosting.example.json", root);
const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== "--manifest")) {
  throw new Error("Uso: node scripts/build-sites.mjs [--manifest RUTA_PRIVADA]");
}
const manifest = JSON.parse(await readFile(args[1] || localTemplate, "utf8"));
if (args[1] && (typeof manifest.project_id !== "string" || !manifest.project_id.trim())) {
  throw new Error("El manifiesto de empaquetado necesita el project_id del Site existente.");
}
delete manifest.static;
const bindingName = (entry) => typeof entry === "string" ? entry : entry?.binding;
const validBinding = (name) => typeof name === "string" && /^[A-Za-z_][A-Za-z0-9_]*$/.test(name);
manifest.d1 = bindingName(manifest.d1 ?? "DB");
if (!validBinding(manifest.d1)) {
  throw new Error("La declaración D1 requiere un nombre de binding válido.");
}
if (!bindingName(manifest.r2)) {
  delete manifest.r2;
}

const mime = new Map(Object.entries({
  html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  json: "application/json", webmanifest: "application/manifest+json", png: "image/png", svg: "image/svg+xml",
  mp3: "audio/mpeg", fnt: "application/xml"
}));

async function walk(directory) {
  const entries = await readdir(new URL(directory + "/", root), { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = posix.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...await walk(path));
    } else if (entry.isFile() && mime.has(path.split(".").pop())) {
      files.push(path);
    }
  }
  return files;
}

// The Sites Worker ESM starter uploads a single JS module. Include runtime
// files in it rather than relying on an unverified asset-service binding.
const files = [
  "index.html", "carrera.html", "jugar.html", "planning/index.html", "site.webmanifest",
  ...await walk("assets"), "lib/phaser.min.js", ...await walk("src")
].sort();
const assets = {};
for (const file of files) {
  const raw = await readFile(new URL(file, root));
  const gzip = gzipSync(raw);
  const compressed = gzip.length < raw.length;
  assets["/" + file] = [mime.get(file.split(".").pop()), (compressed ? gzip : raw).toString("base64"), compressed];
}

async function source(file, imports = []) {
  let code = await readFile(new URL(file, root), "utf8");
  for (const statement of imports) {
    if (!code.includes(statement)) {
      throw new Error("El build no reconoce una importación de " + file);
    }
    code = code.replace(statement, "");
  }
  if (/^import\s/m.test(code)) {
    throw new Error("Importación sin resolver en " + file);
  }
  return code;
}

const worker = [
  // workerd interprets named exports as entry points and rejects scalar constants.
  (await source("assets/carrera/race-time.mjs")).replace(/^export (?=const )/gm, ""),
  (await source("assets/carrera/ghost-sample.mjs")).replace(/^export (?=function )/gm, ""),
  `const GHOST_FRAMES = new Set(${JSON.stringify([...GHOST_FRAMES])});`,
  `const GHOST_ROOMS = new Set(${JSON.stringify([...GHOST_ROOMS])});`,
  await source("shared/rooms.mjs", [
    'import { GHOST_FRESH_MS, RACE_LIMIT_MS, RACE_SIGNAL_MS, roundMarkToTenths } from "../assets/carrera/race-time.mjs";',
    'import { advancesGhostSample, validGhostSample } from "../assets/carrera/ghost-sample.mjs";',
    'import { GHOST_FRAMES, GHOST_ROOMS } from "./level-one-art.mjs";'
  ]),
  await source("sites/direct-state.mjs", [
    'import { RACE_LIMIT_MS } from "../assets/carrera/race-time.mjs";',
    'import { RoomError, raceConnectionExpiresAt, randomToken } from "../shared/rooms.mjs";'
  ]),
  await source("sites/rtc-authority.mjs", [
    'import { RoomError } from "../shared/rooms.mjs";',
    'import { directResponse } from "./direct-state.mjs";'
  ]),
  await source("sites/wss-authority.mjs", [
    'import { RoomError, raceConnectionExpiresAt } from "../shared/rooms.mjs";',
    'import { RACE_LIMIT_MS } from "../assets/carrera/race-time.mjs";'
  ]),
  await source("sites/d1-rooms.mjs", [
    'import { Rooms, RoomError, randomToken } from "../shared/rooms.mjs";',
    'import { reconcileDirect, transitionDirect } from "./direct-state.mjs";',
    'import { wssClaims } from "./wss-authority.mjs";'
  ]),
  `const roomsBinding = ${JSON.stringify(manifest.d1)};`,
  `const assets = ${JSON.stringify(assets)};`,
  await source("sites/worker.mjs", [
    'import { RoomError } from "../shared/rooms.mjs";',
    'import { D1Rooms } from "./d1-rooms.mjs";',
    'import { RtcAuthority } from "./rtc-authority.mjs";',
    'import { WssAuthority } from "./wss-authority.mjs";',
    'import { assets, roomsBinding } from "./build-inputs.mjs";'
  ])
].join("\n");

const dist = new URL("dist/", root);
await rm(dist, { recursive: true, force: true });
await mkdir(new URL("server/", dist), { recursive: true });
await mkdir(new URL(".openai/", dist));
await writeFile(new URL("server/index.js", dist), worker);
await writeFile(new URL(".openai/hosting.json", dist), JSON.stringify(manifest, null, 2) + "\n");
console.log(JSON.stringify({ files: files.length, workerBytes: Buffer.byteLength(worker), gzipBytes: gzipSync(worker).length, deployIdentityIncluded: Boolean(args[1]) }));
