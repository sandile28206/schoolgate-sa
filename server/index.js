require("dotenv").config();
const express = require("express"), mysql = require("mysql2/promise"), bcrypt = require("bcryptjs"), jwt = require("jsonwebtoken");
const multer = require("multer"), helmet = require("helmet"), rateLimit = require("express-rate-limit");
const crypto = require("crypto"), path = require("path");
const getDbConfig = require("./db-config"), createDocumentStorage = require("./document-storage");

const SECRET = process.env.JWT_SECRET;
if (!SECRET || SECRET.length < 24 || !process.env.ENCRYPTION_KEY) { console.error("Set JWT_SECRET (24+ chars) and ENCRYPTION_KEY in .env"); process.exit(1); }
const KEY = crypto.createHash("sha256").update(process.env.ENCRYPTION_KEY).digest();
const pool = mysql.createPool({ ...getDbConfig(), waitForConnections: true, connectionLimit: 10, dateStrings: true });

// ---------- helpers ----------
const S = x => (x == null ? x : String(x));
const bad = (m, c) => { const e = new Error(m); e.status = c || 400; return e; };
const wrap = f => (q, s, n) => Promise.resolve(f(q, s)).catch(n);
const okEmail = e => typeof e === "string" && /^\S+@\S+\.\S+$/.test(e) && e.length <= 190;
const clean = (x, n) => String(x == null ? "" : x).trim().slice(0, n);
const stamp = t => String(t).slice(0, 16);
function enc(t) { if (!t) return null; const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", KEY, iv); const b = Buffer.concat([c.update(t, "utf8"), c.final()]); return Buffer.concat([iv, c.getAuthTag(), b]); }
function dec(b) { if (!b) return ""; try { const d = crypto.createDecipheriv("aes-256-gcm", KEY, b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8"); } catch (e) { return ""; } }
async function tx(fn) { const c = await pool.getConnection(); try { await c.beginTransaction(); const r = await fn(c); await c.commit(); return r; } catch (e) { await c.rollback(); throw e; } finally { c.release(); } }
async function notify(type, id, msg, sid) { await pool.query("INSERT INTO notifications(recipient_type,recipient_id,school_id,message) VALUES (?,?,?,?)", [type, id, sid || null, msg.slice(0, 500)]); } // email_sent stays FALSE until a mailer is plugged in
async function notifySchool(sid, msg) { const [r] = await pool.query('SELECT id FROM school_users WHERE school_id=? AND status="active"', [sid]); for (const x of r) await notify("school_user", x.id, msg, sid); }
async function audit(u, action, entity, eid, ip) { await pool.query("INSERT INTO activity_logs(school_id,actor_type,actor_id,action,entity,entity_id,ip_address) VALUES (?,?,?,?,?,?,?)", [(u && u.sid) || null, u ? u.r : "system", u ? u.id : null, action, entity || null, eid || null, ip || null]); }
function auth(roles) { return (q, s, n) => { try { const p = jwt.verify((q.headers.authorization || "").slice(7), SECRET); if (roles && !roles.includes(p.r)) return s.status(403).json({ error: "Forbidden" }); q.u = p; n(); } catch (e) { s.status(401).json({ error: "Please log in" }); } }; }
async function can(u, codes) { if (u.r !== "school") return false; const [r] = await pool.query('SELECT 1 FROM school_users su JOIN role_permissions rp ON rp.role_id=su.role_id JOIN permissions p ON p.id=rp.permission_id WHERE su.id=? AND su.status="active" AND p.code IN (?) LIMIT 1', [u.id, codes]); return r.length > 0; }
const perm = (...codes) => (q, s, n) => can(q.u, codes).then(ok => (ok ? n() : s.status(403).json({ error: "You do not have permission for this action" }))).catch(n);
const sign = (r, id, name, sid) => jwt.sign({ r, id, n: name, sid: sid || null }, SECRET, { expiresIn: "8h" });

// Every school-side lookup is scoped by the school id taken from the signed token, never from the request.
async function schoolApp(q) { const id = parseInt(q.params.id); if (!id) throw bad("Application not found", 404); const [r] = await pool.query('SELECT * FROM applications WHERE id=? AND school_id=? AND status<>"Draft"', [id, q.u.sid]); if (!r[0]) throw bad("Application not found", 404); return r[0]; }
async function parentApp(id, uid) { id = parseInt(id); if (!id) throw bad("Application not found", 404); const [r] = await pool.query("SELECT * FROM applications WHERE id=? AND parent_user_id=?", [id, uid]); if (!r[0]) throw bad("Application not found", 404); return r[0]; }
async function currentReq(sid, c) { const [r] = await (c || pool).query("SELECT rv.id,rv.version,rv.min_average,rv.rules_json FROM admission_requirements r JOIN requirement_versions rv ON rv.requirement_id=r.id AND rv.version=r.current_version WHERE r.school_id=? AND r.grade_id IS NULL", [sid]); return r[0]; }
function assess(marks, docs, rv) {
  const q = typeof rv.rules_json === "string" ? JSON.parse(rv.rules_json) : rv.rules_json, subs = q.subs || {}, min = Number(rv.min_average), items = [];
  let res = "MEETS REQUIREMENTS";
  if (!docs.some(d => d.kind === "School report")) return { result: "MISSING INFORMATION", items: ["No school report uploaded"] };
  if (!marks.length) return { result: "MISSING INFORMATION", items: ["No marks captured"] };
  const avg = marks.reduce((t, m) => t + Number(m.mark), 0) / marks.length;
  items.push("Average " + avg.toFixed(1) + "% against required " + min + "%"); if (avg < min) res = "BELOW REQUIREMENTS";
  for (const k of Object.keys(subs)) { const m = marks.find(x => x.subject_name.toLowerCase() === k.toLowerCase());
    if (!m) { items.push(k + ": no mark found"); if (res === "MEETS REQUIREMENTS") res = "REQUIRES MANUAL REVIEW"; }
    else if (Number(m.mark) < subs[k]) { items.push(k + ": " + m.mark + "% below " + subs[k] + "%"); res = "BELOW REQUIREMENTS"; } else items.push(k + ": " + m.mark + "% meets " + subs[k] + "%"); }
  return { result: res, items };
}
async function loadSchools(where, params, isSuper) {
  const [rows] = await pool.query("SELECT s.*,(SELECT GROUP_CONCAT(grade_id) FROM school_grades g WHERE g.school_id=s.id) gr,(SELECT capacity FROM school_capacity c WHERE c.school_id=s.id AND c.grade_id IS NULL ORDER BY intake_year DESC LIMIT 1) cap,(SELECT COUNT(*) FROM applications a WHERE a.school_id=s.id AND a.status<>'Draft') appCount FROM schools s " + where + " ORDER BY s.name", params);
  const out = [];
  for (const s of rows) { const rv = await currentReq(s.id); const rules = rv ? (typeof rv.rules_json === "string" ? JSON.parse(rv.rules_json) : rv.rules_json) : {};
    out.push({ id: S(s.id), name: s.name, emis: s.emis_number, prov: s.province, dist: s.district, grades: (s.gr || "").split(",").filter(Boolean).map(Number).sort((a, b) => a - b), cap: s.cap || 0,
      open: s.applications_open, close: s.applications_close, status: s.status, ann: s.announcement || "", req: { v: rv ? rv.version : 1, minAvg: rv ? Number(rv.min_average) : 50, subs: rules.subs || {} }, appCount: isSuper ? s.appCount : undefined }); }
  return out;
}
async function loadApps(where, params) {
  const [A] = await pool.query("SELECT a.id,a.reference_no ref,a.school_id,a.parent_user_id,a.grade_id grade,st.name stream,a.status,s.full_name sname,s.date_of_birth dob,s.id_number_enc idn,s.gender,s.address addr,s.previous_school prev,s.current_grade cur,g.full_name gname,g.phone gphone,g.email gemail,g.relationship grel FROM applications a JOIN students s ON s.id=a.student_id LEFT JOIN guardians g ON g.id=(SELECT MAX(id) FROM guardians WHERE student_id=a.student_id) LEFT JOIN streams st ON st.id=a.stream_id WHERE " + where + " ORDER BY a.id", params);
  if (!A.length) return [];
  const ids = A.map(a => a.id);
  const [D] = await pool.query("SELECT id,application_id,kind,original_name,status FROM application_documents WHERE application_id IN (?) ORDER BY id", [ids]);
  const [M] = await pool.query("SELECT r.application_id,m.subject_name,m.mark FROM academic_reports r JOIN extracted_marks m ON m.report_id=r.id WHERE r.application_id IN (?) ORDER BY m.id", [ids]);
  const [C] = await pool.query("SELECT application_id,author_name,body,created_at FROM application_comments WHERE application_id IN (?) ORDER BY id", [ids]);
  const [H] = await pool.query("SELECT application_id,status,actor_name,reason,created_at FROM application_status_history WHERE application_id IN (?) ORDER BY id", [ids]);
  return A.map(a => ({ id: S(a.id), ref: a.ref, schoolId: S(a.school_id), parentId: S(a.parent_user_id), grade: a.grade, stream: a.stream || "", status: a.status,
    student: { name: a.sname, dob: a.dob, id: dec(a.idn), gender: a.gender || "", addr: a.addr, prev: a.prev || "", cur: S(a.cur || "7") },
    guardian: { name: a.gname || "", phone: a.gphone || "", email: a.gemail || "", rel: a.grel || "Mother" },
    docs: D.filter(d => d.application_id === a.id).map(d => ({ id: S(d.id), kind: d.kind, name: d.original_name, status: d.status })),
    marks: M.filter(m => m.application_id === a.id).map(m => ({ s: m.subject_name, m: Number(m.mark) })),
    comments: C.filter(c => c.application_id === a.id).map(c => ({ t: c.body, by: c.author_name, at: stamp(c.created_at) })),
    history: H.filter(h => h.application_id === a.id).map(h => ({ s: h.status, by: h.actor_name || "", reason: h.reason || "", at: stamp(h.created_at) })) }));
}
async function history(c, a, status, who, uid, type, reason) { await c.query("INSERT INTO application_status_history(school_id,application_id,status,changed_by_type,changed_by_id,actor_name,reason) VALUES (?,?,?,?,?,?,?)", [a.school_id, a.id, status, type, uid, who, reason || null]); }

// ---------- app ----------
const app = express();
app.set("trust proxy", 1);
app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", "data:", "blob:"], frameSrc: ["'self'", "blob:"], objectSrc: ["'none'"], frameAncestors: ["'none'"] } } }));
app.use(express.json({ limit: "100kb" }));
const corsOrigins = new Set((process.env.CORS_ORIGIN || "").split(",").map(x => x.trim()).filter(Boolean));
app.use((q, s, n) => {
  const origin = q.get("Origin");
  if (origin && corsOrigins.has(origin)) {
    s.setHeader("Access-Control-Allow-Origin", origin);
    s.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    s.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, OPTIONS");
    s.setHeader("Vary", "Origin");
    if (q.method === "OPTIONS") return s.sendStatus(204);
  }
  n();
});
app.use("/api", rateLimit({ windowMs: 15 * 60 * 1000, limit: 600, standardHeaders: true, legacyHeaders: false }));
const strict = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false, message: { error: "Too many attempts. Try again later." } });
app.use(express.static(path.join(__dirname, "..", "public")));

const documentStorage = createDocumentStorage();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 }, fileFilter: (q, f, cb) => cb(null, /\.(pdf|jpe?g|png)$/i.test(f.originalname)) });
function magic(b) { const h = b.subarray(0, 4).toString("hex"); return h.startsWith("25504446") ? "application/pdf" : h.startsWith("ffd8ff") ? "image/jpeg" : h === "89504e47" ? "image/png" : null; }

