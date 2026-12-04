import { createRoomClient } from "./transport.js";
import { formatRaceTime, roundMarkToTenths } from "./race-time.mjs";

const client = createRoomClient();
const element = (id) => document.getElementById(id);
const roleNames = { host: "Anfitrión", guest: "Invitado" };
let invitation = new URLSearchParams(window.location.hash.slice(1)).get("invitation");
let lastSnapshot;
let timer;
let frame;
let role;
let prepared = false;
let failed = false;
let started = false;
let leaving = false;
let pendingReady = null;
let readinessRevision = 0;
let closed = false;
let clockDeparture;
let clockSampleMs = Infinity;
let clockRevision;
let elapsedMs = 0;
let markMs;
let markSaved = false;
let rivalOutcome;
let resultShown = false;

function showError(message) {
  element("error").textContent = message;
  element("error").hidden = false;
}

function sampleClock(room, sentAt) {
  if (room.phase === "waiting") {
    return;
  }
  const revision = room.revision ?? 0;
  if (revision !== clockRevision) {
    clockRevision = revision;
    clockSampleMs = Infinity;
  }
  // The room sampled its clock during this request. Prefer the narrowest interval.
  const duration = performance.now() - sentAt;
  if (duration < clockSampleMs) {
    clockSampleMs = duration;
    const untilDeparture = room.phase === "countdown" ? room.remainingMs : -room.elapsedMs;
    clockDeparture = sentAt + duration / 2 + untilDeparture;
  }
}

function sampleElapsedMs(now) {
  elapsedMs = Math.max(elapsedMs, now - clockDeparture);
  return elapsedMs;
}

function startClock() {
  const clock = element("race-clock");
  function paintClock(now) {
    if (markMs !== undefined || resultShown) {
      return;
    }
    const display = formatRaceTime(roundMarkToTenths(sampleElapsedMs(now)));
    if (clock.textContent !== display) {
      clock.textContent = display;
    }
    window.requestAnimationFrame(paintClock);
  }
  paintClock(performance.now());
  element("race-time").hidden = false;
}

function showMarkStatus() {
  element("race-status").textContent = rivalOutcome === "racing" ? "Esperando al rival" : "Confirmando la Marca…";
}

function finishRace() {
  if (!started || markMs !== undefined || resultShown) {
    return;
  }
  markMs = sampleElapsedMs(performance.now());
  element("race-time").hidden = true;
  element("race-mark-time").textContent = formatRaceTime(roundMarkToTenths(markMs));
  element("race-mark").hidden = false;
  showMarkStatus();
  element("race-connection").textContent = "Se perdió la conexión con la sala.";
  frame.inert = true;
  if (timer !== undefined) {
    window.clearTimeout(timer);
    refresh();
  }
}

function renderRaceResult(room) {
  const { result } = room;
  rivalOutcome = result.members.find((member) => member.role !== role).outcome;
  if (result.outcome === "pending") {
    const rival = room.members.find((member) => member.role !== role);
    element("rival-status").hidden = rival.connected;
    element("rival-outcome").hidden = rivalOutcome !== "unfinished";
    if (markMs !== undefined) {
      showMarkStatus();
    }
    return;
  }

  resultShown = true;
  frame.inert = true;
  frame.dispatchEvent(new CustomEvent("carrera:stop"));
  for (const id of ["race-status", "race-time", "race-mark", "rival-status", "rival-outcome"]) {
    element(id).hidden = true;
  }
  element("race-results").replaceChildren(...result.members.map((member) => {
    const row = document.createElement("li");
    const label = document.createElement("div");
    const name = document.createElement("span");
    name.className = "player-name";
    name.textContent = member.name;
    const seat = document.createElement("span");
    seat.className = "role";
    seat.textContent = roleNames[member.role];
    label.append(name, seat);
    const finished = member.outcome === "finished";
    const value = document.createElement(finished ? "strong" : "span");
    value.textContent = finished ? formatRaceTime(member.markTenths) : "No terminó";
    row.append(label, value);
    return row;
  }));
  const winner = result.members.find((member) => member.role === result.winnerRole);
  element("race-result").hidden = false;
  element("race-outcome").textContent = winner ? `Ganó ${winner.name} (${roleNames[winner.role]}).` :
    result.outcome === "tie" ? "Empate." : "Sin ganador.";
}

