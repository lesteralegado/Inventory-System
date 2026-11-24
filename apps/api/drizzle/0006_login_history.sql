CREATE TABLE login_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid REFERENCES users(id),
  request_id uuid,
  outcome text NOT NULL CHECK (outcome IN (
    'accepted', 'rejected', 'account_locked', 'locked_rejection'
  )),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
--> statement-breakpoint
CREATE INDEX login_history_occurred_at_idx ON login_history (occurred_at);
--> statement-breakpoint
ALTER TABLE login_history ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON login_history FROM PUBLIC, inventory_app;
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON login_history FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON login_history FROM authenticated;
  END IF;
END $$;
--> statement-breakpoint
GRANT INSERT (user_id, request_id, outcome) ON login_history TO inventory_app;
--> statement-breakpoint
CREATE POLICY login_history_append ON login_history FOR INSERT TO inventory_app
  WITH CHECK (true);
