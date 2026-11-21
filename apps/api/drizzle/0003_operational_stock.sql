GRANT UPDATE (clinic_name, near_expiry_days, adjustment_approval_units,
  adjustment_approval_percent, dpo_name, dpo_email) ON settings TO inventory_app;
--> statement-breakpoint
CREATE INDEX transactions_recent_idx ON transactions (occurred_at DESC, id DESC);
