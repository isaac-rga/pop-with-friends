// Local signaling experiment. Callers supply synthetic admission and descriptions.
const protocol = "pop-ghost-manual-poc/v1";
const roles = ["host", "guest"];
const scopeFields = ["origin", "room", "race", "attempt", "hostRevision", "guestRevision"];
const curve = { name: "ECDH", namedCurve: "P-256" };
const encode = (value) => new TextEncoder().encode(value);
const decode = (bytes) => new TextDecoder("utf-8", { fatal: true }).decode(bytes);
const maxDescription = 6 * 1024;
export const maxToken = 12 * 1024;
export const envelopeLifetimeMs = 30_000;

function base64(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}

function bytesFromBase64(value) {
  if (typeof value !== "string") throw new Error();
  const decoded = Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
  if (base64(decoded) !== value) throw new Error();
  return decoded;
}

function parse(token) {
  if (typeof token !== "string" || token.length > maxToken) throw new Error();
  const fields = JSON.parse(token);
  if (!Array.isArray(fields) || fields.length !== 3) throw new Error();
  return fields;
}

function hex(bytes) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function deriveKeys(privateKey, publicKey, digest, role) {
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: publicKey }, privateKey, 256));
  let hkdfKey;
  try {
    hkdfKey = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveKey"]);
  } finally {
    secret.fill(0);
  }
  return Promise.all(roles.map((sender) =>
    crypto.subtle.deriveKey(
      { name: "HKDF", hash: "SHA-256", salt: digest, info: encode(JSON.stringify([protocol, sender])) },
      hkdfKey,
      { name: "AES-GCM", length: 256 },
      false,
      [sender === role ? "encrypt" : "decrypt"]
    )
  ));
}

function cipherParams(digest, sender, kind, expiresAt) {
  const sequence = kind === "confirm" ? 0 : 1;
  const iv = new Uint8Array(12);
  // There is a fresh key per attempt and sender, with one seal per sequence.
  iv[11] = sequence;
  const recipient = sender === "host" ? "guest" : "host";
  const additionalData = encode(JSON.stringify([digest, sender, recipient, kind, sequence, expiresAt]));
  return { name: "AES-GCM", iv, additionalData, tagLength: 128 };
}

