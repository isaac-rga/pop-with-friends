CREATE TABLE carrera_trial_admission (
  slot INTEGER PRIMARY KEY CHECK (slot = 1),
  host_invitation TEXT NOT NULL CHECK (length(host_invitation) = 64 AND host_invitation NOT GLOB '*[^0-9a-f]*'),
  guest_invitation TEXT NOT NULL CHECK (length(guest_invitation) = 64 AND guest_invitation NOT GLOB '*[^0-9a-f]*'),
  expires_at INTEGER NOT NULL CHECK (typeof(expires_at) = 'integer' AND expires_at > 0),
  room_id TEXT,
  CHECK (host_invitation <> guest_invitation)
);
--> statement-breakpoint
CREATE INDEX carrera_rooms_trial_expiration ON carrera_rooms (expires_at)
WHERE json_extract(state, '$.trialRoom') = 1;
