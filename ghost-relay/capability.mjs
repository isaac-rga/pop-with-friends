export const GHOST_PROTOCOL = "carrera-ghost-v1";

export async function verifyGhostCapability(token, publicKey) {
  if (typeof token !== "string" || token.length > 2048 || typeof publicKey !== "string") return null;
  try {
    const decode = (value) => Uint8Array.fromBase64(value, { alphabet: "base64url" });
    const [payload, signature, extra] = token.split(".");
    if (!payload || !signature || extra !== undefined) return null;
    const key = await crypto.subtle.importKey("spki", decode(publicKey), "Ed25519", false, ["verify"]);
    if (!await crypto.subtle.verify("Ed25519", key, decode(signature), new TextEncoder().encode(payload))) return null;
    const claims = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(decode(payload)));
    const now = Date.now();
    if (Object.keys(claims).length !== 11 || claims.v !== 1 || claims.aud !== "carrera-ghost-wss-v1" ||
        !/^[0-9a-f]{64}$/.test(claims.room) || !/^[A-Za-z0-9_-]{22}$/.test(claims.race) ||
        !/^[0-9a-f]{64}$/.test(claims.seat) || !["host", "guest"].includes(claims.role) || claims.level !== 1 ||
        !Number.isSafeInteger(claims.revision) || claims.revision < 0 ||
        !Number.isSafeInteger(claims.start) || claims.start > now ||
        !Number.isSafeInteger(claims.exp) || claims.exp <= now || claims.exp > now + 4000 ||
        typeof claims.site !== "string" || URL.parse(claims.site)?.origin !== claims.site || !claims.site.startsWith("https://")) return null;
    return claims;
  } catch {
    return null;
  }
}
