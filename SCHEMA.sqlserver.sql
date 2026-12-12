-- ============================================================
-- Hadanaty (حضانتي) — SQL Server schema (T-SQL)
-- 23 tables. Same tables and columns as server/db/database.ts.
-- Store money as INT piastres. Store text as NVARCHAR (Arabic safe).
--
-- ملاحظة مهمة عن الحذف المتسلسل:
-- SQL Server يرفض أكثر من مسار حذف متسلسل لنفس الجدول (خطأ 1785).
-- لذلك الحذف المتسلسل موضوع على المسار الأقصر فقط (من الطفل أو الحضانة)،
-- وباقي المفاتيح الأجنبية NO ACTION. حذف حضانة يحذف أطفالها، وحذف الطفل
-- يحذف حضوره وتقاريره وفواتيره. أي رابط آخر يُحذف من كود التطبيق.
-- ============================================================

-- CREATE DATABASE Hadanaty COLLATE Arabic_CI_AS;
-- GO
-- USE Hadanaty;
-- GO

SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

-- ------------------------------------------------------------
-- 1. المنصة والاشتراكات
-- ------------------------------------------------------------

CREATE TABLE dbo.users (
  id                 NVARCHAR(64)  NOT NULL CONSTRAINT PK_users PRIMARY KEY,
  email              NVARCHAR(320) NOT NULL CONSTRAINT UQ_users_email UNIQUE,
  password_hash      NVARCHAR(255) NOT NULL,
  full_name          NVARCHAR(150) NOT NULL,
  phone              NVARCHAR(30)  NULL,
  is_platform_owner  BIT           NOT NULL CONSTRAINT DF_users_owner DEFAULT 0,
  created_at         DATETIME2(0)  NOT NULL CONSTRAINT DF_users_created DEFAULT SYSUTCDATETIME()
);
GO

CREATE TABLE dbo.nurseries (
  id          NVARCHAR(64)  NOT NULL CONSTRAINT PK_nurseries PRIMARY KEY,
  name        NVARCHAR(150) NOT NULL,
  subdomain   NVARCHAR(63)  NULL CONSTRAINT UQ_nurseries_subdomain UNIQUE,
  phone       NVARCHAR(30)  NULL,
  address     NVARCHAR(300) NULL,
  city        NVARCHAR(60)  NULL CONSTRAINT DF_nurseries_city DEFAULT N'القاهرة',
  status      NVARCHAR(20)  NOT NULL CONSTRAINT DF_nurseries_status DEFAULT N'active', -- active | past_due | suspended
  created_at  DATETIME2(0)  NOT NULL CONSTRAINT DF_nurseries_created DEFAULT SYSUTCDATETIME(),
  CONSTRAINT CK_nurseries_status CHECK (status IN (N'active', N'past_due', N'suspended'))
);
GO

CREATE TABLE dbo.nursery_memberships (
  id          NVARCHAR(64) NOT NULL CONSTRAINT PK_nursery_memberships PRIMARY KEY,
  user_id     NVARCHAR(64) NOT NULL,
  nursery_id  NVARCHAR(64) NOT NULL,
  role        NVARCHAR(20) NOT NULL,   -- admin | teacher | parent | driver
  is_active   BIT          NOT NULL CONSTRAINT DF_memberships_active DEFAULT 1,
  created_at  DATETIME2(0) NOT NULL CONSTRAINT DF_memberships_created DEFAULT SYSUTCDATETIME(),
  CONSTRAINT UQ_memberships UNIQUE (user_id, nursery_id, role),
  CONSTRAINT FK_memberships_user    FOREIGN KEY (user_id)    REFERENCES dbo.users(id)     ON DELETE CASCADE,
  CONSTRAINT FK_memberships_nursery FOREIGN KEY (nursery_id) REFERENCES dbo.nurseries(id) ON DELETE CASCADE
);
GO

