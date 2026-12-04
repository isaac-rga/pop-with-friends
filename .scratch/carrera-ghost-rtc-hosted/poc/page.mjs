import { syntheticDescription } from "./fixtures.mjs";
import { maxToken, startAttempt } from "./manual.mjs";

const control = (id) => document.getElementById(id);
const role = control("role");
const status = control("status");
const output = control("output");
const input = control("input");
const observed = control("observed");
const fingerprint = control("fingerprint");
const comparison = control("comparison");
const revoke = control("cancel");
const receive = control("receive");
const send = control("send");
const fallbackLabel = "HTTPS de respaldo (simulado)";
let attempt;
let consent = true;
let paired = false;
let outputTimer;
let outputDeadline;
let complete = false;
input.maxLength = maxToken;

function showToken(token) {
  clearTimeout(outputTimer);
  output.value = token;
  const [kind, expiresAt] = token ? JSON.parse(token) : [];
  outputDeadline = kind && kind !== "key" ? expiresAt : undefined;
  if (outputDeadline) {
    outputTimer = setTimeout(() => showToken(""), Math.max(0, outputDeadline - Date.now()));
  }
}

function clearComparison() {
  comparison.hidden = true;
  observed.value = "";
  fingerprint.textContent = "";
}

function fallback() {
  consent = false;
  attempt = undefined;
  showToken("");
  input.value = "";
  clearComparison();
  revoke.disabled = receive.disabled = send.disabled = input.disabled = true;
  status.textContent = fallbackLabel;
}

function bind(id, action) {
  control(id).addEventListener("click", async () => {
    try {
      await action();
    } catch {
      attempt?.cancel();
      fallback();
    }
  });
}

bind("start", async () => {
  control("start").disabled = role.disabled = true;
  if (!window.isSecureContext || !globalThis.crypto?.subtle) return;
  const scope = {
    origin: location.origin,
    room: "sala-sintetica",
    race: "carrera-sintetica",
    attempt: "intento-sintetico",
    hostRevision: 1,
    guestRevision: 1
  };
  attempt = await startAttempt({
    scope,
    role: role.value,
    readAdmission: () => ({ ...scope, hostConsent: consent, guestConsent: consent }),
    onFallback: fallback
  });
  showToken(attempt.hello);
  revoke.disabled = receive.disabled = input.disabled = false;
  status.textContent = "Intercambia las claves públicas";
});

bind("receive", async () => {
  const token = input.value.trim();
  if (!token) return;
  input.value = "";
  if (!paired) {
    const code = await attempt.pair(token);
    fingerprint.textContent = code;
    comparison.hidden = false;
    paired = true;
    input.disabled = receive.disabled = true;
    status.textContent = "Verifica las huellas por un canal autenticado";
    return;
  }
  const result = await attempt.receive(token);
  if (result.kind === "confirm") {
    send.disabled = role.value !== "host";
    status.textContent = "Confirmación del rival recibida";
    return;
  }
  complete = result.kind === "answer";
  send.disabled = complete;
  input.disabled = receive.disabled = true;
  status.textContent = result.kind === "offer" ? "Oferta sintética recibida" : "Respuesta sintética recibida";
});

bind("confirm", async () => {
  const token = await attempt.confirm(observed.value.trim().toLowerCase());
  showToken(token);
  clearComparison();
  input.disabled = receive.disabled = false;
  status.textContent = "Intercambia las confirmaciones cifradas";
});

bind("send", async () => {
  const isHost = role.value === "host";
  const token = await attempt.send(syntheticDescription(isHost ? "offer" : "answer"));
  showToken(token);
  complete = !isHost;
  send.disabled = true;
  status.textContent = isHost ? "Oferta sintética cifrada" : "Respuesta sintética cifrada";
});

bind("clear", () => showToken(""));
bind("cancel", () => {
  attempt?.cancel();
  fallback();
});
window.addEventListener("pagehide", () => {
  attempt?.cancel();
  fallback();
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  if (outputDeadline && Date.now() >= outputDeadline) showToken("");
  if (!complete) attempt?.check();
});
