const CURVE = { name: "ECDH", namedCurve: "P-256" };
const PROTOCOL = "carrera-signal-v1";
const SDP_BYTES = 6144;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export function decodeDirectBytes(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error();
  const bytes = Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")), (ch) => ch.charCodeAt(0));
  if (base64url(bytes) !== value) throw new Error();
  return bytes;
}

function validateSdp(sdp) {
  if (typeof sdp !== "string" || sdp.length > SDP_BYTES) throw new Error();
  const bytes = encoder.encode(sdp);
  const lines = sdp.split(/\r?\n/);
  const media = lines.filter((line) => line.startsWith("m="));
  const candidates = lines.filter((line) => line.startsWith("a=candidate:"));
  if (bytes.length > SDP_BYTES || lines[0] !== "v=0" || media.length !== 1 ||
      !/^m=application \d+ UDP\/DTLS\/SCTP webrtc-datachannel$/.test(media[0]) ||
      !candidates.length || candidates.some((line) => !/ typ (host|srflx)( |$)/.test(line))) throw new Error();
  return bytes;
}

export async function createDirectIdentity() {
  const pair = await crypto.subtle.generateKey(CURVE, false, ["deriveBits"]);
  const publicKey = base64url(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)));
  return {
    publicKey,
    async signaling(scope, role) {
      const { site, room, race, attempt, epoch, revision, exp, seats } = scope;
      const peerRole = role === "host" ? "guest" : "host";
      if (seats[role]?.publicKey !== publicKey || seats[peerRole]?.publicKey === publicKey) throw new Error();
      const peer = await crypto.subtle.importKey("raw", decodeDirectBytes(seats[peerRole].publicKey), CURVE, false, []);
      const transcript = [PROTOCOL, site, room, race, attempt, epoch, revision, exp,
        seats.host.id, seats.host.publicKey, seats.guest.id, seats.guest.publicKey];
      const salt = await crypto.subtle.digest("SHA-256", encoder.encode(JSON.stringify(transcript)));
      const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: peer }, pair.privateKey, 256));
      let material;
      try {
        material = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveKey"]);
      } finally {
        secret.fill(0);
      }
      const offer = role === "host";
      const direction = (hostSends) => hostSends ? ["host", "guest", "offer", 1] : ["guest", "host", "answer", 2];
      const derive = (hostSends, usage) => crypto.subtle.deriveKey({
        name: "HKDF", hash: "SHA-256", salt, info: encoder.encode(JSON.stringify(direction(hostSends)))
      }, material, { name: "AES-GCM", length: 256 }, false, [usage]);
      const [sendKey, receiveKey] = await Promise.all([derive(offer, "encrypt"), derive(!offer, "decrypt")]);
      const params = (iv, hostSends) => ({
        name: "AES-GCM", iv, additionalData: encoder.encode(JSON.stringify([...transcript, ...direction(hostSends)]))
      });
      let sealed = false;
      let opened = false;
      return {
        async seal(sdp) {
          if (sealed) throw new Error();
          sealed = true;
          const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
          const cipher = new Uint8Array(await crypto.subtle.encrypt(params(iv, offer), sendKey, validateSdp(sdp)));
          const envelope = new Uint8Array(IV_BYTES + cipher.length);
          envelope.set(iv);
          envelope.set(cipher, IV_BYTES);
          return base64url(envelope);
        },
        async open(envelope) {
          if (opened || typeof envelope !== "string" || envelope.length > Math.ceil((SDP_BYTES + IV_BYTES + TAG_BYTES) * 4 / 3)) {
            throw new Error();
          }
          opened = true;
          const bytes = decodeDirectBytes(envelope);
          if (bytes.length <= IV_BYTES + TAG_BYTES) throw new Error();
          const sdp = decoder.decode(await crypto.subtle.decrypt(params(bytes.slice(0, IV_BYTES), !offer),
            receiveKey, bytes.slice(IV_BYTES)));
          validateSdp(sdp);
          return sdp;
        }
      };
    }
  };
}
