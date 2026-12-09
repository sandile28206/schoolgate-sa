-- SchoolGate SA – MySQL 8 schema (utf8mb4). Select the target database before importing this file.
SET FOREIGN_KEY_CHECKS=0;

CREATE TABLE roles (id TINYINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, code VARCHAR(40) NOT NULL UNIQUE, name VARCHAR(80) NOT NULL) ENGINE=InnoDB;
CREATE TABLE permissions (id INT UNSIGNED PRIMARY KEY AUTO_INCREMENT, code VARCHAR(60) NOT NULL UNIQUE, description VARCHAR(200)) ENGINE=InnoDB;
CREATE TABLE role_permissions (role_id TINYINT UNSIGNED NOT NULL, permission_id INT UNSIGNED NOT NULL, PRIMARY KEY(role_id,permission_id),
  FOREIGN KEY(role_id) REFERENCES roles(id), FOREIGN KEY(permission_id) REFERENCES permissions(id)) ENGINE=InnoDB;

-- Platform super admins and parent/guardian accounts
CREATE TABLE platform_users (id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, type ENUM('super_admin','parent') NOT NULL,
  full_name VARCHAR(150) NOT NULL, email VARCHAR(190) NOT NULL UNIQUE, password_hash VARCHAR(255) NOT NULL, phone VARCHAR(30),
  popia_consent_at DATETIME NULL, status ENUM('active','disabled') NOT NULL DEFAULT 'active', failed_logins TINYINT UNSIGNED NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, KEY idx_type(type)) ENGINE=InnoDB;

CREATE TABLE schools (id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, name VARCHAR(200) NOT NULL, emis_number VARCHAR(20) UNIQUE, logo_path VARCHAR(255),
  address VARCHAR(255), province ENUM('Gauteng','Western Cape','KwaZulu-Natal','Eastern Cape','Limpopo','Mpumalanga','North West','Free State','Northern Cape') NOT NULL,
  district VARCHAR(120) NOT NULL, phone VARCHAR(30), email VARCHAR(190) NOT NULL, school_type ENUM('Public','Independent') NOT NULL DEFAULT 'Public',
  representative_name VARCHAR(150), representative_email VARCHAR(190), announcement TEXT,
  applications_open DATE, applications_close DATE,
  status ENUM('pending','approved','suspended') NOT NULL DEFAULT 'pending', approved_by BIGINT UNSIGNED NULL, approved_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_search(status,province,district), FOREIGN KEY(approved_by) REFERENCES platform_users(id)) ENGINE=InnoDB;

CREATE TABLE school_users (id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, school_id BIGINT UNSIGNED NOT NULL, role_id TINYINT UNSIGNED NOT NULL,
  full_name VARCHAR(150) NOT NULL, email VARCHAR(190) NOT NULL UNIQUE, password_hash VARCHAR(255) NOT NULL,
  status ENUM('active','disabled') NOT NULL DEFAULT 'active', created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_school(school_id), FOREIGN KEY(school_id) REFERENCES schools(id), FOREIGN KEY(role_id) REFERENCES roles(id)) ENGINE=InnoDB;

CREATE TABLE grades (id TINYINT UNSIGNED PRIMARY KEY, name VARCHAR(20) NOT NULL, requires_stream BOOLEAN NOT NULL) ENGINE=InnoDB;
CREATE TABLE streams (id TINYINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, name VARCHAR(30) NOT NULL UNIQUE) ENGINE=InnoDB;
CREATE TABLE subjects (id INT UNSIGNED PRIMARY KEY AUTO_INCREMENT, name VARCHAR(100) NOT NULL UNIQUE) ENGINE=InnoDB;
CREATE TABLE school_grades (school_id BIGINT UNSIGNED NOT NULL, grade_id TINYINT UNSIGNED NOT NULL, PRIMARY KEY(school_id,grade_id),
  FOREIGN KEY(school_id) REFERENCES schools(id), FOREIGN KEY(grade_id) REFERENCES grades(id)) ENGINE=InnoDB;