app.get("/api/health", wrap(async (q, s) => {
  await pool.query("SELECT 1");
  s.json({ status: "ok" });
}));

// --- auth ---
app.post("/api/auth/register", strict, wrap(async (q, s) => {
  const n = clean(q.body.name, 150), e = clean(q.body.email, 190).toLowerCase(), p = String(q.body.password || "");
  if (!n || !okEmail(e) || p.length < 8 || p.length > 100) throw bad("Enter your name, a valid email and a password of 8+ characters.");
  if (q.body.consent !== true) throw bad("POPIA consent is required.");
  const [x] = await pool.query("SELECT 1 FROM platform_users WHERE email=? UNION SELECT 1 FROM school_users WHERE email=?", [e, e]); if (x.length) throw bad("That email is already registered.", 409);
  const [r] = await pool.query('INSERT INTO platform_users(type,full_name,email,password_hash,popia_consent_at) VALUES ("parent",?,?,?,NOW())', [n, e, await bcrypt.hash(p, 12)]);
  await audit({ r: "parent", id: r.insertId }, "parent.register", "platform_users", r.insertId, q.ip); s.json({ token: sign("parent", r.insertId, n) });
}));
app.post("/api/auth/login", strict, wrap(async (q, s) => {
  const e = clean(q.body.email, 190).toLowerCase(), p = String(q.body.password || "");
  let [u] = await pool.query('SELECT id,type,full_name,password_hash FROM platform_users WHERE email=? AND status="active"', [e]), tok;
  if (u[0] && await bcrypt.compare(p, u[0].password_hash)) tok = sign(u[0].type === "super_admin" ? "super" : "parent", u[0].id, u[0].full_name);
  else { [u] = await pool.query('SELECT id,full_name,school_id,password_hash FROM school_users WHERE email=? AND status="active"', [e]); if (u[0] && await bcrypt.compare(p, u[0].password_hash)) tok = sign("school", u[0].id, u[0].full_name, u[0].school_id); }
  if (!tok) throw bad("Incorrect email or password.", 401);
  await audit(jwt.decode(tok), "login", null, null, q.ip); s.json({ token: tok });
}));
app.post("/api/schools/register", strict, wrap(async (q, s) => {
  const b = q.body, e = clean(b.email, 190).toLowerCase(), p = String(b.password || ""), prov = clean(b.prov, 40);
  if (!clean(b.name, 200) || !clean(b.emis, 20) || !clean(b.dist, 120) || !clean(b.rep, 150) || !okEmail(e) || p.length < 8) throw bad("Please complete all fields (password 8+ characters).");
  if (!["Gauteng", "Western Cape", "KwaZulu-Natal", "Eastern Cape", "Limpopo", "Mpumalanga", "North West", "Free State", "Northern Cape"].includes(prov)) throw bad("Select a province.");
  const [x] = await pool.query("SELECT 1 FROM platform_users WHERE email=? UNION SELECT 1 FROM school_users WHERE email=?", [e, e]); if (x.length) throw bad("That email is already registered.", 409);
  const hash = await bcrypt.hash(p, 12), yr = new Date().getFullYear();
  const sid = await tx(async c => {
    const [r] = await c.query("INSERT INTO schools(name,emis_number,province,district,email,school_type,representative_name,representative_email,applications_open,applications_close) VALUES (?,?,?,?,?,?,?,?,?,?)", [clean(b.name, 200), clean(b.emis, 20), prov, clean(b.dist, 120), e, b.type === "Independent" ? "Independent" : "Public", clean(b.rep, 150), e, yr + "-01-01", yr + 1 + "-12-31"]);
    const id = r.insertId; await c.query("INSERT INTO school_grades SELECT ?,id FROM grades", [id]); await c.query("INSERT INTO school_capacity(school_id,grade_id,intake_year,capacity) VALUES (?,NULL,?,50)", [id, yr]);
    const [rq] = await c.query("INSERT INTO admission_requirements(school_id,grade_id,current_version) VALUES (?,NULL,1)", [id]);
    await c.query("INSERT INTO requirement_versions(requirement_id,school_id,version,min_average,rules_json) VALUES (?,?,1,50,?)", [rq.insertId, id, JSON.stringify({ subs: {} })]);
    const [ro] = await c.query('SELECT id FROM roles WHERE code="SCHOOL_OWNER"'); await c.query("INSERT INTO school_users(school_id,role_id,full_name,email,password_hash) VALUES (?,?,?,?,?)", [id, ro[0].id, clean(b.rep, 150), e, hash]); return id; });
  await audit(null, "school.register", "schools", sid, q.ip); s.json({ ok: true });
}));