function render(room) {
  const serialized = JSON.stringify(room.members);
  if (serialized !== lastSnapshot) {
    lastSnapshot = serialized;
    renderMembers(room.members);
  }
  const self = room.members.find((member) => member.role === role);
  readinessRevision = room.revision ?? 0;
  element("ready").disabled = !prepared || !self?.loaded || self.ready || started;
  if (started) {
    renderRaceResult(room);
    return;
  }
  if (room.phase === "started" && prepared) {
    started = true;
    startClock();
    element("ready").disabled = true;
    element("room").hidden = true;
    element("race-status").hidden = false;
    element("next-room").hidden = false;
    frame.classList.remove("preloading");
    frame.removeAttribute("aria-hidden");
    frame.tabIndex = 0;
    frame.focus();
    frame.dispatchEvent(new CustomEvent("carrera:start"));
    renderRaceResult(room);
  } else if (room.phase === "countdown") {
    element("preparation").textContent = `Salida en ${Math.ceil(room.remainingMs / 1000)}…`;
  } else if (!failed) {
    element("preparation").textContent = !prepared ? "Cargando el nivel 1…" :
      self?.ready ? "Esperando a que tu rival pulse Listo." :
      room.cancelled ? "Preparación cancelada. Ambos deben pulsar Listo de nuevo." : "Nivel 1 cargado.";
  }
}

function renderMembers(members) {
  element("members").replaceChildren(...members.map((member) => {
    const item = document.createElement("li");
    const name = document.createElement("span");
    name.className = "player-name";
    name.textContent = member.name;
    const role = document.createElement("span");
    role.className = "role";
    role.textContent = roleNames[member.role];
    const status = document.createElement("span");
    status.className = "small";
    status.textContent = !member.connected ? "Asiento reservado" :
      member.ready ? "Listo" : member.loaded ? "Nivel cargado" : "Sin preparar";
    const label = document.createElement("div");
    label.append(name, status);
    item.append(label, role);
    return item;
  }));
  element("occupancy").textContent = members.length === 2
    ? "2 de 2 jugadores. Ambos asientos ocupados."
    : "1 de 2 jugadores. Esperando a tu invitado.";
}

async function refresh() {
  timer = undefined;
  const sentAt = performance.now();
  try {
    let room;
    try {
      if (markMs !== undefined && !markSaved) {
        room = await client.reportMark(markMs);
        markSaved = true;
      } else {
        room = await client.snapshot();
      }
    } catch (error) {
      if (error.code !== "resume_required" || leaving || failed || started || !client.canResume(invitation)) {
        throw error;
      }
      pendingReady = null;
      room = (await client.resume(invitation)).room;
    }
    if (leaving) {
      return;
    }
    const self = room.members.find((member) => member.role === role);
    if (room.phase !== "started" && prepared && !self?.loaded) {
      room = await client.updatePreparation("loaded");
    }
    if (pendingReady !== null) {
      const revision = pendingReady;
      pendingReady = null;
      if (prepared && room.phase === "waiting" && revision === (room.revision ?? 0)) {
        room = await client.updatePreparation(`ready?revision=${revision}`);
      }
    }
    if (!leaving) {
      sampleClock(room, sentAt);
      render(room);
      element("connection").textContent = "";
      element("race-connection").hidden = true;
    }
  } catch (error) {
    pendingReady = null;
    element("ready").disabled = true;
    if (["room_closed", "already_started", "not_a_member", "seat_unavailable"].includes(error.code)) {
      closed = true;
    }
    if (started) {
      element("race-connection").hidden = false;
    } else if (closed) {
      element("preparation").textContent = error.message;
      element("new-room").hidden = false;
    } else if (!failed) {
      element("connection").textContent = "No se pudo actualizar la sala. Se volverá a intentar.";
    }
  }
  if (!leaving && !closed && !failed && !resultShown) {
    timer = window.setTimeout(refresh, started ? 250 : 100);
  }
}

