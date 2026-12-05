export function createRoomClient({ trialRole } = {}) {
  const base = new URL("api/carrera/", window.location.href);
  let memberToken;
  let trialProof;

  const recoveryStorage = () => trialRole ? window.sessionStorage : window.localStorage;

  function recoveryKey(invitation) {
    return trialRole ? "pop-carrera-trial-resume:" + trialRole : "pop-carrera-resume:" + invitation;
  }

  function recoveryToken(invitation) {
    try {
      return recoveryStorage().getItem(recoveryKey(invitation)) ?? trialProof ?? null;
    } catch {
      return trialProof ?? null;
    }
  }

  function remember(invitation, token) {
    if (trialRole) {
      trialProof = token;
    }
    try {
      const storage = recoveryStorage();
      if (token) {
        storage.setItem(recoveryKey(invitation), token);
      } else {
        storage.removeItem(recoveryKey(invitation));
      }
    } catch {
      // The room still works if the browser blocks storage. Reload cannot restore the seat.
    }
  }

  function requireTrialHttps() {
    if (trialRole && base.protocol !== "https:") {
      throw new Error("Abre la sala de prueba por HTTPS.");
    }
  }

  async function request(route, {
    body, method = "GET", keepalive = false, token = memberToken, timeoutMs = 1200, signal
  } = {}) {
    requireTrialHttps();
    const timeout = keepalive ? undefined : AbortSignal.timeout(timeoutMs);
    const requestSignal = signal && timeout ? (AbortSignal.any?.([signal, timeout]) ?? timeout) : (signal ?? timeout);
    const response = await fetch(new URL(route, base), {
      method,
      keepalive,
      signal: requestSignal,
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
    if (!trialRole) {
      remember(invitation, result.resumeToken);
    }
    return { invitation, role: result.role, room: result.room };
  }

  async function resume(invitation) {
    try {
      const result = await request(trialRole ? "trial/resume" : "resume", {
        method: "POST", body: trialRole ? undefined : { invitation }, token: recoveryToken(invitation)
      });
      return connect(invitation, result);
    } catch (error) {
      if (["seat_unavailable", "room_closed", "already_started", "invalid_invitation"].includes(error.code)) {
        remember(invitation, null);
      }
      throw error;
    }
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
    async joinTrial(invitation, name) {
      requireTrialHttps();
      const proof = recoveryToken(null) ?? btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
        .replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
      remember(null, proof);
      window.history.replaceState({ carreraTrialRole: trialRole }, "");
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(proof));
      const recoveryHash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
      try {
        const result = await request(`trial/${trialRole}`, {
          method: "POST", body: { invitation, name, recoveryHash, directNotice: 1 }
        });
        return connect(null, result);
      } catch (error) {
        // The seat may already be assigned if the admission response was lost.
        if (!error.code || ["invalid_invitation", "unavailable", "room_busy"].includes(error.code)) {
          try {
            return await resume(null);
          } catch {
            // Preserve the admission error so the user can retry the original link.
          }
        }
        throw error;
      }
    },
    resume,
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
    direct(action, body, options) {
      return request("room/direct/" + action, { method: "POST", body, timeoutMs: action === "permission" ? 1800 : 1200, ...options });
    },
    wssPermission(raceId) {
      return request("room/wss/permission", { method: "POST", body: { raceId } });
    },
    exchangeGhost(raceId, sample) {
      return request("room/ghost", { method: "POST", body: { raceId, sample } });
    },
    result() {
      return request("room/result");
    }
  };
}
