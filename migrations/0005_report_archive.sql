ALTER TABLE daily_reports ADD COLUMN is_archived INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_reports_nursery_archived_date ON daily_reports(nursery_id, is_archived, date);
