const AUDIENCE = "carrera-cloudflare-relay-v1";
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const EPOCH = /^[0-9a-f-]{36}$/;
export const MAX_LEASE_MS = 30_000;
export const MAX_TOKEN_LENGTH = 2048;

function decode(value) {
  return Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")), (character) => character.charCodeAt(0));
}

function seat(value) {
  return value && id(value.id) && revision(value.revision) && Object.keys(value).length === 2;
}

function id(value) {
  return typeof value === "string" && ID.test(value);
}

function revision(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function validClaims(claims, kind, now) {
  if (!claims || claims.v !== 1 || claims.aud !== AUDIENCE || claims.kind !== kind || !id(claims.room) ||
      !id(claims.race) || !id(claims.attempt) || !Number.isSafeInteger(claims.exp) ||
      claims.exp <= now || claims.exp > now + MAX_LEASE_MS) return false;

  if (kind === "arm") {
    const { host, guest } = claims.seats ?? {};
    return seat(host) && seat(guest) && host.id !== guest.id && Object.keys(claims.seats).length === 2 &&
      Object.keys(claims).length === 8;
  }
  if (kind === "join") {
    return (claims.role === "host" || claims.role === "guest") && id(claims.seat) && revision(claims.revision) &&
      typeof claims.epoch === "string" && EPOCH.test(claims.epoch) && Object.keys(claims).length === 11;
  }
  return Object.keys(claims).length === 7;
}

export async function verifyCapability(token, kind, publicKey) {
  if (!token || token.length > MAX_TOKEN_LENGTH) return null;
  const match = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{86})$/.exec(token);
  if (!match) return null;
  const [, encodedClaims, signature] = match;
  const key = await crypto.subtle.importKey("spki", decode(publicKey), "Ed25519", false, ["verify"]);
  try {
    const valid = await crypto.subtle.verify("Ed25519", key, decode(signature), new TextEncoder().encode(encodedClaims));
    if (!valid) return null;
    const claims = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(decode(encodedClaims)));
    return validClaims(claims, kind, Date.now()) ? claims : null;
  } catch {
    return null;
  }
}