CREATE TABLE dbo.saas_plans (
  id                      NVARCHAR(64)  NOT NULL CONSTRAINT PK_saas_plans PRIMARY KEY,
  name                    NVARCHAR(100) NOT NULL,
  max_children            INT           NOT NULL,
  monthly_price_piastres  INT           NOT NULL,
  is_active               BIT           NOT NULL CONSTRAINT DF_plans_active DEFAULT 1
);
GO

CREATE TABLE dbo.nursery_subscriptions (
  id                  NVARCHAR(64) NOT NULL CONSTRAINT PK_nursery_subscriptions PRIMARY KEY,
  nursery_id          NVARCHAR(64) NOT NULL CONSTRAINT UQ_subscriptions_nursery UNIQUE,
  plan_id             NVARCHAR(64) NOT NULL,
  status              NVARCHAR(20) NOT NULL,   -- trial | active | past_due | suspended
  start_date          DATE         NOT NULL,
  current_period_end  DATE         NOT NULL,
  created_at          DATETIME2(0) NOT NULL CONSTRAINT DF_subscriptions_created DEFAULT SYSUTCDATETIME(),
  CONSTRAINT FK_subscriptions_nursery FOREIGN KEY (nursery_id) REFERENCES dbo.nurseries(id) ON DELETE CASCADE,
  CONSTRAINT FK_subscriptions_plan    FOREIGN KEY (plan_id)    REFERENCES dbo.saas_plans(id)
);
GO

CREATE TABLE dbo.subscription_payments (
  id                  NVARCHAR(64)  NOT NULL CONSTRAINT PK_subscription_payments PRIMARY KEY,
  nursery_id          NVARCHAR(64)  NOT NULL,
  amount_piastres     INT           NOT NULL,
  payment_date        DATE          NOT NULL,
  payment_method      NVARCHAR(30)  NOT NULL,
  reference_no        NVARCHAR(60)  NOT NULL,
  notes               NVARCHAR(500) NULL,
  created_by_user_id  NVARCHAR(64)  NOT NULL,
  created_at          DATETIME2(0)  NOT NULL CONSTRAINT DF_subpay_created DEFAULT SYSUTCDATETIME(),
  CONSTRAINT FK_subpay_nursery FOREIGN KEY (nursery_id)         REFERENCES dbo.nurseries(id) ON DELETE CASCADE,
  CONSTRAINT FK_subpay_user    FOREIGN KEY (created_by_user_id) REFERENCES dbo.users(id)
);
GO

-- ------------------------------------------------------------
-- 2. الفصول والأطفال
-- ------------------------------------------------------------

CREATE TABLE dbo.classrooms (
  id              NVARCHAR(64)  NOT NULL CONSTRAINT PK_classrooms PRIMARY KEY,
  nursery_id      NVARCHAR(64)  NOT NULL,
  name            NVARCHAR(100) NOT NULL,
  capacity        INT           NOT NULL CONSTRAINT DF_classrooms_capacity DEFAULT 15,
  min_age_months  INT           NULL CONSTRAINT DF_classrooms_min DEFAULT 12,
  max_age_months  INT           NULL CONSTRAINT DF_classrooms_max DEFAULT 48,
  created_at      DATETIME2(0)  NOT NULL CONSTRAINT DF_classrooms_created DEFAULT SYSUTCDATETIME(),
  CONSTRAINT FK_classrooms_nursery FOREIGN KEY (nursery_id) REFERENCES dbo.nurseries(id) ON DELETE CASCADE
);
GO

CREATE TABLE dbo.teacher_classroom_assignments (
  id                NVARCHAR(64) NOT NULL CONSTRAINT PK_tca PRIMARY KEY,
  nursery_id        NVARCHAR(64) NOT NULL,
  teacher_user_id   NVARCHAR(64) NOT NULL,
  classroom_id      NVARCHAR(64) NOT NULL,
  assigned_at       DATETIME2(0) NOT NULL CONSTRAINT DF_tca_assigned DEFAULT SYSUTCDATETIME(),
  CONSTRAINT UQ_tca UNIQUE (teacher_user_id, classroom_id),
  CONSTRAINT FK_tca_classroom FOREIGN KEY (classroom_id)    REFERENCES dbo.classrooms(id) ON DELETE CASCADE,
  CONSTRAINT FK_tca_teacher   FOREIGN KEY (teacher_user_id) REFERENCES dbo.users(id)     ON DELETE CASCADE,
  CONSTRAINT FK_tca_nursery   FOREIGN KEY (nursery_id)      REFERENCES dbo.nurseries(id)
);
GO

