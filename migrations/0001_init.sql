-- Hadanaty D1 schema. Mirrors the .NET EF Core model exactly:
-- same table names, same snake_case columns, same unique indexes.

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  phone TEXT,
  is_platform_owner INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_users_email_lower ON users(lower(email));

CREATE TABLE nurseries (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  subdomain TEXT,
  phone TEXT,
  address TEXT,
  city TEXT DEFAULT 'القاهرة',
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_nurseries_subdomain ON nurseries(subdomain);

CREATE TABLE nursery_memberships (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  nursery_id TEXT NOT NULL,
  role TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_memberships_user_nursery_role ON nursery_memberships(user_id, nursery_id, role);
CREATE INDEX idx_memberships_nursery ON nursery_memberships(nursery_id);

CREATE TABLE saas_plans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  max_children INTEGER NOT NULL,
  monthly_price_piastres INTEGER NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE nursery_subscriptions (
  id TEXT PRIMARY KEY,
  nursery_id TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  status TEXT NOT NULL,
  start_date TEXT NOT NULL,
  current_period_end TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_subscriptions_nursery ON nursery_subscriptions(nursery_id);
CREATE INDEX idx_subscriptions_plan ON nursery_subscriptions(plan_id);

CREATE TABLE subscription_payments (
  id TEXT PRIMARY KEY,
  nursery_id TEXT NOT NULL,
  amount_piastres INTEGER NOT NULL,
  payment_date TEXT NOT NULL,
  payment_method TEXT NOT NULL,
  reference_no TEXT NOT NULL,
  notes TEXT,
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE classrooms (
  id TEXT PRIMARY KEY,
  nursery_id TEXT NOT NULL,
  name TEXT NOT NULL,
  capacity INTEGER NOT NULL DEFAULT 15,
  min_age_months INTEGER DEFAULT 12,
  max_age_months INTEGER DEFAULT 48,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_classrooms_nursery ON classrooms(nursery_id);

CREATE TABLE teacher_classroom_assignments (
  id TEXT PRIMARY KEY,
  nursery_id TEXT NOT NULL,
  teacher_user_id TEXT NOT NULL,
  classroom_id TEXT NOT NULL,
  assigned_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_assignments_teacher_room ON teacher_classroom_assignments(teacher_user_id, classroom_id);
CREATE INDEX idx_assignments_room ON teacher_classroom_assignments(classroom_id);

CREATE TABLE children (
  id TEXT PRIMARY KEY,
  nursery_id TEXT NOT NULL,
  classroom_id TEXT,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  date_of_birth TEXT NOT NULL,
  gender TEXT NOT NULL,
  enrollment_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  allergies TEXT,
  medical_notes TEXT,
  emergency_contact_phone TEXT,
  emergency_contact_name TEXT,
  home_lat REAL,
  home_lng REAL,
  home_label TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_children_nursery_status ON children(nursery_id, status);
CREATE INDEX idx_children_room ON children(classroom_id);

CREATE TABLE parent_child_links (
  id TEXT PRIMARY KEY,
  nursery_id TEXT NOT NULL,
  parent_user_id TEXT NOT NULL,
  child_id TEXT NOT NULL,
  relationship TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_parent_links ON parent_child_links(parent_user_id, child_id);

CREATE TABLE authorized_pickups (
  id TEXT PRIMARY KEY,
  child_id TEXT NOT NULL,
  nursery_id TEXT NOT NULL,
  name TEXT NOT NULL,
  relationship TEXT NOT NULL,
  phone TEXT NOT NULL,
  national_id TEXT,
  is_primary INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE attendance_records (
  id TEXT PRIMARY KEY,
  nursery_id TEXT NOT NULL,
  child_id TEXT NOT NULL,
  classroom_id TEXT NOT NULL,
  date TEXT NOT NULL,
  status TEXT NOT NULL,
  check_in_time TEXT,
  check_out_time TEXT,
  pickup_person_name TEXT,
  checked_out_by_user_id TEXT,
  notes TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_attendance_child_date ON attendance_records(child_id, date);
CREATE INDEX idx_attendance_nursery_date ON attendance_records(nursery_id, date);

CREATE TABLE daily_reports (
  id TEXT PRIMARY KEY,
  nursery_id TEXT NOT NULL,
  child_id TEXT NOT NULL,
  classroom_id TEXT NOT NULL,
  date TEXT NOT NULL,
  mood TEXT NOT NULL,
  meals_summary TEXT NOT NULL,
  nap_minutes INTEGER,
  activities_summary TEXT NOT NULL,
  individual_notes TEXT,
  teacher_user_id TEXT NOT NULL,
  published_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_reports_child_date ON daily_reports(child_id, date);
CREATE INDEX idx_reports_nursery_date ON daily_reports(nursery_id, date);

CREATE TABLE announcements (
  id TEXT PRIMARY KEY,
  nursery_id TEXT NOT NULL,
  classroom_id TEXT,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  author_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_announcements_nursery ON announcements(nursery_id);

CREATE TABLE announcement_reads (
  id TEXT PRIMARY KEY,
  announcement_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  read_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_announcement_reads ON announcement_reads(announcement_id, user_id);

CREATE TABLE absence_notices (
  id TEXT PRIMARY KEY,
  nursery_id TEXT NOT NULL,
  child_id TEXT NOT NULL,
  parent_user_id TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'submitted',
  created_at TEXT NOT NULL
);
CREATE INDEX idx_absence_nursery ON absence_notices(nursery_id);

CREATE TABLE contact_change_requests (
  id TEXT PRIMARY KEY,
  nursery_id TEXT NOT NULL,
  child_id TEXT NOT NULL,
  parent_user_id TEXT NOT NULL,
  requested_data_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  reviewed_by_user_id TEXT,
  review_notes TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_contact_requests_nursery_status ON contact_change_requests(nursery_id, status);

CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY,
  nursery_id TEXT,
  user_id TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  details_json TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_audit_nursery_created ON audit_logs(nursery_id, created_at);

CREATE TABLE child_fee_invoices (
  id TEXT PRIMARY KEY,
  nursery_id TEXT NOT NULL,
  child_id TEXT NOT NULL,
  invoice_number TEXT NOT NULL,
  title TEXT NOT NULL,
  amount_piastres INTEGER NOT NULL,
  due_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'unpaid',
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_invoices_number ON child_fee_invoices(invoice_number);
CREATE INDEX idx_invoices_nursery_status_due ON child_fee_invoices(nursery_id, status, due_date);
CREATE INDEX idx_invoices_nursery_created ON child_fee_invoices(nursery_id, created_at);
CREATE INDEX idx_invoices_child ON child_fee_invoices(child_id);

CREATE TABLE child_fee_payments (
  id TEXT PRIMARY KEY,
  nursery_id TEXT NOT NULL,
  invoice_id TEXT NOT NULL,
  receipt_number TEXT NOT NULL,
  amount_piastres INTEGER NOT NULL,
  payment_date TEXT NOT NULL,
  payment_method TEXT NOT NULL,
  reference_no TEXT,
  recorded_by_user_id TEXT NOT NULL,
  is_reversal INTEGER NOT NULL DEFAULT 0,
  reversal_reason TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_payments_receipt ON child_fee_payments(receipt_number);
CREATE INDEX idx_payments_invoice ON child_fee_payments(invoice_id);
CREATE INDEX idx_payments_nursery_created ON child_fee_payments(nursery_id, created_at);

CREATE TABLE trips (
  id TEXT PRIMARY KEY,
  nursery_id TEXT NOT NULL,
  driver_user_id TEXT NOT NULL,
  vehicle_label TEXT,
  status TEXT NOT NULL DEFAULT 'not_started',
  direction TEXT NOT NULL DEFAULT 'to_home',
  started_at TEXT,
  ended_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_trips_nursery_created ON trips(nursery_id, created_at);

CREATE TABLE trip_children (
  id TEXT PRIMARY KEY,
  nursery_id TEXT NOT NULL,
  trip_id TEXT NOT NULL,
  child_id TEXT NOT NULL,
  home_lat REAL,
  home_lng REAL,
  home_label TEXT
);
CREATE UNIQUE INDEX idx_trip_children_trip_child ON trip_children(trip_id, child_id);
CREATE INDEX idx_trip_children_child ON trip_children(child_id);

CREATE TABLE trip_positions (
  id TEXT PRIMARY KEY,
  nursery_id TEXT NOT NULL,
  trip_id TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  recorded_at TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'gps'
);
CREATE INDEX idx_trip_positions_trip_recorded ON trip_positions(trip_id, recorded_at);

-- Plans only on an empty database. The platform owner is created from secrets
-- (first login bootstrap is blocked; use `npm run cf:seed-owner`).
INSERT OR IGNORE INTO saas_plans (id, name, max_children, monthly_price_piastres, is_active) VALUES
  ('plan-starter', 'الباقة الأساسية (Starter)', 15, 120000, 1),
  ('plan-standard', 'الباقة المتقدمة (Standard)', 30, 220000, 1),
  ('plan-pro', 'الباقة الاحترافية (Pro)', 60, 380000, 1);
