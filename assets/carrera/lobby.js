import { createRoomClient } from "./transport.js";
import { createGhostExchange } from "./ghost.js";
import { createDirectGhost } from "./ghost-direct.mjs";
import { RACE_LIMIT_MS, RACE_SIGNAL_MS, formatRaceTime, roundMarkToTenths } from "./race-time.mjs";

function readTrialLink() {
  const url = new URL(window.location.href);
  const fragment = new URLSearchParams(url.hash.slice(1));
  if (!fragment.has("trial")) {
    return undefined;
  }
  url.hash = "";
  window.history.replaceState(null, "", url);
  const match = /^(host|guest)\.([A-Za-z0-9_-]{32})$/.exec(fragment.get("trial"));
  return match ? { role: match[1], invitation: match[2] } : null;
}

let trialAdmission = readTrialLink();
let invitation = new URLSearchParams(window.location.hash.slice(1)).get("invitation");
const storedTrialRole = window.history.state?.carreraTrialRole;
const trialRecovery = invitation === null && ["host", "guest"].includes(storedTrialRole);
const client = createRoomClient({ trialRole: trialAdmission?.role ?? (trialRecovery ? storedTrialRole : undefined) });
const element = (id) => document.getElementById(id);
const roleNames = { host: "Anfitrión", guest: "Invitado" };
const levelLoadingMessage = "Cargando el nivel 1…";
const levelFailureMessages = new Map([
  ["boot", "Falló el inicio del juego."],
  ["asset", "Falló la carga de un recurso del juego."],
  ["map", "Falló la carga del mapa."]
]);
let lastSnapshot;
let timer;
let signalTimer;
let sessionIntermittent = false;
let visualIntermittent = false;
let raceLimitTimer;
let frame;
let ghost;
let direct;
let directPhase = "fallback";
let announcedDirect = false;
let role;
let prepared = false;
let levelLoadIssue = false;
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
let resultOnly = false;
let resultShown = false;
let raceLimitReached = false;

function showError(message) {
  element("error").textContent = message;
  element("error").hidden = false;
}

