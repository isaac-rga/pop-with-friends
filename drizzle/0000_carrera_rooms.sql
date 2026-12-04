CREATE TABLE carrera_rooms (
  id TEXT PRIMARY KEY NOT NULL,
  state TEXT NOT NULL CHECK (json_valid(state)),
  version INTEGER NOT NULL DEFAULT 0,
  host_seat TEXT,
  guest_seat TEXT,
  expires_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX carrera_rooms_host_seat ON carrera_rooms (host_seat);
--> statement-breakpoint
CREATE UNIQUE INDEX carrera_rooms_guest_seat ON carrera_rooms (guest_seat);
--> statement-breakpoint
CREATE INDEX carrera_rooms_expiration ON carrera_rooms (expires_at);