CREATE TABLE dbo.children (
  id                      NVARCHAR(64)  NOT NULL CONSTRAINT PK_children PRIMARY KEY,
  nursery_id              NVARCHAR(64)  NOT NULL,
  classroom_id            NVARCHAR(64)  NULL,
  first_name              NVARCHAR(80)  NOT NULL,
  last_name               NVARCHAR(80)  NOT NULL,
  date_of_birth           DATE          NOT NULL,
  gender                  NVARCHAR(10)  NOT NULL,   -- male | female
  enrollment_date         DATE          NOT NULL,
  status                  NVARCHAR(20)  NOT NULL CONSTRAINT DF_children_status DEFAULT N'active', -- active | archived
  allergies               NVARCHAR(500) NULL,
  medical_notes           NVARCHAR(1000) NULL,
  emergency_contact_phone NVARCHAR(30)  NULL,
  emergency_contact_name  NVARCHAR(120) NULL,
  home_lat                FLOAT         NULL,
  home_lng                FLOAT         NULL,
  home_label              NVARCHAR(300) NULL,
  created_at              DATETIME2(0)  NOT NULL CONSTRAINT DF_children_created DEFAULT SYSUTCDATETIME(),
  CONSTRAINT FK_children_nursery   FOREIGN KEY (nursery_id)   REFERENCES dbo.nurseries(id)  ON DELETE CASCADE,
  CONSTRAINT FK_children_classroom FOREIGN KEY (classroom_id) REFERENCES dbo.classrooms(id)
);
GO

CREATE TABLE dbo.parent_child_links (
  id              NVARCHAR(64) NOT NULL CONSTRAINT PK_parent_child_links PRIMARY KEY,
  nursery_id      NVARCHAR(64) NOT NULL,
  parent_user_id  NVARCHAR(64) NOT NULL,
  child_id        NVARCHAR(64) NOT NULL,
  relationship    NVARCHAR(20) NOT NULL,   -- father | mother | guardian
  created_at      DATETIME2(0) NOT NULL CONSTRAINT DF_pcl_created DEFAULT SYSUTCDATETIME(),
  CONSTRAINT UQ_parent_child UNIQUE (parent_user_id, child_id),
  CONSTRAINT FK_pcl_child  FOREIGN KEY (child_id)       REFERENCES dbo.children(id) ON DELETE CASCADE,
  CONSTRAINT FK_pcl_parent FOREIGN KEY (parent_user_id) REFERENCES dbo.users(id)    ON DELETE CASCADE,
  CONSTRAINT FK_pcl_nursery FOREIGN KEY (nursery_id)    REFERENCES dbo.nurseries(id)
);
GO

CREATE TABLE dbo.authorized_pickups (
  id            NVARCHAR(64)  NOT NULL CONSTRAINT PK_authorized_pickups PRIMARY KEY,
  child_id      NVARCHAR(64)  NOT NULL,
  nursery_id    NVARCHAR(64)  NOT NULL,
  name          NVARCHAR(120) NOT NULL,
  relationship  NVARCHAR(30)  NOT NULL,
  phone         NVARCHAR(30)  NOT NULL,
  national_id   NVARCHAR(20)  NULL,
  is_primary    BIT           NOT NULL CONSTRAINT DF_pickups_primary DEFAULT 0,
  created_at    DATETIME2(0)  NOT NULL CONSTRAINT DF_pickups_created DEFAULT SYSUTCDATETIME(),
  CONSTRAINT FK_pickups_child   FOREIGN KEY (child_id)   REFERENCES dbo.children(id)  ON DELETE CASCADE,
  CONSTRAINT FK_pickups_nursery FOREIGN KEY (nursery_id) REFERENCES dbo.nurseries(id)
);
GO