// --- bootstrap (everything is scoped to the caller) ---
app.get("/api/bootstrap", wrap(async (q, s) => {
  let u = null; try { u = jwt.verify((q.headers.authorization || "").slice(7), SECRET); } catch (e) { }
  let me = null;
  if (u) { if (u.r === "school") { const [r] = await pool.query('SELECT su.id,su.full_name,su.email,su.school_id,ro.code FROM school_users su JOIN roles ro ON ro.id=su.role_id WHERE su.id=? AND su.status="active"', [u.id]); if (r[0]) me = { id: S(r[0].id), role: "school", name: r[0].full_name, email: r[0].email, schoolId: S(r[0].school_id), sub: r[0].code }; }
    else { const [r] = await pool.query('SELECT id,full_name,email FROM platform_users WHERE id=? AND status="active"', [u.id]); if (r[0]) me = { id: S(r[0].id), role: u.r, name: r[0].full_name, email: r[0].email }; } }
  if (!me) u = null;
  const out = { me, schools: [], apps: [], notes: [], log: [], stats: {} };
  if (u && u.r === "super") out.schools = await loadSchools("", [], true); else if (u && u.r === "school") out.schools = await loadSchools('WHERE s.status="approved" OR s.id=?', [u.sid]); else out.schools = await loadSchools('WHERE s.status="approved"', []);
  if (u && u.r === "super") out.apps = await loadApps('a.status<>"Draft"', []);
  if (u && u.r === "parent") out.apps = await loadApps("a.parent_user_id=?", [u.id]);
  if (u && u.r === "school") out.apps = await loadApps('a.school_id=? AND a.status<>"Draft"', [u.sid]);
  if (u && u.r !== "super") { const [n] = await pool.query("SELECT message,created_at FROM notifications WHERE recipient_type=? AND recipient_id=? ORDER BY id DESC LIMIT 20", [u.r === "school" ? "school_user" : "parent", u.id]); out.notes = n.map(x => ({ u: S(u.id), t: x.message, at: stamp(x.created_at) })); }
  const [c] = await pool.query('SELECT COUNT(*) n FROM applications WHERE status<>"Draft"'); out.stats.apps = c[0].n;
  if (u && u.r === "super") { const [x] = await pool.query("SELECT (SELECT COUNT(*) FROM platform_users)+(SELECT COUNT(*) FROM school_users) n"); out.stats.users = x[0].n; const [l] = await pool.query("SELECT action,created_at FROM activity_logs ORDER BY id DESC LIMIT 10"); out.log = l.map(x => ({ t: x.action, at: stamp(x.created_at) })); }
  s.json(out);
}));

