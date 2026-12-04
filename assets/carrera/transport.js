// Membership exists only in this page's memory. The prototype has no persistence.
export function createRoomClient() {
  const base = new URL("api/carrera/", window.location.href);
  let memberToken;

  async function request(route, { body, method = "GET", keepalive = false } = {}) {
    const response = await fetch(new URL(route, base), {
      method,
      keepalive,
      signal: keepalive ? undefined : AbortSignal.timeout(1200),
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(memberToken ? { Authorization: `Bearer ${memberToken}` } : {})
      },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    let result;
    try {
      result = await response.json();
    } catch {
      throw new Error("La sala no está disponible en este entorno. Puedes volver al plan o jugar individual.");
    }
    if (!response.ok) {
      throw new Error(result.message || "No se pudo abrir la sala.");
    }
    return result;
  }

  return {
    async create(name) {
      const result = await request("rooms", { method: "POST", body: { name } });
      memberToken = result.memberToken;
      return { invitation: result.invitation, room: result.room };
    },
    async join(invitation, name) {
      const result = await request(`invitations/${encodeURIComponent(invitation)}/join`, { method: "POST", body: { name } });
      memberToken = result.memberToken;
      return result.room;
    },
    updatePreparation(action, keepalive = false) {
      return request(`room/${action}`, { method: "POST", keepalive });
    },
    snapshot() {
      return request("room");
    }
  };
}
