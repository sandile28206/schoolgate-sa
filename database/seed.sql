-- Reference data only. Select the target database before importing this file.
-- Demo schools and users are created by: npm run seed (passwords are properly hashed).
INSERT INTO roles(code,name) VALUES ('SCHOOL_OWNER','School Owner'),('SCHOOL_ADMIN','School Administrator'),('ADMISSION_OFFICER','Admission Officer'),('ACADEMIC_OFFICER','Academic Officer'),('DOCUMENT_OFFICER','Document Verification Officer');
INSERT INTO permissions(code,description) VALUES ('application.view','View applications'),('document.verify','Verify documents'),('assessment.review','Review academic assessments'),('decision.make','Make admission decisions'),('staff.manage','Manage staff'),('settings.manage','Manage school settings'),('report.export','Export reports');
INSERT INTO role_permissions SELECT r.id,p.id FROM roles r JOIN permissions p WHERE r.code IN('SCHOOL_OWNER','SCHOOL_ADMIN');
INSERT INTO role_permissions SELECT r.id,p.id FROM roles r JOIN permissions p WHERE r.code='ADMISSION_OFFICER' AND p.code IN('application.view','decision.make');
INSERT INTO role_permissions SELECT r.id,p.id FROM roles r JOIN permissions p WHERE r.code='ACADEMIC_OFFICER' AND p.code IN('application.view','assessment.review');
INSERT INTO role_permissions SELECT r.id,p.id FROM roles r JOIN permissions p WHERE r.code='DOCUMENT_OFFICER' AND p.code IN('application.view','document.verify');
INSERT INTO grades(id,name,requires_stream) VALUES (8,'Grade 8',0),(9,'Grade 9',0),(10,'Grade 10',1),(11,'Grade 11',1),(12,'Grade 12',1);
INSERT INTO streams(name) VALUES ('Science'),('Commerce'),('General');
INSERT INTO subjects(name) VALUES ('English'),('Mathematics'),('Mathematical Literacy'),('Physical Sciences'),('Life Sciences'),('Accounting'),('Business Studies'),('Economics'),('Geography'),('History');