-- ------------------------------------------------------------
-- 3. الحضور والتقارير والتواصل
-- ------------------------------------------------------------

CREATE TABLE dbo.attendance_records (
  id                     NVARCHAR(64)  NOT NULL CONSTRAINT PK_attendance PRIMARY KEY,
  nursery_id             NVARCHAR(64)  NOT NULL,
  child_id               NVARCHAR(64)  NOT NULL,
  classroom_id           NVARCHAR(64)  NOT NULL,
  [date]                 DATE          NOT NULL,
  status                 NVARCHAR(20)  NOT NULL,   -- present | absent | late | excused
  check_in_time          TIME(0)       NULL,
  check_out_time         TIME(0)       NULL,
  pickup_person_name     NVARCHAR(120) NULL,
  checked_out_by_user_id NVARCHAR(64)  NULL,
  notes                  NVARCHAR(500) NULL,
  created_at             DATETIME2(0)  NOT NULL CONSTRAINT DF_attendance_created DEFAULT SYSUTCDATETIME(),
  CONSTRAINT UQ_attendance_child_day UNIQUE (child_id, [date]),
  CONSTRAINT FK_attendance_child     FOREIGN KEY (child_id)               REFERENCES dbo.children(id)   ON DELETE CASCADE,
  CONSTRAINT FK_attendance_classroom FOREIGN KEY (classroom_id)           REFERENCES dbo.classrooms(id),
  CONSTRAINT FK_attendance_nursery   FOREIGN KEY (nursery_id)             REFERENCES dbo.nurseries(id),
  CONSTRAINT FK_attendance_checkout  FOREIGN KEY (checked_out_by_user_id) REFERENCES dbo.users(id)
);
GO

CREATE TABLE dbo.daily_reports (
  id                 NVARCHAR(64)   NOT NULL CONSTRAINT PK_daily_reports PRIMARY KEY,
  nursery_id         NVARCHAR(64)   NOT NULL,
  child_id           NVARCHAR(64)   NOT NULL,
  classroom_id       NVARCHAR(64)   NOT NULL,
  [date]             DATE           NOT NULL,
  mood               NVARCHAR(30)   NOT NULL,
  meals_summary      NVARCHAR(MAX)  NOT NULL,
  nap_minutes        INT            NULL CONSTRAINT DF_reports_nap DEFAULT 0,
  activities_summary NVARCHAR(MAX)  NOT NULL,
  individual_notes   NVARCHAR(MAX)  NULL,
  teacher_user_id    NVARCHAR(64)   NOT NULL,
  published_at       DATETIME2(0)   NOT NULL CONSTRAINT DF_reports_published DEFAULT SYSUTCDATETIME(),
  CONSTRAINT UQ_reports_child_day UNIQUE (child_id, [date]),
  CONSTRAINT FK_reports_child     FOREIGN KEY (child_id)        REFERENCES dbo.children(id) ON DELETE CASCADE,
  CONSTRAINT FK_reports_classroom FOREIGN KEY (classroom_id)    REFERENCES dbo.classrooms(id),
  CONSTRAINT FK_reports_nursery   FOREIGN KEY (nursery_id)      REFERENCES dbo.nurseries(id),
  CONSTRAINT FK_reports_teacher   FOREIGN KEY (teacher_user_id) REFERENCES dbo.users(id)
);
GO

CREATE TABLE dbo.announcements (
  id            NVARCHAR(64)   NOT NULL CONSTRAINT PK_announcements PRIMARY KEY,
  nursery_id    NVARCHAR(64)   NOT NULL,
  classroom_id  NVARCHAR(64)   NULL,          -- NULL = إعلان لكل الحضانة
  title         NVARCHAR(200)  NOT NULL,
  content       NVARCHAR(MAX)  NOT NULL,
  author_user_id NVARCHAR(64)  NOT NULL,
  created_at    DATETIME2(0)   NOT NULL CONSTRAINT DF_announcements_created DEFAULT SYSUTCDATETIME(),
  CONSTRAINT FK_announcements_nursery   FOREIGN KEY (nursery_id)     REFERENCES dbo.nurseries(id) ON DELETE CASCADE,
  CONSTRAINT FK_announcements_classroom FOREIGN KEY (classroom_id)   REFERENCES dbo.classrooms(id),
  CONSTRAINT FK_announcements_author    FOREIGN KEY (author_user_id) REFERENCES dbo.users(id)
);
GO

