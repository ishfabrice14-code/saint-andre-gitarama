-- ============================================================================
-- SAINT ANDRÉ GITARAMA — SMART SCHOOL EXTENSION
-- Roles & permissions, parent portal, arrival/departure notifications,
-- report cards, messaging, announcements, transport tracking, audit logs
-- Safe to run repeatedly (IF NOT EXISTS / CREATE OR REPLACE VIEW)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Roles & Permissions
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS roles (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name         VARCHAR(40) NOT NULL UNIQUE,
  display_name VARCHAR(80) NOT NULL,
  description  VARCHAR(255) NULL,
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS permissions (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code        VARCHAR(80) NOT NULL UNIQUE,
  description VARCHAR(255) NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id       INT UNSIGNED NOT NULL,
  permission_id INT UNSIGNED NOT NULL,
  created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (role_id, permission_id),
  CONSTRAINT fk_rp_role FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_rp_perm FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB;

-- ----------------------------------------------------------------------------
-- Parents & Parent-Student links
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS parents (
  id                 INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id            INT UNSIGNED NOT NULL UNIQUE,
  relationship       VARCHAR(40) NULL,
  occupation         VARCHAR(100) NULL,
  address            VARCHAR(255) NULL,
  whatsapp_phone     VARCHAR(30) NULL,
  preferred_language ENUM('English','Kinyarwanda','French') NOT NULL DEFAULT 'English',
  consent_transport  TINYINT(1) NOT NULL DEFAULT 0,
  consent_date       DATETIME NULL,
  created_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_parents_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS parent_students (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  parent_id    INT UNSIGNED NOT NULL,
  student_id   INT UNSIGNED NOT NULL,
  relationship VARCHAR(40) NULL,
  is_primary   TINYINT(1) NOT NULL DEFAULT 1,
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_parent_student (parent_id, student_id),
  CONSTRAINT fk_ps_parent FOREIGN KEY (parent_id) REFERENCES parents(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_ps_student FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB;

-- ----------------------------------------------------------------------------
-- Student-Initiated Registration Requests
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS registration_requests (
  id                INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  submitted_by      INT UNSIGNED NOT NULL,
  first_name        VARCHAR(80) NOT NULL,
  last_name         VARCHAR(80) NOT NULL,
  gender            ENUM('Male','Female') NOT NULL DEFAULT 'Male',
  date_of_birth     DATE NULL,
  guardian_name     VARCHAR(120) NOT NULL,
  guardian_phone    VARCHAR(30) NOT NULL,
  current_class_id  INT UNSIGNED NULL,
  notes             TEXT NULL,
  photo             VARCHAR(255) NULL,
  status            ENUM('Pending','Approved','Rejected') NOT NULL DEFAULT 'Pending',
  student_id        INT UNSIGNED NULL,
  reviewed_by       INT UNSIGNED NULL,
  review_note       TEXT NULL,
  reviewed_at       DATETIME NULL,
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_rr_status (status),
  INDEX idx_rr_submitter (submitted_by),
  CONSTRAINT fk_rr_submitter FOREIGN KEY (submitted_by) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_rr_class FOREIGN KEY (current_class_id) REFERENCES classes(id) ON DELETE SET NULL,
  CONSTRAINT fk_rr_student FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE SET NULL,
  CONSTRAINT fk_rr_reviewer FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- ----------------------------------------------------------------------------
-- Arrival / Departure Events (exact timestamps, duplicate-safe)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS attendance_events (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  student_id   INT UNSIGNED NOT NULL,
  class_id     INT UNSIGNED NULL,
  event_type   ENUM('arrival','departure') NOT NULL,
  event_date   DATE NOT NULL,
  event_time   DATETIME NOT NULL,
  method       ENUM('qr','staff','gate') NOT NULL DEFAULT 'staff',
  qr_token     VARCHAR(100) NULL,
  recorded_by  INT UNSIGNED NULL,
  note         VARCHAR(255) NULL,
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_att_event_student_day_type (student_id, event_date, event_type),
  INDEX idx_att_event_date (event_date, event_type),
  CONSTRAINT fk_ae_student FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_ae_class FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT fk_ae_user FOREIGN KEY (recorded_by) REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB;

-- ----------------------------------------------------------------------------
-- QR Attendance Tokens (rotating per-student QR for authorized check-in/out)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS qr_attendance_tokens (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  student_id  INT UNSIGNED NOT NULL,
  token_hash  CHAR(64) NOT NULL UNIQUE,
  valid_from  DATETIME NOT NULL,
  valid_until DATETIME NOT NULL,
  is_used     TINYINT(1) NOT NULL DEFAULT 0,
  used_at     DATETIME NULL,
  created_by  INT UNSIGNED NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_qr_student (student_id, valid_until),
  CONSTRAINT fk_qr_student FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_qr_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB;

-- ----------------------------------------------------------------------------
-- Term Report Cards
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS report_cards (
  id                    INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  student_id            INT UNSIGNED NOT NULL,
  class_id              INT UNSIGNED NOT NULL,
  academic_year_id      INT UNSIGNED NOT NULL,
  term_id               INT UNSIGNED NOT NULL,
  total_marks           DECIMAL(8,2) NOT NULL DEFAULT 0,
  max_marks             DECIMAL(8,2) NOT NULL DEFAULT 0,
  average               DECIMAL(6,2) NOT NULL DEFAULT 0,
  percentage            DECIMAL(5,2) NOT NULL DEFAULT 0,
  grade                 VARCHAR(2) NOT NULL DEFAULT 'F',
  class_position        INT UNSIGNED NULL,
  class_size            INT UNSIGNED NOT NULL DEFAULT 0,
  attendance_present    INT UNSIGNED NOT NULL DEFAULT 0,
  attendance_absent     INT UNSIGNED NOT NULL DEFAULT 0,
  attendance_late       INT UNSIGNED NOT NULL DEFAULT 0,
  attendance_rate       DECIMAL(5,2) NOT NULL DEFAULT 0,
  class_teacher_comment TEXT NULL,
  head_teacher_comment  TEXT NULL,
  promotion_status      ENUM('Promoted','Not Promoted','Repeat','Graduated','N/A') NOT NULL DEFAULT 'N/A',
  published_at          DATETIME NULL,
  generated_by          INT UNSIGNED NULL,
  created_at            TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at            TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_report_student_year_term (student_id, academic_year_id, term_id),
  INDEX idx_report_class_term (class_id, term_id),
  CONSTRAINT fk_rc_student FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_rc_class FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_rc_year FOREIGN KEY (academic_year_id) REFERENCES academic_years(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_rc_term FOREIGN KEY (term_id) REFERENCES terms(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_rc_user FOREIGN KEY (generated_by) REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS report_card_details (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  report_card_id   INT UNSIGNED NOT NULL,
  subject_id       INT UNSIGNED NOT NULL,
  score            DECIMAL(6,2) NOT NULL,
  max_score        DECIMAL(6,2) NOT NULL DEFAULT 100.00,
  grade            VARCHAR(2) NOT NULL,
  teacher_comment  VARCHAR(255) NULL,
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_rcd_card_subject (report_card_id, subject_id),
  CONSTRAINT fk_rcd_card FOREIGN KEY (report_card_id) REFERENCES report_cards(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_rcd_subject FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB;

-- ----------------------------------------------------------------------------
-- School Transport (buses, authorized GPS, events, parent consent)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS school_buses (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  plate_number  VARCHAR(30) NOT NULL UNIQUE,
  route_name    VARCHAR(120) NOT NULL,
  driver_name   VARCHAR(120) NULL,
  driver_phone  VARCHAR(30) NULL,
  capacity      SMALLINT UNSIGNED NOT NULL DEFAULT 40,
  is_active     TINYINT(1) NOT NULL DEFAULT 1,
  created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS bus_locations (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  bus_id       INT UNSIGNED NOT NULL,
  latitude     DECIMAL(10,7) NOT NULL,
  longitude    DECIMAL(10,7) NOT NULL,
  speed        DECIMAL(5,1) NULL,
  heading      DECIMAL(5,1) NULL,
  recorded_at  DATETIME NOT NULL,
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_bus_loc_bus_time (bus_id, recorded_at),
  CONSTRAINT fk_bl_bus FOREIGN KEY (bus_id) REFERENCES school_buses(id) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS transport_events (
  id                INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  bus_id            INT UNSIGNED NOT NULL,
  event_type        ENUM('departure','arrival','delay','route_update') NOT NULL,
  location          VARCHAR(120) NULL,
  scheduled_time    DATETIME NULL,
  actual_time       DATETIME NULL,
  estimated_arrival DATETIME NULL,
  note              VARCHAR(255) NULL,
  created_by        INT UNSIGNED NULL,
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_te_bus (bus_id, created_at),
  CONSTRAINT fk_te_bus FOREIGN KEY (bus_id) REFERENCES school_buses(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_te_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS bus_parent_access (
  id                 INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  bus_id             INT UNSIGNED NOT NULL,
  parent_user_id     INT UNSIGNED NOT NULL,
  consent_verified_at DATETIME NOT NULL,
  created_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_bus_parent (bus_id, parent_user_id),
  CONSTRAINT fk_bpa_bus FOREIGN KEY (bus_id) REFERENCES school_buses(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_bpa_parent FOREIGN KEY (parent_user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB;

-- ----------------------------------------------------------------------------
-- Notifications & FCM Tokens
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notifications (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id      INT UNSIGNED NOT NULL,
  student_id   INT UNSIGNED NULL,
  event_type   VARCHAR(60) NOT NULL,
  title        VARCHAR(160) NOT NULL,
  body         TEXT NOT NULL,
  channel      ENUM('in_app','push','sms','email') NOT NULL DEFAULT 'in_app',
  status       ENUM('pending','sent','delivered','failed') NOT NULL DEFAULT 'sent',
  dedupe_key   VARCHAR(180) NULL UNIQUE,
  read_at      DATETIME NULL,
  sent_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  metadata     JSON NULL,
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_notif_user_read (user_id, read_at),
  INDEX idx_notif_created (created_at),
  INDEX idx_notif_event (event_type),
  CONSTRAINT fk_notif_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_notif_student FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS fcm_tokens (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id      INT UNSIGNED NOT NULL,
  token        VARCHAR(300) NOT NULL UNIQUE,
  device_type  VARCHAR(30) NOT NULL DEFAULT 'web',
  is_active    TINYINT(1) NOT NULL DEFAULT 1,
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_fcm_user (user_id),
  CONSTRAINT fk_fcm_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB;

-- ----------------------------------------------------------------------------
-- Messaging & Announcements
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS messages (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  sender_id    INT UNSIGNED NOT NULL,
  recipient_id INT UNSIGNED NOT NULL,
  student_id   INT UNSIGNED NULL,
  subject      VARCHAR(160) NOT NULL,
  body         TEXT NOT NULL,
  is_read      TINYINT(1) NOT NULL DEFAULT 0,
  read_at      DATETIME NULL,
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_msg_sender (sender_id),
  INDEX idx_msg_recipient (recipient_id, is_read),
  CONSTRAINT fk_msg_sender FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_msg_recipient FOREIGN KEY (recipient_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_msg_student FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS announcements (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  title        VARCHAR(160) NOT NULL,
  body         TEXT NOT NULL,
  audience     ENUM('all','parents','teachers','students','staff') NOT NULL DEFAULT 'all',
  class_id     INT UNSIGNED NULL,
  published_by INT UNSIGNED NULL,
  pinned       TINYINT(1) NOT NULL DEFAULT 0,
  published_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_ann_audience (audience, published_at),
  CONSTRAINT fk_ann_class FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT fk_ann_user FOREIGN KEY (published_by) REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB;

-- ----------------------------------------------------------------------------
-- Audit Logs
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS audit_logs (
  id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id     INT UNSIGNED NULL,
  action      VARCHAR(80) NOT NULL,
  entity_type VARCHAR(60) NULL,
  entity_id   INT UNSIGNED NULL,
  details     JSON NULL,
  ip_address  VARCHAR(45) NULL,
  user_agent  VARCHAR(255) NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_audit_user_time (user_id, created_at),
  INDEX idx_audit_action (action),
  CONSTRAINT fk_audit_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB;

-- ----------------------------------------------------------------------------
-- Compatibility Views (requested names, backed by normalized tables)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW student_classes AS
  SELECT e.id, e.student_id, e.class_id, e.academic_year_id, e.term_id,
         e.status, e.enrolled_at, e.created_at, e.updated_at
  FROM enrollments e;

CREATE OR REPLACE VIEW school_fees AS
  SELECT fi.id, fi.invoice_no, fi.student_id, fi.term_id, fi.academic_year_id,
         fi.fee_type_id, ft.name AS fee_name, fi.amount_due,
         COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.invoice_id = fi.id), 0) AS amount_paid,
         GREATEST(fi.amount_due - COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.invoice_id = fi.id), 0), 0) AS balance,
         fi.due_date, fi.status, fi.created_at, fi.updated_at
  FROM fee_invoices fi
  JOIN fee_types ft ON ft.id = fi.fee_type_id;

CREATE OR REPLACE VIEW examinations AS
  SELECT e.*, t.name AS term_name, ay.name AS academic_year_name
  FROM exams e
  JOIN terms t ON t.id = e.term_id
  JOIN academic_years ay ON ay.id = e.academic_year_id;
