import { RoomError } from "../shared/rooms.mjs";
import { directResponse } from "./direct-state.mjs";

const DIRECT_AUDIENCE = "carrera-cloudflare-relay-v1";
const DIRECT_CONTROL_TIMEOUT_MS = 1000;
const DIRECT_EPOCH = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DIRECT_ORIGIN = /^https:\/\/(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*(?::[1-9][0-9]{0,4})?$/;

function relayOrigin(allowlistedOrigin) {
  // Only a server binding can select the single exact outbound origin.
  if (typeof allowlistedOrigin !== "string" || !DIRECT_ORIGIN.test(allowlistedOrigin)) return null;
  const url = URL.parse(allowlistedOrigin);
  return url?.origin === allowlistedOrigin ? url : null;
}

function encodeDirect(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function attemptReference({ race, attempt }, site) {
  return { raceId: race, attemptId: attempt, site };
}

async function validDirectPublicKey(value) {
  if (typeof value !== "string" || !/^B[A-Za-z0-9_-]{85}[AEIMQUYcgkosw048]$/.test(value)) return false;
  try {
    const bytes = Uint8Array.fromBase64(value, { alphabet: "base64url" });
    await crypto.subtle.importKey("raw", bytes, { name: "ECDH", namedCurve: "P-256" }, false, []);
    return true;
  } catch {
    return false;
  }
}

async function readDirectEpoch(response) {
  if (response.status !== 201 || !response.body) {
    await response.body?.cancel();
    return null;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let data = "";
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 128) {
      await reader.cancel();
      return null;
    }
    data += decoder.decode(value, { stream: true });
  }
  const object = JSON.parse(data + decoder.decode());
  return object && Object.keys(object).length === 1 && typeof object.epoch === "string" &&
    DIRECT_EPOCH.test(object.epoch) ? object.epoch : null;
}

export class RtcAuthority {
  constructor(env, context) {
    this.origin = relayOrigin(env.CARRERA_RTC_RELAY_ORIGIN);
    this.privateKey = env.CARRERA_RTC_SIGNING_KEY;
    this.enabled = Boolean(this.origin && typeof this.privateKey === "string" &&
      /^[A-Za-z0-9_-]{64}$/.test(this.privateKey));
    this.context = context;
  }

  async signingKey() {
    this.key ??= crypto.subtle.importKey("pkcs8",
      Uint8Array.fromBase64(this.privateKey, { alphabet: "base64url" }), "Ed25519", false, ["sign"]);
    return this.key;
  }

  async signDirect(kind, claims) {
    const key = await this.signingKey();
    const encoder = new TextEncoder();
    const payload = encodeDirect(encoder.encode(JSON.stringify({ v: 1, aud: DIRECT_AUDIENCE, kind, ...claims })));
    const signature = await crypto.subtle.sign("Ed25519", key, encoder.encode(payload));
    return payload + "." + encodeDirect(new Uint8Array(signature));
  }

  async relayPost(kind, claims) {
    return fetch(new URL("/" + kind, this.origin), {
      method: "POST",
      headers: { Authorization: "Bearer " + await this.signDirect(kind, claims) },
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(DIRECT_CONTROL_TIMEOUT_MS)
    });
  }

  revokeDirect(scope) {
    if (!this.enabled) return;
    // The D1 commit already closed the attempt. HTTPS play is independent of delivery.
    this.context.waitUntil(this.relayPost("revoke", { ...scope, exp: Date.now() + DIRECT_CONTROL_TIMEOUT_MS * 5 })
      .then((response) => response.body?.cancel()).catch(() => {}));
  }

  async cancelDirect(rooms, token, scope, site) {
    try {
      await rooms.direct(token, "cancel-attempt", attemptReference(scope, site));
    } catch {
      this.revokeDirect(scope);
    }
    return new RoomError(503, "direct_unavailable", "La conexión directa no está disponible.");
  }

  async directRequest(rooms, token, action, input) {
    const { site } = input;
    await this.signingKey();
    const result = await rooms.direct(token, action, input);
    let grant = result;
    if (result.arm) {
      const { scope, seats, armUntil } = result.arm;
      try {
        if (Date.now() >= armUntil) throw new Error();
        const response = await this.relayPost("arm", { ...scope, seats });
        const epoch = await readDirectEpoch(response);
        if (!epoch) throw new Error();
        grant = await rooms.direct(token, "arm-result", { ...attemptReference(scope, site), epoch });
      } catch {
        throw await this.cancelDirect(rooms, token, scope, site);
      }
    }
    if (!grant.scope) return directResponse(grant, Date.now());

    const { scope, epoch, role, seat, revision, publicSeats } = grant;
    try {
      const capability = await this.signDirect("join", { ...scope, epoch, role, seat, revision });
      const status = await rooms.direct(token, "permission-check", attemptReference(scope, site));
      const now = Date.now();
      return {
        ...directResponse(status, now), endpoint: "wss://" + this.origin.host + "/signal", capability,
        context: { ...scope, site, epoch, revision, seats: publicSeats },
        signalForMs: scope.exp - now
      };
    } catch {
      throw await this.cancelDirect(rooms, token, scope, site);
    }
  }
}
