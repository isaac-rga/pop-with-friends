export function createRoomClient() {
  const base = new URL("api/carrera/", window.location.href);
  let memberToken;

  function recoveryKey(invitation) {
    return "pop-carrera-resume:" + invitation;
  }

  function recoveryToken(invitation) {
    try {
      return window.localStorage.getItem(recoveryKey(invitation));
    } catch {
      return null;
    }
  }

  function remember(invitation, token) {
    try {
      if (token) {
        window.localStorage.setItem(recoveryKey(invitation), token);
      } else {
        window.localStorage.removeItem(recoveryKey(invitation));
      }
    } catch {
      // The room still works if the browser blocks storage. Reload cannot restore the seat.
    }
  }

  async function request(route, { body, method = "GET", keepalive = false, token = memberToken } = {}) {
    const response = await fetch(new URL(route, base), {
      method,
      keepalive,
      signal: keepalive ? undefined : AbortSignal.timeout(1200),
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {})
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
      const error = new Error(result.message || "No se pudo abrir la sala.");
      error.code = result.code;
      throw error;
    }
    return result;
  }

  function connect(invitation, result) {
    memberToken = result.memberToken;
    remember(invitation, result.resumeToken);
    return { invitation, role: result.role, room: result.room };
  }

  return {
    canResume(invitation) {
      return Boolean(recoveryToken(invitation));
    },
    async create(name) {
      const result = await request("rooms", { method: "POST", body: { name } });
      return connect(result.invitation, result);
    },
    async join(invitation, name) {
      const result = await request("join", { method: "POST", body: { invitation, name } });
      return connect(invitation, result);
    },
    async resume(invitation) {
      try {
        const result = await request("resume", {
          method: "POST", body: { invitation }, token: recoveryToken(invitation)
        });
        return connect(invitation, result);
      } catch (error) {
        if (["seat_unavailable", "room_closed", "already_started", "invalid_invitation"].includes(error.code)) {
          remember(invitation, null);
        }
        throw error;
      }
    },
    updatePreparation(action) {
      return request(`room/${action}`, { method: "POST" });
    },
    reportMark(markMs) {
      return request("room/finish", { method: "POST", body: { markMs } });
    },
    leave(markMs) {
      const body = markMs === undefined ? undefined : { markMs };
      return request("room/unavailable", { method: "POST", keepalive: true, body });
    },
    snapshot() {
      return request("room");
    },
    exchangeGhost(raceId, sample) {
      return request("room/ghost", { method: "POST", body: { raceId, sample } });
    },
    signalGhost(action, body, { keepalive } = {}) {
      return request(`room/direct/${action}`, { method: "POST", body, keepalive });
    },
    result() {
      return request("room/result");
    }
  };
}
