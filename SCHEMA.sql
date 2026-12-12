-- ============================================================
-- Hadanaty (حضانتي) — SQLite schema
-- 23 tables. Same definition as server/db/database.ts.
-- Run on an empty database: sqlite3 data/new.db < SCHEMA.sql
-- ============================================================

PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

-- ------------------------------------------------------------
-- 1. المنصة والاشتراكات (SaaS)
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  phone TEXT,
  is_platform_owner INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS nurseries (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  subdomain TEXT UNIQUE,
  phone TEXT,
  address TEXT,
  city TEXT DEFAULT 'القاهرة',
  status TEXT NOT NULL DEFAULT 'active',            -- active | past_due | suspended
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS nursery_memberships (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  nursery_id TEXT NOT NULL REFERENCES nurseries(id) ON DELETE CASCADE,
  role TEXT NOT NULL,                               -- admin | teacher | parent | driver
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  UNIQUE(user_id, nursery_id, role)
);

CREATE TABLE IF NOT EXISTS saas_plans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  max_children INTEGER NOT NULL,
  monthly_price_piastres INTEGER NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS nursery_subscriptions (
  id TEXT PRIMARY KEY,
  nursery_id TEXT UNIQUE NOT NULL REFERENCES nurseries(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL REFERENCES saas_plans(id),
  status TEXT NOT NULL,                             -- trial | active | past_due | suspended
  start_date TEXT NOT NULL,
  current_period_end TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS subscription_payments (
  id TEXT PRIMARY KEY,
  nursery_id TEXT NOT NULL REFERENCES nurseries(id) ON DELETE CASCADE,
  amount_piastres INTEGER NOT NULL,
  payment_date TEXT NOT NULL,
  payment_method TEXT NOT NULL,
  reference_no TEXT NOT NULL,
  notes TEXT,
  created_by_user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);

-- ------------------------------------------------------------
-- 2. الفصول والأطفال
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS classrooms (
  id TEXT PRIMARY KEY,
  nursery_id TEXT NOT NULL REFERENCES nurseries(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  capacity INTEGER NOT NULL DEFAULT 15,
  min_age_months INTEGER DEFAULT 12,
  max_age_months INTEGER DEFAULT 48,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS teacher_classroom_assignments (
  id TEXT PRIMARY KEY,
  nursery_id TEXT NOT NULL REFERENCES nurseries(id) ON DELETE CASCADE,
  teacher_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  classroom_id TEXT NOT NULL REFERENCES classrooms(id) ON DELETE CASCADE,
  assigned_at TEXT NOT NULL,
  UNIQUE(teacher_user_id, classroom_id)
);

CREATE TABLE IF NOT EXISTS children (
  id TEXT PRIMARY KEY,
  nursery_id TEXT NOT NULL REFERENCES nurseries(id) ON DELETE CASCADE,
  classroom_id TEXT REFERENCES classrooms(id) ON DELETE SET NULL,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  date_of_birth TEXT NOT NULL,
  gender TEXT NOT NULL,
  enrollment_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',            -- active | archived
  allergies TEXT,
  medical_notes TEXT,
  emergency_contact_phone TEXT,
  emergency_contact_name TEXT,
  home_lat REAL,
  home_lng REAL,
  home_label TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS parent_child_links (
  id TEXT PRIMARY KEY,
  nursery_id TEXT NOT NULL REFERENCES nurseries(id) ON DELETE CASCADE,
  parent_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  child_id TEXT NOT NULL REFERENCES children(id) ON DELETE CASCADE,
  relationship TEXT NOT NULL,                       -- father | mother | guardian
  created_at TEXT NOT NULL,
  UNIQUE(parent_user_id, child_id)
);

CREATE TABLE IF NOT EXISTS authorized_pickups (
  id TEXT PRIMARY KEY,
  child_id TEXT NOT NULL REFERENCES children(id) ON DELETE CASCADE,
  nursery_id TEXT NOT NULL REFERENCES nurseries(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  relationship TEXT NOT NULL,
  phone TEXT NOT NULL,
  national_id TEXT,
  is_primary INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

-- ------------------------------------------------------------
-- 3. الحضور والتقارير ومخاطبة أولياء الأمور
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS attendance_records (
  id TEXT PRIMARY KEY,
  nursery_id TEXT NOT NULL REFERENCES nurseries(id) ON DELETE CASCADE,
  child_id TEXT NOT NULL REFERENCES children(id) ON DELETE CASCADE,
  classroom_id TEXT NOT NULL REFERENCES classrooms(id) ON DELETE CASCADE,
  date TEXT NOT NULL,                               -- YYYY-MM-DD
  status TEXT NOT NULL,                             -- present | absent | late | excused
  check_in_time TEXT,
  check_out_time TEXT,
  pickup_person_name TEXT,
  checked_out_by_user_id TEXT REFERENCES users(id),
  notes TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(child_id, date)
);

CREATE TABLE IF NOT EXISTS daily_reports (
  id TEXT PRIMARY KEY,
  nursery_id TEXT NOT NULL REFERENCES nurseries(id) ON DELETE CASCADE,
  child_id TEXT NOT NULL REFERENCES children(id) ON DELETE CASCADE,
  classroom_id TEXT NOT NULL REFERENCES classrooms(id) ON DELETE CASCADE,
  date TEXT NOT NULL,                               -- YYYY-MM-DD
  mood TEXT NOT NULL,
  meals_summary TEXT NOT NULL,
  nap_minutes INTEGER DEFAULT 0,
  activities_summary TEXT NOT NULL,
  individual_notes TEXT,
  teacher_user_id TEXT NOT NULL REFERENCES users(id),
  published_at TEXT NOT NULL,
  UNIQUE(child_id, date)
);

CREATE TABLE IF NOT EXISTS announcements (
  id TEXT PRIMARY KEY,
  nursery_id TEXT NOT NULL REFERENCES nurseries(id) ON DELETE CASCADE,
  classroom_id TEXT REFERENCES classrooms(id) ON DELETE CASCADE, -- NULL = إعلان عام
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  author_user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS announcement_reads (
  id TEXT PRIMARY KEY,
  announcement_id TEXT NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read_at TEXT NOT NULL,
  UNIQUE(announcement_id, user_id)
);

CREATE TABLE IF NOT EXISTS absence_notices (
  id TEXT PRIMARY KEY,
  nursery_id TEXT NOT NULL REFERENCES nurseries(id) ON DELETE CASCADE,
  child_id TEXT NOT NULL REFERENCES children(id) ON DELETE CASCADE,
  parent_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'submitted',         -- submitted | acknowledged
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS contact_change_requests (
  id TEXT PRIMARY KEY,
  nursery_id TEXT NOT NULL REFERENCES nurseries(id) ON DELETE CASCADE,
  child_id TEXT NOT NULL REFERENCES children(id) ON DELETE CASCADE,
  parent_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  requested_data_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',           -- pending | approved | rejected
  reviewed_by_user_id TEXT REFERENCES users(id),
  review_notes TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  nursery_id TEXT REFERENCES nurseries(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  details_json TEXT,
  created_at TEXT NOT NULL
);

-- ------------------------------------------------------------
-- 4. المال: فواتير رسوم الأطفال
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS child_fee_invoices (
  id TEXT PRIMARY KEY,
  nursery_id TEXT NOT NULL REFERENCES nurseries(id) ON DELETE CASCADE,
  child_id TEXT NOT NULL REFERENCES children(id) ON DELETE CASCADE,
  invoice_number TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  amount_piastres INTEGER NOT NULL,
  due_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'unpaid',            -- unpaid | partial | paid
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS child_fee_payments (
  id TEXT PRIMARY KEY,
  nursery_id TEXT NOT NULL REFERENCES nurseries(id) ON DELETE CASCADE,
  invoice_id TEXT NOT NULL REFERENCES child_fee_invoices(id) ON DELETE CASCADE,
  receipt_number TEXT NOT NULL UNIQUE,
  amount_piastres INTEGER NOT NULL,
  payment_date TEXT NOT NULL,
  payment_method TEXT NOT NULL,
  reference_no TEXT,
  recorded_by_user_id TEXT NOT NULL REFERENCES users(id),
  is_reversal INTEGER NOT NULL DEFAULT 0,           -- 1 = سطر عكسي يلغي سداداً سابقاً
  reversal_reason TEXT,
  created_at TEXT NOT NULL
);

-- ------------------------------------------------------------
-- 5. النقل وتتبع الحافلة
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS trips (
  id TEXT PRIMARY KEY,
  nursery_id TEXT NOT NULL REFERENCES nurseries(id) ON DELETE CASCADE,
  driver_user_id TEXT NOT NULL REFERENCES users(id),
  vehicle_label TEXT,
  status TEXT NOT NULL DEFAULT 'not_started',       -- not_started | on_the_way | arrived
  direction TEXT NOT NULL DEFAULT 'to_home',        -- to_home | to_nursery
  started_at TEXT,
  ended_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS trip_children (
  id TEXT PRIMARY KEY,
  nursery_id TEXT NOT NULL REFERENCES nurseries(id) ON DELETE CASCADE,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  child_id TEXT NOT NULL REFERENCES children(id) ON DELETE CASCADE,
  home_lat REAL,
  home_lng REAL,
  home_label TEXT,
  UNIQUE(trip_id, child_id)
);

CREATE TABLE IF NOT EXISTS trip_positions (
  id TEXT PRIMARY KEY,
  nursery_id TEXT NOT NULL REFERENCES nurseries(id) ON DELETE CASCADE,
  trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  recorded_at TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'gps'                -- gps | demo
);

-- ------------------------------------------------------------
-- 6. الفهارس
-- ------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_trip_positions_trip ON trip_positions(trip_id, recorded_at);
CREATE INDEX IF NOT EXISTS idx_trip_children_child ON trip_children(child_id);
CREATE INDEX IF NOT EXISTS idx_attendance_nursery_date ON attendance_records(nursery_id, date);
CREATE INDEX IF NOT EXISTS idx_children_room_status ON children(nursery_id, classroom_id, status);
CREATE INDEX IF NOT EXISTS idx_invoices_status_due ON child_fee_invoices(nursery_id, status, due_date);
CREATE INDEX IF NOT EXISTS idx_invoices_child ON child_fee_invoices(child_id);
CREATE INDEX IF NOT EXISTS idx_payments_invoice ON child_fee_payments(invoice_id);
CREATE INDEX IF NOT EXISTS idx_audit_nursery_created ON audit_logs(nursery_id, created_at);