CREATE TABLE school_streams (school_id BIGINT UNSIGNED NOT NULL, stream_id TINYINT UNSIGNED NOT NULL, PRIMARY KEY(school_id,stream_id),
  FOREIGN KEY(school_id) REFERENCES schools(id), FOREIGN KEY(stream_id) REFERENCES streams(id)) ENGINE=InnoDB;
CREATE TABLE school_subjects (id INT UNSIGNED PRIMARY KEY AUTO_INCREMENT, school_id BIGINT UNSIGNED NOT NULL, stream_id TINYINT UNSIGNED NULL,
  subject_id INT UNSIGNED NOT NULL, UNIQUE KEY uq(school_id,stream_id,subject_id),
  FOREIGN KEY(school_id) REFERENCES schools(id), FOREIGN KEY(stream_id) REFERENCES streams(id), FOREIGN KEY(subject_id) REFERENCES subjects(id)) ENGINE=InnoDB;
CREATE TABLE school_capacity (id INT UNSIGNED PRIMARY KEY AUTO_INCREMENT, school_id BIGINT UNSIGNED NOT NULL, grade_id TINYINT UNSIGNED NULL COMMENT 'NULL = whole school',
  stream_id TINYINT UNSIGNED NULL, intake_year YEAR NOT NULL, capacity SMALLINT UNSIGNED NOT NULL, UNIQUE KEY uq(school_id,grade_id,stream_id,intake_year),
  FOREIGN KEY(school_id) REFERENCES schools(id), FOREIGN KEY(grade_id) REFERENCES grades(id), FOREIGN KEY(stream_id) REFERENCES streams(id)) ENGINE=InnoDB;

-- Versioned, school-specific admission rules (rules JSON: min average, subject minimums, progression, continuity)
CREATE TABLE admission_requirements (id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, school_id BIGINT UNSIGNED NOT NULL, grade_id TINYINT UNSIGNED NULL COMMENT 'NULL = all grades',
  stream_id TINYINT UNSIGNED NULL, current_version INT UNSIGNED NOT NULL DEFAULT 1, UNIQUE KEY uq(school_id,grade_id,stream_id),
  FOREIGN KEY(school_id) REFERENCES schools(id), FOREIGN KEY(grade_id) REFERENCES grades(id), FOREIGN KEY(stream_id) REFERENCES streams(id)) ENGINE=InnoDB;
CREATE TABLE requirement_versions (id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, requirement_id BIGINT UNSIGNED NOT NULL, school_id BIGINT UNSIGNED NOT NULL,
  version INT UNSIGNED NOT NULL, min_average DECIMAL(5,2) NOT NULL, rules_json JSON NOT NULL, required_documents JSON, created_by BIGINT UNSIGNED, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq(requirement_id,version), CHECK (min_average BETWEEN 0 AND 100),
  FOREIGN KEY(requirement_id) REFERENCES admission_requirements(id), FOREIGN KEY(school_id) REFERENCES schools(id), FOREIGN KEY(created_by) REFERENCES school_users(id)) ENGINE=InnoDB;

CREATE TABLE students (id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, parent_user_id BIGINT UNSIGNED NOT NULL, full_name VARCHAR(150) NOT NULL, date_of_birth DATE NOT NULL,
  id_number_enc VARBINARY(255) NULL COMMENT 'AES-encrypted by the application', gender VARCHAR(20), address VARCHAR(255) NOT NULL, previous_school VARCHAR(200), current_grade TINYINT UNSIGNED,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, KEY idx_parent(parent_user_id), FOREIGN KEY(parent_user_id) REFERENCES platform_users(id)) ENGINE=InnoDB;
CREATE TABLE guardians (id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, parent_user_id BIGINT UNSIGNED NOT NULL, student_id BIGINT UNSIGNED NOT NULL, full_name VARCHAR(150) NOT NULL,
  phone VARCHAR(30) NOT NULL, email VARCHAR(190) NOT NULL, relationship VARCHAR(40) NOT NULL, consent_given_at DATETIME NOT NULL,
  FOREIGN KEY(parent_user_id) REFERENCES platform_users(id), FOREIGN KEY(student_id) REFERENCES students(id)) ENGINE=InnoDB;