function sampleClock(room, sentAt) {
  if (started || room.phase === "waiting") {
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
    if (markMs !== undefined || resultOnly || resultShown) {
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

function showOwnMark(tenths) {
  element("race-mark-time").textContent = formatRaceTime(tenths);
  element("race-mark").hidden = false;
}

function finishRace() {
  if (!started || markMs !== undefined || resultOnly || resultShown) {
    return;
  }
  markMs = sampleElapsedMs(performance.now());
  direct?.stop();
  ghost.stop();
  element("race-time").hidden = true;
  showOwnMark(roundMarkToTenths(markMs));
  showMarkStatus();
  frame.inert = true;
  if (timer !== undefined) {
    window.clearTimeout(timer);
    refresh();
  }
}

function stopRace() {
  direct?.stop();
  element("race-time").hidden = true;
  frame.inert = true;
  ghost.stop();
  frame.dispatchEvent(new CustomEvent("carrera:stop"));
}

function watchResultOnly() {
  resultOnly = true;
  stopRace();
  element("room").hidden = true;
  element("next-room").hidden = false;
  element("race-status").hidden = false;
  element("race-status").textContent = "Consultando el resultado…";
}

function watchRaceLimit(elapsedMs) {
  // Sala sampled elapsedMs before the reply arrived. Wait out the remaining
  // time from receipt so latency cannot stop the local attempt early.
  raceLimitTimer = window.setTimeout(() => {
    raceLimitReached = true;
    if (!resultOnly) {
      watchResultOnly();
    }
    const timeout = element("race-timeout");
    timeout.textContent = "Se alcanzó el límite de 10 minutos.";
    timeout.hidden = false;
  }, Math.max(0, RACE_LIMIT_MS - elapsedMs));
}

function paintRaceSignal() {
  element("race-connection").hidden = !(sessionIntermittent || visualIntermittent);
}

function watchRaceSignal(room) {
  window.clearTimeout(signalTimer);
  const rival = room.members.find((member) => member.role !== role);
  const rivalRacing = room.result?.members.some((member) => member.role !== role && member.outcome === "racing");
  sessionIntermittent = rivalRacing && Boolean(rival.intermittent);
  paintRaceSignal();
  if (rivalRacing) {
    // Check session silence independently from visual samples and pending HTTP replies.
    signalTimer = window.setTimeout(() => {
      sessionIntermittent = true;
      paintRaceSignal();
    }, RACE_SIGNAL_MS);
  }
}

function paintGhostTransport(drawn = false) {
  const label = directPhase === "open" ? (drawn ? "WebRTC directo" : "Canal WebRTC abierto, sin pose visible") :
    directPhase === "connecting" ? "Conectando por WebRTC" : "HTTPS de respaldo";
  const mode = element("ghost-transport-mode");
  if (mode.textContent !== label) mode.textContent = label;
  if (directPhase === "open" && drawn && !announcedDirect) {
    announcedDirect = true;
    element("ghost-transport-announcement").textContent = label;
  } else if (directPhase === "fallback") {
    element("ghost-transport-announcement").textContent = label;
  }
}

function disableDirectControl() {
  const control = element("ghost-https");
  if (document.activeElement === control) element("ghost-transport-status").focus();
  control.disabled = true;
}

function updateDirectGhost(room, sentAt) {
  if (!direct || !started || !room.raceId) return;
  if (markMs !== undefined || resultOnly || room.timedOut || room.members.some((member) => !member.connected || member.intermittent) ||
      !room.result.members.every(({ outcome }) => outcome === "racing")) {
    direct.stop();
    return;
  }
  ghost.observeClock(room.raceId, room.elapsedMs, sentAt);
  direct.watch(room.raceId, room.revision ?? 0);
}

function renderRaceResult(room) {
  const { result } = room;
  const rival = result.members.find((member) => member.role !== role);
  ghost.watch(room.raceId, rival, room.interpolateGhost === true);
  rivalOutcome = rival.outcome;
  element("rival-status").hidden = Boolean(room.timedOut) || rivalOutcome !== "unfinished";
  const timeout = element("race-timeout");
  timeout.hidden = !room.timedOut && !(raceLimitReached && result.outcome === "pending");
  if (room.timedOut) {
    timeout.textContent = "Se agotó el tiempo de Carrera.";
  }
  if (result.outcome === "pending") {
    const outcome = element("rival-outcome");
    outcome.hidden = rivalOutcome === "racing";
    const text = rivalOutcome === "finished" ? `Marca del rival ${formatRaceTime(rival.markTenths)}` : "El rival no terminó.";
    if (outcome.textContent !== text) {
      outcome.textContent = text;
    }
    if (resultOnly) {
      const own = result.members.find((member) => member.role === role);
      if (own.outcome === "finished") {
        showOwnMark(own.markTenths);
        showMarkStatus();
      } else if (own.outcome === "unfinished") {
        element("race-mark").hidden = true;
        element("race-status").textContent = "No terminaste. Esperando al rival.";
      }
    } else if (markMs !== undefined) {
      showMarkStatus();
    }
    return;
  }

  resultShown = true;
  window.clearTimeout(raceLimitTimer);
  stopRace();
  for (const id of ["race-status", "race-mark", "rival-outcome"]) {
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
  if (resultOnly) {
    renderRaceResult(room);
    return;
  }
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
    watchRaceLimit(room.elapsedMs);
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
  } else if (!levelLoadIssue) {
    element("preparation").textContent = !prepared ? levelLoadingMessage :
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
      if (resultOnly) {
        room = await client.result();
      } else if (markMs !== undefined && !markSaved) {
        room = await client.reportMark(markMs);
        markSaved = true;
      } else {
        room = await client.snapshot();
      }
    } catch (error) {
      if (error.code === "already_started" && !leaving) {
        // The local race limit may have switched modes while this request was in flight.
        if (!resultOnly) {
          watchResultOnly();
        }
        room = await client.result();
      } else if (error.code === "resume_required" && !leaving && !started && client.canResume(invitation)) {
        pendingReady = null;
        room = (await client.resume(invitation)).room;
      } else {
        throw error;
      }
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
      updateDirectGhost(room, sentAt);
      element("connection").textContent = "";
      watchRaceSignal(room);
    }
  } catch (error) {
    direct?.stop();
    pendingReady = null;
    element("ready").disabled = true;
    if (["room_closed", "already_started", "not_a_member", "seat_unavailable"].includes(error.code)) {
      closed = true;
    }
    if (started || resultOnly) {
      if (closed) {
        window.clearTimeout(signalTimer);
        ghost.stop();
        const signal = element("race-connection");
        signal.textContent = "Se perdió la conexión con la sala.";
        signal.hidden = false;
      }
    } else if (closed) {
      ghost.stop();
      element("retry-level").hidden = true;
      element("preparation").textContent = error.message;
      element("new-room").hidden = false;
    } else {
      element("connection").textContent = "No se pudo actualizar la sala. Se volverá a intentar.";
    }
  }
  if (!leaving && !closed && !resultShown) {
    timer = window.setTimeout(refresh, started || resultOnly ? 250 : 100);
  }
}

function preloadLevel() {
  if (prepared || closed || leaving) {
    return;
  }
  ghost?.stop();
  frame?.remove();
  levelLoadIssue = false;
  const preparation = element("preparation");
  const retry = element("retry-level");
  preparation.textContent = levelLoadingMessage;
  retry.hidden = true;
  const loadingFrame = document.createElement("iframe");
  loadingFrame.className = "race-frame preloading";
  loadingFrame.title = "Nivel 1 de Carrera";
  loadingFrame.tabIndex = -1;
  loadingFrame.setAttribute("aria-hidden", "true");
  loadingFrame.setAttribute("data-carrera-level", "");
  frame = loadingFrame;
  ghost = createGhostExchange(loadingFrame, client.exchangeGhost, element("rival-room"), (intermittent) => {
    if (visualIntermittent !== intermittent) {
      visualIntermittent = intermittent;
      paintRaceSignal();
    }
  }, direct ? { direct, onDirectDrawn: paintGhostTransport } : undefined);
  function showLoadIssue(message) {
    if (frame === loadingFrame && !leaving && !closed && !prepared) {
      levelLoadIssue = true;
      preparation.textContent = message;
      retry.hidden = false;
    }
  }
  const loadingTimeout = window.setTimeout(() => {
    showLoadIssue("El nivel 1 está tardando más de lo habitual.");
  }, 20000);
  let loadFailed = false;
  function markLoadFailed(code) {
    window.clearTimeout(loadingTimeout);
    loadFailed = true;
    const reason = levelFailureMessages.get(code);
    showLoadIssue(reason ? `No se pudo cargar el nivel 1. ${reason}` : "No se pudo cargar el nivel 1.");
  }
  loadingFrame.addEventListener("carrera:failed", ({ detail }) => markLoadFailed(detail), { once: true });
  loadingFrame.addEventListener("load", () => {
    // Hosting and browser error pages can also fire the iframe's load event.
    if (!loadingFrame.contentDocument?.getElementById("gameContainer")) {
      markLoadFailed("boot");
    }
  }, { once: true });
  loadingFrame.addEventListener("carrera:loaded", () => {
    window.clearTimeout(loadingTimeout);
    if (frame === loadingFrame && !leaving && !closed && !loadFailed) {
      levelLoadIssue = false;
      prepared = true;
      retry.hidden = true;
    }
  }, { once: true });
  loadingFrame.addEventListener("carrera:playing", () => {
    element("race-status").textContent = "Nivel 1 en marcha";
  }, { once: true });
  loadingFrame.addEventListener("carrera:finish", finishRace, { once: true });
  loadingFrame.addEventListener("carrera:retry", (event) => {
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
  loadingFrame.src = "jugar.html";
  // Keep the preload frame in layout so Phaser can run before the game is revealed.
  element("race-game").append(loadingFrame);
}

element("retry-level").addEventListener("click", preloadLevel);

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
  if (result.room.trialRoom === true) {
    trialAdmission = null;
    element("room-title").textContent = "Sala de prueba";
    element("trial-transport").hidden = false;
    const httpsOnly = window.history.state?.carreraTrialHttpsOnly === true;
    if (result.room.directAvailable === true && httpsOnly) {
      client.direct("opt-out", {}, { keepalive: true }).catch(() => {});
    } else if (result.room.directAvailable === true) {
      element("ghost-https").hidden = false;
      direct = createDirectGhost({
        role, request: client.direct,
        onState(phase) {
          directPhase = phase;
          ghost.useDirect(phase === "open");
          paintGhostTransport();
          if (phase === "fallback") disableDirectControl();
        },
        onSample: (sample) => ghost.receiveDirect(sample)
      });
    }
    window.history.replaceState({ carreraTrialRole: result.role, ...(httpsOnly ? { carreraTrialHttpsOnly: true } : {}) }, "");
  } else if (role === "host") {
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
    const terminal = ["room_closed", "already_started", "invalid_invitation"].includes(error.code) ||
      (trialRecovery && ["seat_unavailable", "not_a_member"].includes(error.code));
    showError(trialRecovery && !terminal ? error.message + " Recarga esta pestaña para volver a intentar." : error.message);
    element("submit").disabled = terminal;
    element("new-room").hidden = !terminal;
  }
}

if (trialAdmission !== undefined || trialRecovery) {
  element("entry-title").textContent = "Sala de prueba";
  if (trialAdmission) {
    const isHost = trialAdmission.role === "host";
    element("entry-description").textContent = isHost
      ? "Elige un nombre para crear la sala de prueba."
      : "Cuando el anfitrión cree la sala de prueba, elige un nombre para tomar tu asiento.";
    element("submit").textContent = isHost ? "Crear sala de prueba" : "Entrar a la sala de prueba";
    element("trial-ip-note").hidden = false;
    element("submit").setAttribute("aria-describedby", "trial-ip-note");
  } else {
    element("entry").hidden = true;
    if (trialRecovery && client.canResume(null)) {
      restore();
    } else {
      showError("Enlace de invitación no válido o asiento de prueba no disponible.");
      element("new-room").hidden = false;
    }
  }
} else if (invitation !== null) {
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
    if (trialAdmission) {
      showRoom(await client.joinTrial(trialAdmission.invitation, name));
    } else if (trialAdmission === undefined && !trialRecovery) {
      showRoom(invitation === null ? await client.create(name) : await client.join(invitation, name));
    }
  } catch (error) {
    showError(error.message || "No se pudo conectar con la sala. Inténtalo de nuevo.");
    const terminal = ["room_closed", "already_started"].includes(error.code);
    element("submit").disabled = terminal;
    element("new-room").hidden = !terminal;
  }
});

element("ghost-https").addEventListener("click", () => {
  direct.optOut();
  disableDirectControl();
  window.history.replaceState({ ...window.history.state, carreraTrialHttpsOnly: true }, "");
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
  window.clearTimeout(signalTimer);
  window.clearTimeout(raceLimitTimer);
  direct?.stop();
  ghost?.stop();
  if (frame && !resultOnly) {
    // Keep a just-recorded mark even if departure overtakes its regular report.
    client.leave(markSaved ? undefined : markMs).catch(() => {});
  }
});
// A pasted invitation can change only the fragment. Reinitialize the page rather
// than keeping the previous invitation or an unrelated in-memory seat.
window.addEventListener("hashchange", () => {
  const fragment = new URLSearchParams(window.location.hash.slice(1));
  if (fragment.has("trial") || fragment.get("invitation") !== invitation) {
    window.location.reload();
  }
});


window.addEventListener("pageshow", (event) => {
  if (event.persisted && leaving) {
    window.location.reload();
  }
});
