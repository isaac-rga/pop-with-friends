"use strict";

const { RoomError, randomToken } = require("../shared/rooms.mjs");

const DESCRIPTION_BYTES = 6144;
const DESCRIPTION_TTL_MS = 4000;
const NEGOTIATION_MS = 8000;
const REQUESTS_PER_SECOND = 24;

function racing(member) {
  return member.connected && member.markMs === undefined;
}

function isDataDescription(sdp) {
  if (typeof sdp !== "string" || Buffer.byteLength(sdp) > DESCRIPTION_BYTES ||
      /[\x00-\x09\x0b\x0c\x0e-\x1f\x7f]|\r(?!\n)/.test(sdp)) {
    return false;
  }
  const lines = sdp.split(/\r?\n/);
  const media = lines.filter((line) => line.startsWith("m="));
  const candidates = lines.filter((line) => line.startsWith("a=candidate:"));
  return lines[0] === "v=0" && media.length === 1 &&
    /^m=application \d+ UDP\/DTLS\/SCTP webrtc-datachannel$/.test(media[0]) &&
    candidates.every((line) => /^a=candidate:\S+ \d+ (udp|tcp) \d+ \S+ \d+ typ host(?: |$)/i.test(line));
}

function wrongAttempt() {
  return new RoomError(409, "wrong_attempt", "La señal no corresponde a esta conexión directa.");
}

function createGhostSignaling(rooms) {
  let trial;
  let attempt;
  const consent = new Map();
  const requests = new Map();
  const accepted = (token) => consent.get(token)?.accepted === true;

  function closeAttempt() {
    attempt.stage = "closed";
    attempt.mail = null;
  }

  function sweep(now = rooms.now()) {
    if (!trial || (!consent.size && !requests.size && !attempt)) {
      return;
    }
    rooms.advance(trial, now);
    const live = new Set(trial.timedOut ? [] : trial.members.filter(racing).map((seat) => seat.memberToken));
    for (const token of consent.keys()) {
      if (!live.has(token)) {
        consent.delete(token);
      }
    }
    for (const [token, window] of requests) {
      if (!live.has(token) || now >= window.until) {
        requests.delete(token);
      }
    }
    if (attempt && attempt.stage !== "closed" &&
        (!attempt.seats.every(accepted) ||
          (attempt.stage !== "established" && now >= attempt.until) ||
          (attempt.mail && now >= attempt.mail.until))) {
      closeAttempt();
    }
  }

  function limit(token, now) {
    const window = requests.get(token) ?? { count: 0, until: now + 1000 };
    if (window.count >= REQUESTS_PER_SECOND) {
      throw new RoomError(429, "signal_limit", "Demasiadas solicitudes de conexión directa.");
    }
    window.count++;
    requests.set(token, window);
  }

  function authorize(token) {
    const seat = rooms.authorize(token);
    if (seat.room !== trial) {
      throw new RoomError(404, "not_found", "Ruta no disponible.");
    }
    if (!racing(seat.member) || trial.timedOut) {
      throw new RoomError(410, "ghost_unavailable", "Tu intento ya terminó.");
    }
    return seat;
  }

  return {
    designate(room) {
      trial = room;
    },
    authorize,
    sweep,
    handle(token, action, body) {
      const { member, now } = authorize(token);
      sweep(now);
      if (action !== "close" && !(action === "consent" && body.accepted === false)) {
        limit(token, now);
      }
      if (action === "consent") {
        if (typeof body.accepted !== "boolean" || !Number.isSafeInteger(body.revision) || body.revision <= 0) {
          throw new RoomError(400, "invalid_request", "Indica si aceptas la conexión directa.");
        }
        const previous = consent.get(token);
        if (previous && (body.revision < previous.revision ||
            (body.revision === previous.revision && body.accepted !== previous.accepted))) {
          throw new RoomError(409, "stale_consent", "Tu elección ya cambió.");
        }
        consent.set(token, body);
        if (!body.accepted) {
          sweep(now);
        }
        return {};
      }
      if (!trial.started || trial.raceId !== body.raceId) {
        throw new RoomError(409, "wrong_race", "La señal no corresponde a esta Carrera.");
      }
      const bootstrap = action === "poll" && body.attemptId === null;
      if (!bootstrap && (!attempt || body.attemptId !== attempt.id)) {
        throw wrongAttempt();
      }
      if (attempt?.stage === "closed") {
        return { closed: true };
      }
      const bothRacing = trial.members.length === 2 && trial.members.every(racing);
      if (!bothRacing) {
        return { closed: true };
      }
      if (!trial.members.every((seat) => accepted(seat.memberToken))) {
        return {};
      }
      attempt ??= {
        id: randomToken(16), seats: trial.members.map((seat) => seat.memberToken),
        stage: "offer", until: now + NEGOTIATION_MS, mail: null
      };
      if (action === "close") {
        closeAttempt();
        return { closed: true };
      }
      if (action === "poll") {
        const mail = attempt.mail;
        return {
          attemptId: attempt.id,
          ...(!bootstrap && mail?.recipient === token ? { description: mail.description } : {})
        };
      }
      if (action === "ack" && attempt.mail?.recipient === token) {
        attempt.stage = attempt.mail.description.type === "offer" ? "answer" : "established";
        attempt.mail = null;
      } else if (action === "ack") {
        throw wrongAttempt();
      } else {
        const sender = action === "offer" ? "host" : "guest";
        if (sender !== member.role || attempt.stage !== action) {
          throw wrongAttempt();
        }
        if (!isDataDescription(body.sdp)) {
          throw new RoomError(400, "invalid_sdp", "Descripción de conexión no válida.");
        }
        attempt.stage = "ack";
        attempt.mail = {
          recipient: attempt.seats.find((seat) => seat !== token),
          description: { type: action, sdp: body.sdp },
          until: now + DESCRIPTION_TTL_MS
        };
      }
      return { attemptId: attempt.id };
    }
  };
}

module.exports = { createGhostSignaling };