function preloadLevel() {
  frame = document.createElement("iframe");
  frame.className = "race-frame preloading";
  frame.title = "Nivel 1 de Carrera";
  frame.tabIndex = -1;
  frame.setAttribute("aria-hidden", "true");
  frame.setAttribute("data-carrera-level", "");
  const loadingTimeout = window.setTimeout(markFailed, 20000);
  function markFailed() {
    window.clearTimeout(loadingTimeout);
    failed = true;
    prepared = false;
    pendingReady = null;
    element("ready").disabled = true;
    element("preparation").textContent = "No se pudo cargar el nivel 1. Crea una sala nueva para volver a intentarlo.";
    client.leave().catch(() => {});
  }
  frame.addEventListener("carrera:failed", markFailed, { once: true });
  frame.addEventListener("carrera:loaded", () => {
    window.clearTimeout(loadingTimeout);
    prepared = !failed;
  }, { once: true });
  frame.addEventListener("carrera:playing", () => {
    element("race-status").textContent = "Nivel 1 en marcha";
  }, { once: true });
  frame.addEventListener("carrera:finish", finishRace, { once: true });
  frame.addEventListener("carrera:retry", (event) => {
    const seconds = event.detail;
    const status = element("race-status");
    if (seconds === null) {
      status.textContent = "Nivel 1 en marcha";
    } else if (seconds === 0) {
      status.textContent = "Reiniciando el nivel 1…";
    } else {
      status.textContent = `Reintento en ${seconds}…`;
    }
  });
  frame.src = "jugar.html";
  // Keep the preload frame in layout so Phaser can run before the game is revealed.
  element("race-game").append(frame);
}

element("ready").addEventListener("click", () => {
  if (prepared && !started) {
    element("ready").disabled = true;
    pendingReady = readinessRevision;
    frame.dispatchEvent(new CustomEvent("carrera:unlock-audio"));
  }
});

function showRoom(result) {
  invitation = result.invitation;
  role = result.role;
  if (role === "host") {
    const link = new URL("carrera.html", window.location.href);
    link.hash = new URLSearchParams({ invitation }).toString();
    element("invitation").value = link.href;
    element("invitation-panel").hidden = false;
    window.history.replaceState(null, "", link);
  }
  render(result.room);
  element("name").value = "";
  element("entry").hidden = true;
  element("room").hidden = false;
  element("room-title").focus();
  preloadLevel();
  timer = window.setTimeout(refresh, 100);
}

async function restore() {
  element("submit").disabled = true;
  try {
    showRoom(await client.resume(invitation));
  } catch (error) {
    showError(error.message);
    const terminal = ["room_closed", "already_started", "invalid_invitation"].includes(error.code);
    element("submit").disabled = terminal;
    element("new-room").hidden = !terminal;
  }
}

if (invitation !== null) {
  element("entry-title").textContent = "Te han invitado";
  element("entry-description").textContent = "Elige un nombre para ocupar el asiento del invitado.";
  element("submit").textContent = "Entrar a la sala";
  if (!/^[A-Za-z0-9_-]{32}$/.test(invitation)) {
    showError("Enlace de invitación no válido.");
    element("submit").disabled = true;
  } else if (client.canResume(invitation)) {
    restore();
  }
}

element("entry-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  element("submit").disabled = true;
  element("error").hidden = true;
  try {
    const name = element("name").value;
    showRoom(invitation === null ? await client.create(name) : await client.join(invitation, name));
  } catch (error) {
    showError(error.message || "No se pudo conectar con la sala. Inténtalo de nuevo.");
    const terminal = ["room_closed", "already_started"].includes(error.code);
    element("submit").disabled = terminal;
    element("new-room").hidden = !terminal;
  }
});

element("copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(element("invitation").value);
    element("copy-status").textContent = "Enlace copiado. Compártelo en privado.";
  } catch {
    element("invitation").select();
    element("copy-status").textContent = "Selecciona y copia el enlace para compartirlo en privado.";
  }
});

document.querySelector(".skip").addEventListener("click", (event) => {
  event.preventDefault();
  element("content").focus();
  element("content").scrollIntoView();
});

window.addEventListener("pagehide", () => {
  leaving = true;
  window.clearTimeout(timer);
  if (frame) {
    // Keep a just-recorded mark even if departure overtakes its regular report.
    client.leave(markSaved ? undefined : markMs).catch(() => {});
  }
});
// A pasted invitation can change only the fragment. Reinitialize the page rather
// than keeping the previous invitation or an unrelated in-memory seat.
window.addEventListener("hashchange", () => {
  const nextInvitation = new URLSearchParams(window.location.hash.slice(1)).get("invitation");
  if (nextInvitation !== invitation) {
    window.location.reload();
  }
});


window.addEventListener("pageshow", (event) => {
  if (event.persisted && leaving) {
    window.location.reload();
  }
});
