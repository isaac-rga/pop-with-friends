ALTER TABLE carrera_rooms ADD COLUMN created_at INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
CREATE INDEX carrera_rooms_creation ON carrera_rooms (created_at);
