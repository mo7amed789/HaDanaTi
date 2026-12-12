CREATE TABLE IF NOT EXISTS nursery_settings (
  nursery_id TEXT PRIMARY KEY,
  monthly_child_fee_piastres INTEGER NOT NULL DEFAULT 0,
  proration_enabled INTEGER NOT NULL DEFAULT 1,
  invoice_due_day INTEGER NOT NULL DEFAULT 1,
  workdays_json TEXT NOT NULL DEFAULT '[0,1,2,3,4]',
  holidays_json TEXT NOT NULL DEFAULT '[]',
  timezone TEXT NOT NULL DEFAULT 'Africa/Cairo',
  attendance_start_time TEXT NOT NULL DEFAULT '07:00',
  attendance_end_time TEXT NOT NULL DEFAULT '16:00',
  allow_late_attendance INTEGER NOT NULL DEFAULT 1,
  allow_parent_pickup INTEGER NOT NULL DEFAULT 1,
  notification_preferences_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
);

ALTER TABLE children ADD COLUMN monthly_fee_override_piastres INTEGER;
ALTER TABLE classrooms ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;
ALTER TABLE classrooms ADD COLUMN idempotency_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_classrooms_nursery_idempotency ON classrooms(nursery_id, idempotency_key);

ALTER TABLE child_fee_invoices ADD COLUMN billing_period TEXT;
ALTER TABLE child_fee_invoices ADD COLUMN is_automatic INTEGER NOT NULL DEFAULT 0;
ALTER TABLE child_fee_invoices ADD COLUMN period_start TEXT;
ALTER TABLE child_fee_invoices ADD COLUMN period_end TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_child_billing_period ON child_fee_invoices(nursery_id, child_id, billing_period);
