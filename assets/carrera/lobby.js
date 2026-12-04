import { createRoomClient } from "./transport.js";

const client = createRoomClient();
const element = (id) => document.getElementById(id);
const invitation = new URLSearchParams(window.location.hash.slice(1)).get("invitation");
let lastSnapshot;
let timer;

function showError(message) {
  element("error").textContent = message;
  element("error").hidden = false;
}

function render(room) {
  const serialized = JSON.stringify(room);
  if (serialized === lastSnapshot) {
    return;
  }
  lastSnapshot = serialized;
  element("members").replaceChildren(...room.members.map((member) => {
    const item = document.createElement("li");
    const name = document.createElement("span");
    name.className = "player-name";
    name.textContent = member.name;
    const role = document.createElement("span");
    role.className = "role";
    role.textContent = member.role === "host" ? "Anfitrión" : "Invitado";
    item.append(name, role);
    return item;
  }));
  element("occupancy").textContent = room.members.length === 2
    ? "2 de 2 jugadores. Tu rival ya está en la sala."
    : "1 de 2 jugadores. Esperando a tu invitado.";
}

async function refresh() {
  try {
    render(await client.snapshot());
    element("connection").textContent = "";
  } catch {
    element("connection").textContent = "No se pudo actualizar la sala. Se volverá a intentar.";
  }
  timer = window.setTimeout(refresh, 1000);
}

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
      room = result.room;
      const link = new URL("carrera.html", window.location.href);
      link.search = "";
      link.hash = new URLSearchParams({ invitation: result.invitation }).toString();
      element("invitation").value = link.href;
      element("invitation-panel").hidden = false;
    } else {
      room = await client.join(invitation, name);
    }
    render(room);
    element("name").value = "";
    element("entry").hidden = true;
    element("room").hidden = false;
    element("room-title").focus();
    timer = window.setTimeout(refresh, 1000);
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

window.addEventListener("pagehide", () => window.clearTimeout(timer));
// A pasted invitation can change only the fragment. Reinitialize the page rather
// than keeping the previous invitation or an unrelated in-memory seat.
window.addEventListener("hashchange", () => {
  const nextInvitation = new URLSearchParams(window.location.hash.slice(1)).get("invitation");
  if (nextInvitation !== invitation) {
    window.location.reload();
  }
});
