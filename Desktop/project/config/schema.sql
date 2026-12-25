-- ============================================================================
-- SAINT ANDRÉ GITARAMA - SCHOOL MANAGEMENT SYSTEM
-- MySQL 8.0 Schema : saint_andre_school
-- ============================================================================

CREATE DATABASE IF NOT EXISTS saint_andre_school
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;
USE saint_andre_school;

-- ----------------------------------------------------------------------------
-- 1. Users & Authentication
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  username        VARCHAR(60)  NOT NULL UNIQUE,
  email           VARCHAR(120) NOT NULL UNIQUE,
  password_hash   VARCHAR(255) NOT NULL,
  role            ENUM('super_admin','school_admin','head_teacher','teacher','accountant','student','parent','transport_manager','admin') NOT NULL,
  full_name       VARCHAR(120) NOT NULL,
  phone           VARCHAR(30)  NULL,
  avatar          VARCHAR(255) NULL,
  is_active       TINYINT(1)   NOT NULL DEFAULT 1,
  last_login_at   DATETIME     NULL,
  created_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_users_role (role),
  INDEX idx_users_active (is_active)
) ENGINE=InnoDB;

-- ----------------------------------------------------------------------------
-- 2. Academic Calendar
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS academic_years (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name        VARCHAR(20) NOT NULL UNIQUE,           -- e.g. 2025-2026
  start_date  DATE NOT NULL,
  end_date    DATE NOT NULL,
  is_current  TINYINT(1) NOT NULL DEFAULT 0,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS terms (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  academic_year_id INT UNSIGNED NOT NULL,
  name             ENUM('Term 1','Term 2','Term 3') NOT NULL,
  start_date       DATE NOT NULL,
  end_date         DATE NOT NULL,
  is_current       TINYINT(1) NOT NULL DEFAULT 0,
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_term_year_name (academic_year_id, name),
  CONSTRAINT fk_terms_year FOREIGN KEY (academic_year_id)
    REFERENCES academic_years(id) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB;

-- ----------------------------------------------------------------------------
-- 3. School Settings
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS settings (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  setting_key   VARCHAR(60) NOT NULL UNIQUE,
  setting_value TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- ----------------------------------------------------------------------------
-- 4. Teachers
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS teachers (
  id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id         INT UNSIGNED NULL UNIQUE,
  employee_no     VARCHAR(30) NOT NULL UNIQUE,
  first_name      VARCHAR(80) NOT NULL,
  last_name       VARCHAR(80) NOT NULL,
  gender          ENUM('Male','Female') NOT NULL,
  date_of_birth   DATE NULL,
  phone           VARCHAR(30) NULL,
  email           VARCHAR(120) NULL UNIQUE,
  address         VARCHAR(255) NULL,
  qualification   VARCHAR(120) NULL,
  specialization  VARCHAR(120) NULL,
  hire_date       DATE NOT NULL,
  status          ENUM('Active','Inactive') NOT NULL DEFAULT 'Active',
  photo           VARCHAR(255) NULL,
  created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_teachers_name (last_name, first_name),
  CONSTRAINT fk_teachers_user FOREIGN KEY (user_id)
    REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB;

-- ----------------------------------------------------------------------------
-- 5. Classes
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS classes (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name             VARCHAR(60) NOT NULL,             -- e.g. "Primary 3", "Form 2"
  level            ENUM('Nursery','Primary','Secondary') NOT NULL,
  section          VARCHAR(20) NOT NULL DEFAULT 'A',
  academic_year_id INT UNSIGNED NOT NULL,
  class_teacher_id INT UNSIGNED NULL,
  capacity         SMALLINT UNSIGNED NOT NULL DEFAULT 40,
  room             VARCHAR(40) NULL,
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_class_year_section (name, section, academic_year_id),
  CONSTRAINT fk_classes_year FOREIGN KEY (academic_year_id)
    REFERENCES academic_years(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_classes_teacher FOREIGN KEY (class_teacher_id)
    REFERENCES teachers(id) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB;

-- ----------------------------------------------------------------------------
-- 6. Students
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS students (
  id                INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id           INT UNSIGNED NULL UNIQUE,
  student_no        VARCHAR(30) NOT NULL UNIQUE,     -- auto-generated SAG-YYYY-NNNN
  first_name        VARCHAR(80) NOT NULL,
  last_name         VARCHAR(80) NOT NULL,
  gender            ENUM('Male','Female') NOT NULL,
  date_of_birth     DATE NULL,
  place_of_birth    VARCHAR(100) NULL,
  address           VARCHAR(255) NULL,
  phone             VARCHAR(30) NULL,
  email             VARCHAR(120) NULL,
  guardian_name     VARCHAR(120) NOT NULL,
  guardian_phone    VARCHAR(30) NOT NULL,
  guardian_relation VARCHAR(40) NULL,
  parent_user_id    INT UNSIGNED NULL,               -- links to a parent user account
  current_class_id  INT UNSIGNED NULL,
  admission_date    DATE NOT NULL,
  status            ENUM('Active','Inactive','Graduated','Transferred') NOT NULL DEFAULT 'Active',
  photo             VARCHAR(255) NULL,
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_students_name (last_name, first_name),
  INDEX idx_students_class (current_class_id),
  INDEX idx_students_status (status),
  INDEX idx_students_parent (parent_user_id),
  CONSTRAINT fk_students_user FOREIGN KEY (user_id)
    REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT fk_students_parent FOREIGN KEY (parent_user_id)
    REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT fk_students_class FOREIGN KEY (current_class_id)
    REFERENCES classes(id) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB;

-- ----------------------------------------------------------------------------
-- 7. Subjects & Class-Subject-Teacher assignments
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS subjects (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code        VARCHAR(20) NOT NULL UNIQUE,
  name        VARCHAR(100) NOT NULL,
  level       ENUM('Nursery','Primary','Secondary','All') NOT NULL DEFAULT 'All',
  is_active   TINYINT(1) NOT NULL DEFAULT 1,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS class_subjects (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  class_id         INT UNSIGNED NOT NULL,
  subject_id       INT UNSIGNED NOT NULL,
  teacher_id       INT UNSIGNED NULL,
  academic_year_id INT UNSIGNED NOT NULL,
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_class_subject_year (class_id, subject_id, academic_year_id),
  CONSTRAINT fk_cs_class FOREIGN KEY (class_id)
    REFERENCES classes(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_cs_subject FOREIGN KEY (subject_id)
    REFERENCES subjects(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_cs_teacher FOREIGN KEY (teacher_id)
    REFERENCES teachers(id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT fk_cs_year FOREIGN KEY (academic_year_id)
    REFERENCES academic_years(id) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB;

-- ----------------------------------------------------------------------------
-- 8. Enrollments (history of class placement per academic year)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS enrollments (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  student_id       INT UNSIGNED NOT NULL,
  class_id         INT UNSIGNED NOT NULL,
  academic_year_id INT UNSIGNED NOT NULL,
  term_id          INT UNSIGNED NULL,
  status           ENUM('Active','Transferred','Completed') NOT NULL DEFAULT 'Active',
  enrolled_at      DATE NOT NULL,
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_enrollment_student_year (student_id, academic_year_id),
  INDEX idx_enrollments_class (class_id),
  CONSTRAINT fk_enr_student FOREIGN KEY (student_id)
    REFERENCES students(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_enr_class FOREIGN KEY (class_id)
    REFERENCES classes(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_enr_year FOREIGN KEY (academic_year_id)
    REFERENCES academic_years(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_enr_term FOREIGN KEY (term_id)
    REFERENCES terms(id) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB;

-- ----------------------------------------------------------------------------
-- 9. Attendance
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS attendance (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  student_id   INT UNSIGNED NOT NULL,
  class_id     INT UNSIGNED NOT NULL,
  term_id      INT UNSIGNED NULL,
  attendance_date DATE NOT NULL,
  status       ENUM('Present','Absent','Late','Excused') NOT NULL,
  remark       VARCHAR(255) NULL,
  recorded_by  INT UNSIGNED NULL,
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_attendance_student_date (student_id, attendance_date),
  INDEX idx_attendance_date (attendance_date),
  INDEX idx_attendance_class_date (class_id, attendance_date),
  INDEX idx_attendance_status (status),
  CONSTRAINT fk_att_student FOREIGN KEY (student_id)
    REFERENCES students(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_att_class FOREIGN KEY (class_id)
    REFERENCES classes(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_att_term FOREIGN KEY (term_id)
    REFERENCES terms(id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT fk_att_user FOREIGN KEY (recorded_by)
    REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB;

-- ----------------------------------------------------------------------------
-- 10. Examinations & Marks
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS exams (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name             VARCHAR(80) NOT NULL,
  exam_type        ENUM('Examination','Test','Assessment','Exercise') NOT NULL DEFAULT 'Examination',
  term_id          INT UNSIGNED NOT NULL,
  academic_year_id INT UNSIGNED NOT NULL,
  start_date       DATE NULL,
  end_date         DATE NULL,
  max_marks        DECIMAL(6,2) NOT NULL DEFAULT 100.00,
  is_published     TINYINT(1) NOT NULL DEFAULT 0,
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_exam_term_name (term_id, name),
  CONSTRAINT fk_exams_term FOREIGN KEY (term_id)
    REFERENCES terms(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_exams_year FOREIGN KEY (academic_year_id)
    REFERENCES academic_years(id) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS marks (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  exam_id      INT UNSIGNED NOT NULL,
  student_id   INT UNSIGNED NOT NULL,
  subject_id   INT UNSIGNED NOT NULL,
  class_id     INT UNSIGNED NOT NULL,
  score        DECIMAL(6,2) NOT NULL,
  max_score    DECIMAL(6,2) NOT NULL DEFAULT 100.00,
  grade        VARCHAR(2) NOT NULL,
  remark       VARCHAR(120) NULL,
  entered_by   INT UNSIGNED NULL,
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_marks_exam_student_subject (exam_id, student_id, subject_id),
  INDEX idx_marks_student (student_id),
  INDEX idx_marks_exam (exam_id),
  CONSTRAINT fk_marks_exam FOREIGN KEY (exam_id)
    REFERENCES exams(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_marks_student FOREIGN KEY (student_id)
    REFERENCES students(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_marks_subject FOREIGN KEY (subject_id)
    REFERENCES subjects(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_marks_class FOREIGN KEY (class_id)
    REFERENCES classes(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_marks_user FOREIGN KEY (entered_by)
    REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB;

-- ----------------------------------------------------------------------------
-- 11. School Fees, Invoices & Payments
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fee_types (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name        VARCHAR(80) NOT NULL UNIQUE,
  description VARCHAR(255) NULL,
  amount      DECIMAL(10,2) NOT NULL,
  level       ENUM('Nursery','Primary','Secondary','All') NOT NULL DEFAULT 'All',
  is_active   TINYINT(1) NOT NULL DEFAULT 1,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS fee_invoices (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  invoice_no       VARCHAR(30) NOT NULL UNIQUE,
  student_id       INT UNSIGNED NOT NULL,
  term_id          INT UNSIGNED NOT NULL,
  academic_year_id INT UNSIGNED NOT NULL,
  fee_type_id      INT UNSIGNED NOT NULL,
  amount_due       DECIMAL(10,2) NOT NULL,
  due_date         DATE NULL,
  status           ENUM('Pending','Partial','Paid') NOT NULL DEFAULT 'Pending',
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_invoice_student_term_type (student_id, term_id, fee_type_id),
  INDEX idx_invoices_student (student_id),
  INDEX idx_invoices_status (status),
  CONSTRAINT fk_inv_student FOREIGN KEY (student_id)
    REFERENCES students(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_inv_term FOREIGN KEY (term_id)
    REFERENCES terms(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_inv_year FOREIGN KEY (academic_year_id)
    REFERENCES academic_years(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_inv_type FOREIGN KEY (fee_type_id)
    REFERENCES fee_types(id) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS payments (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  receipt_no   VARCHAR(30) NOT NULL UNIQUE,
  invoice_id   INT UNSIGNED NOT NULL,
  student_id   INT UNSIGNED NOT NULL,
  amount       DECIMAL(10,2) NOT NULL,
  payment_date DATE NOT NULL,
  method       ENUM('Cash','Mobile Money','Bank Transfer','Cheque') NOT NULL DEFAULT 'Cash',
  reference_no VARCHAR(60) NULL,
  received_by  INT UNSIGNED NULL,
  note         VARCHAR(255) NULL,
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_payments_student (student_id),
  INDEX idx_payments_date (payment_date),
  CONSTRAINT fk_pay_invoice FOREIGN KEY (invoice_id)
    REFERENCES fee_invoices(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_pay_student FOREIGN KEY (student_id)
    REFERENCES students(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_pay_user FOREIGN KEY (received_by)
    REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB;

