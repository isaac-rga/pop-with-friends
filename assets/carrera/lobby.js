import { createRoomClient } from "./transport.js";

const client = createRoomClient();
const element = (id) => document.getElementById(id);
const invitation = new URLSearchParams(window.location.hash.slice(1)).get("invitation");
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

function showError(message) {
  element("error").textContent = message;
  element("error").hidden = false;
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
  if (room.phase === "started" && prepared && !started) {
    started = true;
    element("ready").disabled = true;
    element("room").hidden = true;
    element("race-status").hidden = false;
    frame.classList.remove("preloading");
    frame.removeAttribute("aria-hidden");
    frame.tabIndex = 0;
    frame.focus();
    frame.dispatchEvent(new CustomEvent("carrera:start"));
  } else if (room.phase === "countdown") {
    element("preparation").textContent = `Salida en ${Math.ceil(room.remainingMs / 1000)}…`;
  } else if (!failed) {
    element("preparation").textContent = !prepared ? "Cargando el nivel 1…" :
      room.cancelled ? "Preparación cancelada. Ambos deben pulsar Listo de nuevo." :
      self?.ready ? "Esperando a que tu rival pulse Listo." : "Nivel 1 cargado.";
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
    role.textContent = member.role === "host" ? "Anfitrión" : "Invitado";
    const status = document.createElement("span");
    status.className = "small";
    status.textContent = member.ready ? "Listo" : member.loaded ? "Nivel cargado" : "Sin preparar";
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
  try {
    let room = await client.snapshot();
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
      render(room);
      element("connection").textContent = "";
    }
  } catch {
    pendingReady = null;
    element("ready").disabled = true;
    element("connection").textContent = "No se pudo actualizar la sala. Se volverá a intentar.";
  }
  if (!started && !leaving) {
    timer = window.setTimeout(refresh, 100);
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
    client.updatePreparation("unavailable", true).catch(() => {});
  }
  frame.addEventListener("carrera:failed", markFailed, { once: true });
  frame.addEventListener("carrera:loaded", () => {
    window.clearTimeout(loadingTimeout);
    prepared = !failed;
  }, { once: true });
  frame.addEventListener("carrera:playing", () => {
    element("race-status").textContent = "Nivel 1 en marcha";
  }, { once: true });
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

if (invitation !== null) {
  element("entry-title").textContent = "Te han invitado";
  element("entry-description").textContent = "Elige un nombre para ocupar el asiento del invitado.";
  element("submit").textContent = "Entrar a la sala";
  if (!/^[A-Za-z0-9_-]{32}$/.test(invitation)) {
    showError("Enlace de invitación no válido.");
    element("submit").disabled = true;
  }
}

element("entry-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  element("submit").disabled = true;
  element("error").hidden = true;
  try {
    const name = element("name").value;
    let room;
    if (invitation === null) {
      const result = await client.create(name);
      role = "host";
      room = result.room;
      const link = new URL("carrera.html", window.location.href);
      link.search = "";
      link.hash = new URLSearchParams({ invitation: result.invitation }).toString();
      element("invitation").value = link.href;
      element("invitation-panel").hidden = false;
    } else {
      room = await client.join(invitation, name);
      role = "guest";
    }
    render(room);
    element("name").value = "";
    element("entry").hidden = true;
    element("room").hidden = false;
    element("room-title").focus();
    preloadLevel();
    timer = window.setTimeout(refresh, 100);
  } catch (error) {
    showError(error.message || "No se pudo conectar con la sala. Inténtalo de nuevo.");
    element("submit").disabled = false;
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
  if (frame && !started) {
    client.updatePreparation("unavailable", true).catch(() => {});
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