export async function startAttempt({
  scope,
  role,
  readAdmission,
  onFallback = () => {},
  lifetimeMs = 180_000,
  now = Date.now,
  monotonicNow = () => performance.now()
}) {
  const seat = roles.indexOf(role);
  if (seat < 0 || !Number.isSafeInteger(lifetimeMs) || lifetimeMs < 1 || lifetimeMs > 180_000) {
    throw new Error("Configuración inválida");
  }
  const binding = scopeFields.map((field) => scope[field]);
  const startedAt = now();
  const startedMonotonic = monotonicNow();
  const deadline = startedAt + lifetimeMs;
  const currentTime = () => Math.max(now(), startedAt + Math.floor(monotonicNow() - startedMonotonic));
  const peer = roles[1 - seat];
  let phase = "key";
  let keys;
  let privateKey;
  let digest;
  let fingerprint;
  let busy = false;
  let timer;

  function end(reason) {
    if (phase === "closed") return;
    phase = "closed";
    keys = undefined;
    privateKey = undefined;
    digest = undefined;
    fingerprint = undefined;
    clearTimeout(timer);
    if (reason) onFallback(reason);
  }

  function requireActive() {
    if (phase === "closed") throw new Error();
    if (currentTime() >= deadline) {
      end("Intento vencido");
      throw new Error();
    }
    const current = readAdmission();
    if (!current || !scopeFields.every((field, index) => current[field] === binding[index]) ||
        current.hostConsent !== true || current.guestConsent !== true) {
      end("Admisión o consentimiento vencido");
      throw new Error();
    }
  }

  async function run(action) {
    if (busy) throw new Error("Operación en curso");
    busy = true;
    try {
      requireActive();
      return await action();
    } catch {
      end("Señalización rechazada");
      throw new Error("Señalización no disponible");
    } finally {
      busy = false;
    }
  }

  const hello = await run(async () => {
    const pair = await crypto.subtle.generateKey(curve, false, ["deriveBits"]);
    const ownKey = base64(await crypto.subtle.exportKey("raw", pair.publicKey));
    requireActive();
    privateKey = pair.privateKey;
    return JSON.stringify(["key", role, ownKey]);
  });

  function check() {
    try {
      requireActive();
      return true;
    } catch {
      end("Señalización rechazada");
      return false;
    }
  }

  function scheduleEnd() {
    timer = setTimeout(() => {
      if (check()) scheduleEnd();
    }, Math.max(0, deadline - currentTime()));
  }
  scheduleEnd();

  async function seal(kind, plaintext) {
    const expiresAt = Math.min(currentTime() + envelopeLifetimeMs, deadline);
    const ciphertext = await crypto.subtle.encrypt(cipherParams(digest, role, kind, expiresAt), keys[seat], plaintext);
    requireActive();
    if (currentTime() >= expiresAt) throw new Error();
    return JSON.stringify([kind, expiresAt, base64(ciphertext)]);
  }

  return {
    hello,
    check,
    cancel: () => end("Consentimiento revocado"),
    pair: (token) => run(async () => {
      const [kind, sender, peerKey] = parse(token);
      const ownKey = parse(hello)[2];
      if (phase !== "key" || kind !== "key" || sender !== peer || peerKey === ownKey) throw new Error();
      const raw = bytesFromBase64(peerKey);
      if (raw.byteLength !== 65 || raw[0] !== 4) throw new Error();
      const publicKey = await crypto.subtle.importKey("raw", raw, curve, false, []);
      const orderedKeys = seat === 0 ? [ownKey, peerKey] : [peerKey, ownKey];
      const transcript = [protocol, ...binding, ["host", orderedKeys[0]], ["guest", orderedKeys[1]]];
      const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", encode(JSON.stringify(transcript))));
      requireActive();
      const derived = await deriveKeys(privateKey, publicKey, hash, role);
      requireActive();
      keys = derived;
      privateKey = undefined;
      digest = hex(hash);
      fingerprint = hex(hash.subarray(0, 16));
      phase = "compare";
      return fingerprint;
    }),
    confirm: (observedFingerprint) => run(async () => {
      if (phase !== "compare" || observedFingerprint !== fingerprint) throw new Error();
      const token = await seal("confirm", encode(protocol));
      phase = "proof";
      return token;
    }),
    send: (description) => run(async () => {
      const isOffer = role === "host";
      if (phase !== (isOffer ? "offer" : "answer") || typeof description !== "string" ||
          !description || description.length > maxDescription) throw new Error();
      const plaintext = encode(description);
      if (plaintext.byteLength > maxDescription) throw new Error();
      const token = await seal(isOffer ? "offer" : "answer", plaintext);
      if (isOffer) {
        phase = "answer";
      } else {
        end();
      }
      return token;
    }),
    receive: (token) => run(async () => {
      const [kind, expiresAt, body] = parse(token);
      const expectedPhase = role === "host" ? "answer" : "offer";
      const expectedKind = phase === "proof" ? "confirm" : expectedPhase;
      const receivedAt = currentTime();
      if ((phase !== "proof" && phase !== expectedPhase) || kind !== expectedKind ||
          !Number.isSafeInteger(expiresAt) || expiresAt <= receivedAt || expiresAt > receivedAt + envelopeLifetimeMs) {
        throw new Error();
      }
      const ciphertext = bytesFromBase64(body);
      if (ciphertext.byteLength <= 16 || ciphertext.byteLength > maxDescription + 16) throw new Error();
      const plaintext = await crypto.subtle.decrypt(cipherParams(digest, peer, kind, expiresAt), keys[1 - seat], ciphertext);
      requireActive();
      if (currentTime() >= expiresAt) throw new Error();
      const clearBytes = new Uint8Array(plaintext);
      let text;
      try {
        text = decode(clearBytes);
      } finally {
        clearBytes.fill(0);
      }
      if (kind === "confirm") {
        if (text !== protocol) throw new Error();
        phase = "offer";
        return { kind };
      }
      if (kind === "offer") {
        phase = "answer";
      } else {
        end();
      }
      return { kind, text };
    })
  };
}