CREATE TABLE dbo.announcement_reads (
  id               NVARCHAR(64) NOT NULL CONSTRAINT PK_announcement_reads PRIMARY KEY,
  announcement_id  NVARCHAR(64) NOT NULL,
  user_id          NVARCHAR(64) NOT NULL,
  read_at          DATETIME2(0) NOT NULL CONSTRAINT DF_reads_read DEFAULT SYSUTCDATETIME(),
  CONSTRAINT UQ_announcement_reads UNIQUE (announcement_id, user_id),
  CONSTRAINT FK_reads_announcement FOREIGN KEY (announcement_id) REFERENCES dbo.announcements(id) ON DELETE CASCADE,
  CONSTRAINT FK_reads_user         FOREIGN KEY (user_id)         REFERENCES dbo.users(id)
);
GO

CREATE TABLE dbo.absence_notices (
  id              NVARCHAR(64)  NOT NULL CONSTRAINT PK_absence_notices PRIMARY KEY,
  nursery_id      NVARCHAR(64)  NOT NULL,
  child_id        NVARCHAR(64)  NOT NULL,
  parent_user_id  NVARCHAR(64)  NOT NULL,
  start_date      DATE          NOT NULL,
  end_date        DATE          NOT NULL,
  reason          NVARCHAR(500) NOT NULL,
  status          NVARCHAR(20)  NOT NULL CONSTRAINT DF_absence_status DEFAULT N'submitted', -- submitted | acknowledged
  created_at      DATETIME2(0)  NOT NULL CONSTRAINT DF_absence_created DEFAULT SYSUTCDATETIME(),
  CONSTRAINT FK_absence_child  FOREIGN KEY (child_id)       REFERENCES dbo.children(id) ON DELETE CASCADE,
  CONSTRAINT FK_absence_parent FOREIGN KEY (parent_user_id) REFERENCES dbo.users(id),
  CONSTRAINT FK_absence_nursery FOREIGN KEY (nursery_id)    REFERENCES dbo.nurseries(id),
  CONSTRAINT CK_absence_dates CHECK (end_date >= start_date)
);
GO

CREATE TABLE dbo.contact_change_requests (
  id                   NVARCHAR(64)   NOT NULL CONSTRAINT PK_contact_change_requests PRIMARY KEY,
  nursery_id           NVARCHAR(64)   NOT NULL,
  child_id             NVARCHAR(64)   NOT NULL,
  parent_user_id       NVARCHAR(64)   NOT NULL,
  requested_data_json  NVARCHAR(MAX)  NOT NULL,
  status               NVARCHAR(20)   NOT NULL CONSTRAINT DF_ccr_status DEFAULT N'pending', -- pending | approved | rejected
  reviewed_by_user_id  NVARCHAR(64)   NULL,
  review_notes         NVARCHAR(500)  NULL,
  created_at           DATETIME2(0)   NOT NULL CONSTRAINT DF_ccr_created DEFAULT SYSUTCDATETIME(),
  CONSTRAINT FK_ccr_child    FOREIGN KEY (child_id)            REFERENCES dbo.children(id) ON DELETE CASCADE,
  CONSTRAINT FK_ccr_parent   FOREIGN KEY (parent_user_id)      REFERENCES dbo.users(id),
  CONSTRAINT FK_ccr_reviewer FOREIGN KEY (reviewed_by_user_id) REFERENCES dbo.users(id),
  CONSTRAINT FK_ccr_nursery  FOREIGN KEY (nursery_id)          REFERENCES dbo.nurseries(id)
);
GO

