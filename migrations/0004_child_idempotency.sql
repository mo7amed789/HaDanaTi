ALTER TABLE children ADD COLUMN idempotency_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_children_nursery_idempotency ON children(nursery_id, idempotency_key);