// --- parent: applications ---
app.post("/api/applications", auth(["parent"]), wrap(async (q, s) => {
  const b = q.body, st = b.student || {}, g = b.guardian || {}, sid = parseInt(b.schoolId), grade = parseInt(b.grade), uid = q.u.id;
  const [sc] = await pool.query('SELECT applications_open o,applications_close c FROM schools WHERE id=? AND status="approved"', [sid]); if (!sc[0]) throw bad("This school is not accepting applications.");
  const today = new Date().toISOString().slice(0, 10); if (sc[0].o > today || sc[0].c < today) throw bad("Applications are closed for this school.");
  const [gr] = await pool.query("SELECT 1 FROM school_grades WHERE school_id=? AND grade_id=?", [sid, grade]); if (!gr[0]) throw bad("That grade is not offered by this school.");
  let stream = null; if (grade >= 10) { const [r] = await pool.query("SELECT id FROM streams WHERE name=?", [b.stream]); if (!r[0]) throw bad("Select an academic stream."); stream = r[0].id; }
  const name = clean(st.name, 150), dob = clean(st.dob, 10), addr = clean(st.addr, 255);
  if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(dob) || new Date(dob) > new Date() || !addr || !clean(st.prev, 200)) throw bad("Complete the student's name, date of birth, address and previous school.");
  if (!clean(g.name, 150) || !/^[0-9+ ]{9,15}$/.test(g.phone || "") || !okEmail(g.email)) throw bad("Enter the guardian's name, a valid phone number and a valid email.");
  const cur = parseInt(st.cur) || 7;
  const id = await tx(async c => {
    let studentId, appId;
    if (b.id) { const a = await parentApp(b.id, uid); if (a.status !== "Draft") throw bad("Only drafts can be edited.", 409); studentId = a.student_id; appId = a.id;
      await c.query("UPDATE students SET full_name=?,date_of_birth=?,id_number_enc=?,gender=?,address=?,previous_school=?,current_grade=? WHERE id=?", [name, dob, enc(clean(st.id, 30)), clean(st.gender, 20), addr, clean(st.prev, 200), cur, studentId]);
      await c.query("UPDATE applications SET school_id=?,grade_id=?,stream_id=? WHERE id=?", [sid, grade, stream, appId]); }
    else { const [f] = await c.query("SELECT id FROM students WHERE parent_user_id=? AND full_name=? AND date_of_birth=?", [uid, name, dob]);
      if (f[0]) { studentId = f[0].id; await c.query("UPDATE students SET address=?,previous_school=?,current_grade=? WHERE id=?", [addr, clean(st.prev, 200), cur, studentId]); }
      else { const [r] = await c.query("INSERT INTO students(parent_user_id,full_name,date_of_birth,id_number_enc,gender,address,previous_school,current_grade) VALUES (?,?,?,?,?,?,?,?)", [uid, name, dob, enc(clean(st.id, 30)), clean(st.gender, 20), addr, clean(st.prev, 200), cur]); studentId = r.insertId; }
      const ref = "SG-" + new Date().getFullYear() + "-" + crypto.randomBytes(3).toString("hex").toUpperCase().slice(0, 5);
      const [r] = await c.query("INSERT INTO applications(reference_no,school_id,student_id,parent_user_id,grade_id,stream_id,intake_year) VALUES (?,?,?,?,?,?,?)", [ref, sid, studentId, uid, grade, stream, new Date().getFullYear()]); appId = r.insertId; }
    const [ge] = await c.query("SELECT id FROM guardians WHERE student_id=? AND parent_user_id=?", [studentId, uid]);
    if (ge[0]) await c.query("UPDATE guardians SET full_name=?,phone=?,email=?,relationship=? WHERE id=?", [clean(g.name, 150), g.phone, clean(g.email, 190), clean(g.rel, 40), ge[0].id]);
    else await c.query("INSERT INTO guardians(parent_user_id,student_id,full_name,phone,email,relationship,consent_given_at) VALUES (?,?,?,?,?,?,NOW())", [uid, studentId, clean(g.name, 150), g.phone, clean(g.email, 190), clean(g.rel, 40)]);
    return appId; });
  s.json({ id });
}));
app.post("/api/applications/:id/documents", auth(["parent"]), upload.single("file"), wrap(async (q, s) => {
  const f = q.file;
  if (!f) throw bad("Upload a PDF, JPG or PNG up to 5 MB.");
  const a = await parentApp(q.params.id, q.u.id); if (["Accepted", "Rejected"].includes(a.status)) throw bad("This application is closed.", 409);
  const mime = magic(f.buffer); if (!mime) throw bad("The file content is not a valid PDF, JPG or PNG.");
  const kind = clean(q.body.kind, 60); if (!/^[A-Za-z0-9 \-]+$/.test(kind)) throw bad("Invalid document type.");
  const nm = path.basename(f.originalname).slice(0, 255), [ex] = await pool.query("SELECT id,storage_key FROM application_documents WHERE application_id=? AND kind=?", [a.id, kind]);
  const key = await documentStorage.save(f.buffer, mime);
  try {
    if (ex[0]) await pool.query('UPDATE application_documents SET original_name=?,storage_key=?,mime_type=?,size_bytes=?,status="Pending verification",uploaded_at=NOW() WHERE id=?', [nm, key, mime, f.size, ex[0].id]);
    else await pool.query("INSERT INTO application_documents(school_id,application_id,kind,original_name,storage_key,mime_type,size_bytes) VALUES (?,?,?,?,?,?,?)", [a.school_id, a.id, kind, nm, key, mime, f.size]);
  } catch (error) {
    try { await documentStorage.remove(key); } catch (cleanupError) { console.error("Could not remove an unattached uploaded document.", cleanupError); }
    throw error;
  }
  if (ex[0]) {
    try { await documentStorage.remove(ex[0].storage_key); } catch (error) { console.error("Could not remove the replaced document from storage.", error); }
  }
  if (a.status !== "Draft") await notifySchool(a.school_id, "A document was uploaded for " + a.reference_no);
  s.json({ ok: true });
}));
app.post("/api/applications/:id/submit", auth(["parent"]), wrap(async (q, s) => {
  const a = await parentApp(q.params.id, q.u.id); if (a.status !== "Draft") throw bad("Already submitted.", 409);
  const [d] = await pool.query('SELECT 1 FROM application_documents WHERE application_id=? AND kind="School report"', [a.id]); if (!d[0]) throw bad("Please upload the latest school report.");
  await tx(async c => { await c.query('UPDATE applications SET status="Submitted",submitted_at=NOW() WHERE id=?', [a.id]); await history(c, a, "Submitted", q.u.n, q.u.id, "parent"); });
  await notify("parent", q.u.id, "Application " + a.reference_no + " submitted", a.school_id); await notifySchool(a.school_id, "New application " + a.reference_no);
  await audit(q.u, "application.submit", "applications", a.id, q.ip); s.json({ ref: a.reference_no });
}));
app.post("/api/applications/:id/accept", auth(["parent"]), wrap(async (q, s) => {
  const a = await parentApp(q.params.id, q.u.id); if (a.status !== "Provisionally Accepted") throw bad("There is no offer to accept.", 409);
  await tx(async c => { await c.query('UPDATE applications SET status="Accepted" WHERE id=?', [a.id]); await c.query("UPDATE admission_offers SET accepted_at=NOW() WHERE application_id=?", [a.id]); await history(c, a, "Accepted", q.u.n, q.u.id, "parent"); });
  await notifySchool(a.school_id, "Offer accepted for " + a.reference_no); await audit(q.u, "offer.accept", "applications", a.id, q.ip); s.json({ ok: true });
}));
app.get("/api/documents/:id/download", auth(["parent", "school", "super"]), wrap(async (q, s) => {
  const [r] = await pool.query("SELECT d.*,a.parent_user_id FROM application_documents d JOIN applications a ON a.id=d.application_id WHERE d.id=?", [parseInt(q.params.id) || 0]), d = r[0];
  if (!d || (q.u.r === "parent" && d.parent_user_id !== q.u.id) || (q.u.r === "school" && (d.school_id !== q.u.sid || !(await can(q.u, ["application.view"]))))) return s.status(404).json({ error: "Document not found" });
  const file = await documentStorage.read(d.storage_key);
  if (!file) return s.status(404).json({ error: "Document not found" });
  await audit(q.u, "document.download", "application_documents", d.id, q.ip);
  s.setHeader("Content-Type", d.mime_type); s.setHeader("X-Content-Type-Options", "nosniff"); s.attachment(d.original_name); s.send(file);
}));