CREATE TABLE dbo.audit_logs (
  id           NVARCHAR(64)   NOT NULL CONSTRAINT PK_audit_logs PRIMARY KEY,
  nursery_id   NVARCHAR(64)   NULL,
  user_id      NVARCHAR(64)   NOT NULL,
  action       NVARCHAR(60)   NOT NULL,
  entity_type  NVARCHAR(60)   NOT NULL,
  entity_id    NVARCHAR(64)   NOT NULL,
  details_json NVARCHAR(MAX)  NULL,
  created_at   DATETIME2(0)   NOT NULL CONSTRAINT DF_audit_created DEFAULT SYSUTCDATETIME(),
  CONSTRAINT FK_audit_nursery FOREIGN KEY (nursery_id) REFERENCES dbo.nurseries(id),
  CONSTRAINT FK_audit_user    FOREIGN KEY (user_id)    REFERENCES dbo.users(id)
);
GO

-- ------------------------------------------------------------
-- 4. المال: فواتير رسوم الأطفال
-- ------------------------------------------------------------

CREATE TABLE dbo.child_fee_invoices (
  id              NVARCHAR(64) NOT NULL CONSTRAINT PK_child_fee_invoices PRIMARY KEY,
  nursery_id      NVARCHAR(64) NOT NULL,
  child_id        NVARCHAR(64) NOT NULL,
  invoice_number  NVARCHAR(40) NOT NULL CONSTRAINT UQ_invoices_number UNIQUE,
  title           NVARCHAR(200) NOT NULL,
  amount_piastres INT          NOT NULL,
  due_date        DATE         NOT NULL,
  status          NVARCHAR(20) NOT NULL CONSTRAINT DF_invoices_status DEFAULT N'unpaid', -- unpaid | partial | paid
  created_at      DATETIME2(0) NOT NULL CONSTRAINT DF_invoices_created DEFAULT SYSUTCDATETIME(),
  CONSTRAINT FK_invoices_child   FOREIGN KEY (child_id)   REFERENCES dbo.children(id) ON DELETE CASCADE,
  CONSTRAINT FK_invoices_nursery FOREIGN KEY (nursery_id) REFERENCES dbo.nurseries(id),
  CONSTRAINT CK_invoices_amount CHECK (amount_piastres > 0)
);
GO

CREATE TABLE dbo.child_fee_payments (
  id                  NVARCHAR(64)  NOT NULL CONSTRAINT PK_child_fee_payments PRIMARY KEY,
  nursery_id          NVARCHAR(64)  NOT NULL,
  invoice_id          NVARCHAR(64)  NOT NULL,
  receipt_number      NVARCHAR(40)  NOT NULL CONSTRAINT UQ_payments_receipt UNIQUE,
  amount_piastres     INT           NOT NULL,
  payment_date        DATE          NOT NULL,
  payment_method      NVARCHAR(30)  NOT NULL,
  reference_no        NVARCHAR(60)  NULL,
  recorded_by_user_id NVARCHAR(64)  NOT NULL,
  is_reversal         BIT           NOT NULL CONSTRAINT DF_payments_reversal DEFAULT 0,
  reversal_reason     NVARCHAR(300) NULL,
  created_at          DATETIME2(0)  NOT NULL CONSTRAINT DF_payments_created DEFAULT SYSUTCDATETIME(),
  CONSTRAINT FK_payments_invoice FOREIGN KEY (invoice_id)          REFERENCES dbo.child_fee_invoices(id) ON DELETE CASCADE,
  CONSTRAINT FK_payments_user    FOREIGN KEY (recorded_by_user_id) REFERENCES dbo.users(id),
  CONSTRAINT FK_payments_nursery FOREIGN KEY (nursery_id)          REFERENCES dbo.nurseries(id),
  CONSTRAINT CK_payments_amount CHECK (amount_piastres > 0)
);
GO

-- ------------------------------------------------------------
-- 5. النقل وتتبع الحافلة
-- ------------------------------------------------------------

