CREATE TABLE movement_confirmations (
  actor_id uuid NOT NULL REFERENCES users(id),
  confirmation_id uuid NOT NULL,
  fingerprint text NOT NULL,
  response jsonb NOT NULL,
  PRIMARY KEY (actor_id, confirmation_id)
);
--> statement-breakpoint
REVOKE ALL ON movement_confirmations FROM PUBLIC, inventory_app;
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON movement_confirmations FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON movement_confirmations FROM authenticated;
  END IF;
END $$;
--> statement-breakpoint
GRANT SELECT, INSERT ON movement_confirmations TO inventory_app;