// --- school staff ---
app.post("/api/applications/:id/doc-status", auth(["school"]), perm("document.verify"), wrap(async (q, s) => {
  const a = await schoolApp(q), st = q.body.status; if (!["Verified", "Rejected", "Replacement required"].includes(st)) throw bad("Invalid status");
  const [d] = await pool.query("SELECT id,kind FROM application_documents WHERE id=? AND application_id=? AND school_id=?", [parseInt(q.body.docId) || 0, a.id, q.u.sid]); if (!d[0]) throw bad("Document not found", 404);
  await pool.query("UPDATE application_documents SET status=? WHERE id=?", [st, d[0].id]); await pool.query("INSERT INTO document_verifications(school_id,document_id,verified_by,result,note) VALUES (?,?,?,?,?)", [q.u.sid, d[0].id, q.u.id, st, clean(q.body.note, 500) || null]);
  await notify("parent", a.parent_user_id, d[0].kind + ": " + st + " (" + a.reference_no + ")", a.school_id); await audit(q.u, "document.verify", "application_documents", d[0].id, q.ip); s.json({ ok: true });
}));
app.put("/api/applications/:id/marks", auth(["school"]), perm("assessment.review"), wrap(async (q, s) => {
  const a = await schoolApp(q), m = Array.isArray(q.body.marks) ? q.body.marks.slice(0, 30) : []; 
  for (const x of m) if (!clean(x.s, 100) || isNaN(Number(x.m)) || x.m < 0 || x.m > 100) throw bad("Marks must have a subject and a value from 0 to 100.");
  await tx(async c => { let [r] = await c.query("SELECT id FROM academic_reports WHERE application_id=?", [a.id]); let rid = r[0] && r[0].id;
    if (!rid) { const [d] = await c.query('SELECT id FROM application_documents WHERE application_id=? AND kind="School report"', [a.id]); const [i] = await c.query('INSERT INTO academic_reports(school_id,application_id,document_id,ocr_status) VALUES (?,?,?,"manual")', [a.school_id, a.id, d[0] ? d[0].id : null]); rid = i.insertId; }
    await c.query("DELETE FROM extracted_marks WHERE report_id=?", [rid]); for (const x of m) await c.query('INSERT INTO extracted_marks(school_id,report_id,subject_name,mark,source,corrected_by) VALUES (?,?,?,?,"manual",?)', [a.school_id, rid, clean(x.s, 100), Number(x.m), q.u.id]); });
  await audit(q.u, "marks.update", "applications", a.id, q.ip); s.json({ ok: true });
}));
app.post("/api/applications/:id/comment", auth(["school"]), perm("application.view"), wrap(async (q, s) => {
  const a = await schoolApp(q), t = clean(q.body.text, 1000); if (!t) throw bad("Comment is empty.");
  await pool.query("INSERT INTO application_comments(school_id,application_id,author_id,author_name,body) VALUES (?,?,?,?,?)", [a.school_id, a.id, q.u.id, q.u.n, t]); s.json({ ok: true });
}));
const FINAL = ["Provisionally Accepted", "Waitlisted", "Rejected"], OTHER = ["Under Review", "Documents Pending", "Qualified", "Not Qualified"];
app.post("/api/applications/:id/decide", auth(["school"]), wrap(async (q, s) => {
  const st = q.body.status, reason = clean(q.body.reason, 500);
  if (!FINAL.includes(st) && !OTHER.includes(st)) throw bad("Invalid status");
  if (!(await can(q.u, FINAL.includes(st) ? ["decision.make"] : ["decision.make", "assessment.review", "document.verify"]))) throw bad("You do not have permission for this action", 403);
  if (["Rejected", "Documents Pending", "Not Qualified"].includes(st) && !reason) throw bad("A reason is required for this action.");
  const a = await schoolApp(q); if (a.status === "Accepted") throw bad("The parent has already accepted a place.", 409);
  await tx(async c => {
    await c.query("SELECT id FROM schools WHERE id=? FOR UPDATE", [a.school_id]);
    if (st === "Provisionally Accepted") { const [cp] = await c.query("SELECT capacity FROM school_capacity WHERE school_id=? AND grade_id IS NULL ORDER BY intake_year DESC LIMIT 1", [a.school_id]); const [n] = await c.query('SELECT COUNT(*) n FROM applications WHERE school_id=? AND status IN ("Provisionally Accepted","Accepted") AND id<>?', [a.school_id, a.id]);
      if (n[0].n >= (cp[0] ? cp[0].capacity : 0)) throw bad("School capacity is full. Waitlist instead.", 409); }
    const rv = await currentReq(a.school_id, c);
    if (rv) { const [mk] = await c.query("SELECT m.subject_name,m.mark FROM academic_reports r JOIN extracted_marks m ON m.report_id=r.id WHERE r.application_id=?", [a.id]); const [dc] = await c.query("SELECT kind FROM application_documents WHERE application_id=?", [a.id]); const as = assess(mk, dc, rv);
      await c.query("INSERT INTO academic_assessments(school_id,application_id,requirement_version_id,result,details_json,created_by) VALUES (?,?,?,?,?,?)", [a.school_id, a.id, rv.id, as.result, JSON.stringify({ items: as.items, version: rv.version }), q.u.id]); }
    await c.query("UPDATE applications SET status=? WHERE id=?", [st, a.id]); await history(c, a, st, q.u.n, q.u.id, "school_user", reason);
    if (FINAL.includes(st)) await c.query("INSERT INTO admission_decisions(school_id,application_id,decision,reason,decided_by) VALUES (?,?,?,?,?)", [a.school_id, a.id, st, reason || null, q.u.id]);
    if (st === "Provisionally Accepted") await c.query("INSERT INTO admission_offers(school_id,application_id,issued_at) VALUES (?,?,NOW()) ON DUPLICATE KEY UPDATE issued_at=NOW(),accepted_at=NULL", [a.school_id, a.id]); });
  await notify("parent", a.parent_user_id, "Application " + a.reference_no + " is now: " + st, a.school_id); await audit(q.u, "decision." + st, "applications", a.id, q.ip); s.json({ ok: true });
}));
app.put("/api/school/settings", auth(["school"]), perm("settings.manage"), wrap(async (q, s) => {
  const b = q.body, min = Number(b.minAvg), cap = parseInt(b.cap), subs = {}, gr = Array.isArray(b.grades) ? b.grades.map(Number).filter(g => g >= 8 && g <= 12) : [];
  if (!(min >= 0 && min <= 100) || !(cap >= 0 && cap <= 100000) || !gr.length || !/^\d{4}-\d{2}-\d{2}$/.test(b.open || "") || !/^\d{4}-\d{2}-\d{2}$/.test(b.close || "") || b.open > b.close) throw bad("Check the average, capacity, grades and dates.");
  for (const k of Object.keys(b.subs || {})) { const v = Number(b.subs[k]); if (!k.trim() || k.length > 100 || !(v >= 0 && v <= 100)) throw bad("Invalid subject minimum."); subs[k.trim()] = v; }
  await tx(async c => { const sid = q.u.sid; await c.query("UPDATE schools SET applications_open=?,applications_close=?,announcement=? WHERE id=?", [b.open, b.close, clean(b.ann, 500), sid]);
    const [r] = await c.query("SELECT id,current_version FROM admission_requirements WHERE school_id=? AND grade_id IS NULL FOR UPDATE", [sid]); const v = r[0].current_version + 1;
    await c.query("INSERT INTO requirement_versions(requirement_id,school_id,version,min_average,rules_json,created_by) VALUES (?,?,?,?,?,?)", [r[0].id, sid, v, min, JSON.stringify({ subs }), q.u.id]); await c.query("UPDATE admission_requirements SET current_version=? WHERE id=?", [v, r[0].id]);
    const yr = new Date().getFullYear(), [cp] = await c.query("SELECT id FROM school_capacity WHERE school_id=? AND grade_id IS NULL AND intake_year=?", [sid, yr]);
    if (cp[0]) await c.query("UPDATE school_capacity SET capacity=? WHERE id=?", [cap, cp[0].id]); else await c.query("INSERT INTO school_capacity(school_id,grade_id,intake_year,capacity) VALUES (?,NULL,?,?)", [sid, yr, cap]);
    await c.query("DELETE FROM school_grades WHERE school_id=?", [sid]); for (const g of gr) await c.query("INSERT INTO school_grades(school_id,grade_id) VALUES (?,?)", [sid, g]); });
  await audit(q.u, "settings.update", "schools", q.u.sid, q.ip); s.json({ ok: true });
}));

// --- super admin ---
app.post("/api/admin/schools/:id/status", auth(["super"]), wrap(async (q, s) => {
  const st = q.body.status, id = parseInt(q.params.id); if (!["approved", "suspended"].includes(st)) throw bad("Invalid status");
  const [r] = await pool.query("UPDATE schools SET status=?,approved_by=?,approved_at=NOW() WHERE id=?", [st, q.u.id, id]); if (!r.affectedRows) throw bad("School not found", 404);
  await notifySchool(id, "Your school is now " + st); await audit(q.u, "school." + st, "schools", id, q.ip); s.json({ ok: true });
}));

app.use("/api", (q, s) => s.status(404).json({ error: "Not found" }));
app.use((e, q, s, n) => { if (e.code === "ER_DUP_ENTRY") return s.status(409).json({ error: "You have already applied to this school for that grade." }); if (e.code === "LIMIT_FILE_SIZE") return s.status(413).json({ error: "File is larger than 5 MB." }); if (e.status) return s.status(e.status).json({ error: e.message }); console.error(e); s.status(500).json({ error: "Something went wrong. Please try again." }); });
const port = process.env.PORT || 3000; app.listen(port, () => console.log("SchoolGate SA running on http://localhost:" + port));