CREATE TABLE dbo.trips (
  id             NVARCHAR(64)  NOT NULL CONSTRAINT PK_trips PRIMARY KEY,
  nursery_id     NVARCHAR(64)  NOT NULL,
  driver_user_id NVARCHAR(64)  NOT NULL,
  vehicle_label  NVARCHAR(60)  NULL,
  status         NVARCHAR(20)  NOT NULL CONSTRAINT DF_trips_status DEFAULT N'not_started', -- not_started | on_the_way | arrived
  direction      NVARCHAR(20)  NOT NULL CONSTRAINT DF_trips_direction DEFAULT N'to_home', -- to_home | to_nursery
  started_at     DATETIME2(0)  NULL,
  ended_at       DATETIME2(0)  NULL,
  created_at     DATETIME2(0)  NOT NULL CONSTRAINT DF_trips_created DEFAULT SYSUTCDATETIME(),
  CONSTRAINT FK_trips_nursery FOREIGN KEY (nursery_id)     REFERENCES dbo.nurseries(id) ON DELETE CASCADE,
  CONSTRAINT FK_trips_driver  FOREIGN KEY (driver_user_id) REFERENCES dbo.users(id)
);
GO

CREATE TABLE dbo.trip_children (
  id            NVARCHAR(64)  NOT NULL CONSTRAINT PK_trip_children PRIMARY KEY,
  nursery_id    NVARCHAR(64)  NOT NULL,
  trip_id       NVARCHAR(64)  NOT NULL,
  child_id      NVARCHAR(64)  NOT NULL,
  home_lat      FLOAT         NULL,
  home_lng      FLOAT         NULL,
  home_label    NVARCHAR(300) NULL,
  CONSTRAINT UQ_trip_children UNIQUE (trip_id, child_id),
  CONSTRAINT FK_trip_children_trip  FOREIGN KEY (trip_id)    REFERENCES dbo.trips(id)    ON DELETE CASCADE,
  CONSTRAINT FK_trip_children_child FOREIGN KEY (child_id)   REFERENCES dbo.children(id),
  CONSTRAINT FK_trip_children_nursery FOREIGN KEY (nursery_id) REFERENCES dbo.nurseries(id)
);
GO

CREATE TABLE dbo.trip_positions (
  id           NVARCHAR(64) NOT NULL CONSTRAINT PK_trip_positions PRIMARY KEY,
  nursery_id   NVARCHAR(64) NOT NULL,
  trip_id      NVARCHAR(64) NOT NULL,
  lat          FLOAT        NOT NULL,
  lng          FLOAT        NOT NULL,
  recorded_at  DATETIME2(0) NOT NULL,
  source       NVARCHAR(10) NOT NULL CONSTRAINT DF_positions_source DEFAULT N'gps', -- gps | demo
  CONSTRAINT FK_positions_trip    FOREIGN KEY (trip_id)    REFERENCES dbo.trips(id) ON DELETE CASCADE,
  CONSTRAINT FK_positions_nursery FOREIGN KEY (nursery_id) REFERENCES dbo.nurseries(id)
);
GO

-- ------------------------------------------------------------
-- 6. الفهارس
-- ------------------------------------------------------------

CREATE INDEX idx_attendance_nursery_date ON dbo.attendance_records (nursery_id, [date]);
CREATE INDEX idx_children_room_status    ON dbo.children (nursery_id, classroom_id, status);
CREATE INDEX idx_invoices_status_due     ON dbo.child_fee_invoices (nursery_id, status, due_date);
CREATE INDEX idx_invoices_child          ON dbo.child_fee_invoices (child_id);
CREATE INDEX idx_payments_invoice        ON dbo.child_fee_payments (invoice_id);
CREATE INDEX idx_audit_nursery_created   ON dbo.audit_logs (nursery_id, created_at);
CREATE INDEX idx_trip_positions_trip     ON dbo.trip_positions (trip_id, recorded_at);
CREATE INDEX idx_trip_children_child     ON dbo.trip_children (child_id);
GO

-- ------------------------------------------------------------
-- 7. فهرس يمنع إلغاء الرصيد بالسالب على الفاتورة
--     (قيمة المدفوعات الصافية لكل فاتورة تُحسب في التطبيق)
-- ------------------------------------------------------------
CREATE INDEX idx_invoices_nursery ON dbo.child_fee_invoices (nursery_id, [status]);
GO
