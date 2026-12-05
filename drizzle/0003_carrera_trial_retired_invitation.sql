CREATE TABLE carrera_trial_retired_invitation (
  invitation TEXT NOT NULL PRIMARY KEY CHECK (length(invitation) = 64 AND invitation NOT GLOB '*[^0-9a-f]*')
) WITHOUT ROWID;
--> statement-breakpoint
CREATE TRIGGER carrera_trial_retire_invitations
AFTER UPDATE OF host_invitation, guest_invitation ON carrera_trial_admission
BEGIN
  INSERT INTO carrera_trial_retired_invitation (invitation) VALUES (OLD.host_invitation), (OLD.guest_invitation);
END;
