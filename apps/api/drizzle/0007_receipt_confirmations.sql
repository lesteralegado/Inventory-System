ALTER TABLE receipts
  ADD COLUMN confirmation_id uuid,
  ADD COLUMN confirmation_fingerprint text,
  ADD CONSTRAINT receipts_confirmation_pair CHECK (
    (confirmation_id IS NULL) = (confirmation_fingerprint IS NULL)
  );
--> statement-breakpoint
CREATE UNIQUE INDEX receipts_confirmation_idx ON receipts (received_by, confirmation_id)
  WHERE confirmation_id IS NOT NULL;