-- One student, many applications: each row belongs to exactly one school
CREATE TABLE applications (id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, reference_no VARCHAR(20) NOT NULL UNIQUE, school_id BIGINT UNSIGNED NOT NULL,
  student_id BIGINT UNSIGNED NOT NULL, parent_user_id BIGINT UNSIGNED NOT NULL, grade_id TINYINT UNSIGNED NOT NULL, stream_id TINYINT UNSIGNED NULL,
  intake_year YEAR NOT NULL, status ENUM('Draft','Submitted','Under Review','Documents Pending','Documents Verified','Academic Assessment Pending','Qualified','Not Qualified','Waitlisted','Provisionally Accepted','Accepted','Rejected') NOT NULL DEFAULT 'Draft',
  submitted_at DATETIME NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_one_per_school(school_id,student_id,grade_id,intake_year), KEY idx_school_status(school_id,status), KEY idx_parent(parent_user_id),
  FOREIGN KEY(school_id) REFERENCES schools(id), FOREIGN KEY(student_id) REFERENCES students(id), FOREIGN KEY(parent_user_id) REFERENCES platform_users(id),
  FOREIGN KEY(grade_id) REFERENCES grades(id), FOREIGN KEY(stream_id) REFERENCES streams(id)) ENGINE=InnoDB;

CREATE TABLE application_documents (id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, school_id BIGINT UNSIGNED NOT NULL, application_id BIGINT UNSIGNED NOT NULL,
  kind VARCHAR(60) NOT NULL, original_name VARCHAR(255) NOT NULL, storage_key VARCHAR(255) NOT NULL COMMENT 'private storage path, never public', mime_type VARCHAR(80) NOT NULL,
  size_bytes INT UNSIGNED NOT NULL, status ENUM('Pending verification','Verified','Rejected','Replacement required') NOT NULL DEFAULT 'Pending verification',
  replaces_id BIGINT UNSIGNED NULL, uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, CHECK (size_bytes<=5242880),
  KEY idx_app(application_id), KEY idx_school(school_id), FOREIGN KEY(school_id) REFERENCES schools(id), FOREIGN KEY(application_id) REFERENCES applications(id), FOREIGN KEY(replaces_id) REFERENCES application_documents(id)) ENGINE=InnoDB;
CREATE TABLE document_verifications (id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, school_id BIGINT UNSIGNED NOT NULL, document_id BIGINT UNSIGNED NOT NULL,
  verified_by BIGINT UNSIGNED NOT NULL, result ENUM('Verified','Rejected','Replacement required') NOT NULL, note VARCHAR(500), created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(school_id) REFERENCES schools(id), FOREIGN KEY(document_id) REFERENCES application_documents(id), FOREIGN KEY(verified_by) REFERENCES school_users(id)) ENGINE=InnoDB;

CREATE TABLE academic_reports (id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, school_id BIGINT UNSIGNED NOT NULL, application_id BIGINT UNSIGNED NOT NULL, document_id BIGINT UNSIGNED NULL,
  grade_completed TINYINT UNSIGNED, ocr_status ENUM('pending','processed','failed','manual') NOT NULL DEFAULT 'pending', ocr_confidence DECIMAL(5,2), created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(school_id) REFERENCES schools(id), FOREIGN KEY(application_id) REFERENCES applications(id), FOREIGN KEY(document_id) REFERENCES application_documents(id)) ENGINE=InnoDB;
CREATE TABLE extracted_marks (id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, school_id BIGINT UNSIGNED NOT NULL, report_id BIGINT UNSIGNED NOT NULL, subject_name VARCHAR(100) NOT NULL,
  mark DECIMAL(5,2) NULL, confidence DECIMAL(5,2), source ENUM('ocr','manual') NOT NULL DEFAULT 'ocr', corrected_by BIGINT UNSIGNED NULL, CHECK (mark IS NULL OR mark BETWEEN 0 AND 100),
  FOREIGN KEY(school_id) REFERENCES schools(id), FOREIGN KEY(report_id) REFERENCES academic_reports(id), FOREIGN KEY(corrected_by) REFERENCES school_users(id)) ENGINE=InnoDB;
