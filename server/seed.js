// Creates demo schools and logins with properly hashed passwords. Run after schema.sql + seed.sql.
require("dotenv").config();
const mysql = require("mysql2/promise"), bcrypt = require("bcryptjs");
if (process.env.NODE_ENV === "production") {
  console.error("Demo seeding is disabled in production. Use npm run create-admin for the initial administrator.");
  process.exit(1);
}
(async () => {
  const db = await mysql.createConnection({ host: process.env.DB_HOST || "localhost", port: Number(process.env.DB_PORT || 3306), user: process.env.DB_USER || "root", password: process.env.DB_PASSWORD || "", database: process.env.DB_NAME || "schoolgate" });
  const [ro] = await db.query("SELECT id,code FROM roles"); if (!ro.length) { console.error("Run database/seed.sql first."); process.exit(1); }
  const [ex] = await db.query('SELECT 1 FROM platform_users WHERE type="super_admin"'); if (ex.length) { console.log("Already seeded."); process.exit(0); }
  const role = c => ro.find(r => r.code === c).id, yr = new Date().getFullYear();
  await db.query('INSERT INTO platform_users(type,full_name,email,password_hash) VALUES ("super_admin","Platform Admin","admin@schoolgate.za",?)', [await bcrypt.hash("admin123", 12)]);
  const hash = await bcrypt.hash("school123", 12);
  const S = [
    ["Jozi Heights High School", "700100123", "Gauteng", "Johannesburg Central", [8, 9, 10, 11, 12], 3, "approved", 60, { Mathematics: 50, English: 50 }, "Open day on 14 Feb."],
    ["Table Bay Academy", "500200456", "Western Cape", "Metro South", [8, 9, 10], 40, "approved", 65, { English: 55 }, ""],
    ["Drakensberg Secondary", "600300789", "KwaZulu-Natal", "Uthukela", [10, 11, 12], 25, "approved", 55, { Mathematics: 40 }, ""],
    ["Limpopo Valley College", "800400111", "Limpopo", "Vhembe", [8, 9], 60, "pending", 50, {}, ""]];
  let i = 0;
  for (const s of S) { i++;
    const [r] = await db.query("INSERT INTO schools(name,emis_number,province,district,email,status,announcement,applications_open,applications_close) VALUES (?,?,?,?,?,?,?,?,?)", [s[0], s[1], s[2], s[3], "info" + i + "@school.za", s[6], s[9], yr + "-01-01", yr + 1 + "-12-31"]); const id = r.insertId;
    for (const g of s[4]) await db.query("INSERT INTO school_grades VALUES (?,?)", [id, g]);
    await db.query("INSERT INTO school_capacity(school_id,grade_id,intake_year,capacity) VALUES (?,NULL,?,?)", [id, yr, s[5]]);
    const [rq] = await db.query("INSERT INTO admission_requirements(school_id,grade_id,current_version) VALUES (?,NULL,1)", [id]);
    await db.query("INSERT INTO requirement_versions(requirement_id,school_id,version,min_average,rules_json) VALUES (?,?,1,?,?)", [rq.insertId, id, s[7], JSON.stringify({ subs: s[8] })]);
    await db.query("INSERT INTO school_users(school_id,role_id,full_name,email,password_hash) VALUES (?,?,?,?,?)", [id, role("SCHOOL_OWNER"), s[0] + " Owner", "owner" + i + "@school.za", hash]);
    if (i === 1) await db.query("INSERT INTO school_users(school_id,role_id,full_name,email,password_hash) VALUES (?,?,?,?,?)", [id, role("DOCUMENT_OFFICER"), "Doc Officer", "docs1@school.za", hash]); }
  console.log("Seeded. Logins: admin@schoolgate.za / admin123 ; owner1..owner4@school.za / school123 ; docs1@school.za / school123 (can only verify documents)");
  process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