CREATE TABLE academic_assessments (id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, school_id BIGINT UNSIGNED NOT NULL, application_id BIGINT UNSIGNED NOT NULL, requirement_version_id BIGINT UNSIGNED NOT NULL,
  result ENUM('MEETS REQUIREMENTS','BELOW REQUIREMENTS','MISSING INFORMATION','REQUIRES MANUAL REVIEW') NOT NULL, details_json JSON NOT NULL, created_by BIGINT UNSIGNED NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(school_id) REFERENCES schools(id), FOREIGN KEY(application_id) REFERENCES applications(id), FOREIGN KEY(requirement_version_id) REFERENCES requirement_versions(id)) ENGINE=InnoDB;

CREATE TABLE application_status_history (id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, school_id BIGINT UNSIGNED NOT NULL, application_id BIGINT UNSIGNED NOT NULL, status VARCHAR(40) NOT NULL,
  changed_by_type ENUM('parent','school_user','system') NOT NULL, changed_by_id BIGINT UNSIGNED NULL, actor_name VARCHAR(150), reason VARCHAR(500), created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_app(application_id), FOREIGN KEY(school_id) REFERENCES schools(id), FOREIGN KEY(application_id) REFERENCES applications(id)) ENGINE=InnoDB;
CREATE TABLE admission_decisions (id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, school_id BIGINT UNSIGNED NOT NULL, application_id BIGINT UNSIGNED NOT NULL, decision ENUM('Accepted','Rejected','Waitlisted','Provisionally Accepted') NOT NULL,
  reason VARCHAR(500), decided_by BIGINT UNSIGNED NOT NULL, decided_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(school_id) REFERENCES schools(id), FOREIGN KEY(application_id) REFERENCES applications(id), FOREIGN KEY(decided_by) REFERENCES school_users(id)) ENGINE=InnoDB;
CREATE TABLE admission_offers (id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, school_id BIGINT UNSIGNED NOT NULL, application_id BIGINT UNSIGNED NOT NULL UNIQUE, issued_at DATETIME NOT NULL, expires_at DATETIME NULL,
  accepted_at DATETIME NULL, letter_path VARCHAR(255), FOREIGN KEY(school_id) REFERENCES schools(id), FOREIGN KEY(application_id) REFERENCES applications(id)) ENGINE=InnoDB;

CREATE TABLE application_comments (id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, school_id BIGINT UNSIGNED NOT NULL, application_id BIGINT UNSIGNED NOT NULL,
  author_id BIGINT UNSIGNED NOT NULL, author_name VARCHAR(150) NOT NULL, body VARCHAR(1000) NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_app(application_id), FOREIGN KEY(school_id) REFERENCES schools(id), FOREIGN KEY(application_id) REFERENCES applications(id), FOREIGN KEY(author_id) REFERENCES school_users(id)) ENGINE=InnoDB;

CREATE TABLE notifications (id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, recipient_type ENUM('parent','school_user') NOT NULL, recipient_id BIGINT UNSIGNED NOT NULL, school_id BIGINT UNSIGNED NULL,
  message VARCHAR(500) NOT NULL, email_sent BOOLEAN NOT NULL DEFAULT FALSE, read_at DATETIME NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, KEY idx_rcpt(recipient_type,recipient_id,read_at)) ENGINE=InnoDB;
CREATE TABLE activity_logs (id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, school_id BIGINT UNSIGNED NULL, actor_type VARCHAR(20) NOT NULL, actor_id BIGINT UNSIGNED NULL, action VARCHAR(100) NOT NULL,
  entity VARCHAR(50), entity_id BIGINT UNSIGNED, ip_address VARCHAR(45), created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, KEY idx_school(school_id,created_at)) ENGINE=InnoDB;

SET FOREIGN_KEY_CHECKS=1;
