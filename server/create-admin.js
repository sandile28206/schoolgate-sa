require("dotenv").config();
const mysql = require("mysql2/promise"), bcrypt = require("bcryptjs");

async function run() {
  const name = String(process.env.ADMIN_NAME || "").trim();
  const email = String(process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const password = String(process.env.ADMIN_PASSWORD || "");
  if (!name || name.length > 150 || !/^\S+@\S+\.\S+$/.test(email) || email.length > 190 || password.length < 14 || password.length > 100) {
    throw new Error("Set ADMIN_NAME, a valid ADMIN_EMAIL, and an ADMIN_PASSWORD of 14 to 100 characters.");
  }

  const db = await mysql.createConnection({
    host: process.env.DB_HOST || "localhost",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
    database: process.env.DB_NAME || "schoolgate"
  });
  try {
    const [[account]] = await db.query("SELECT id FROM platform_users WHERE email=? OR type='super_admin' LIMIT 1", [email]);
    const [[schoolUser]] = await db.query("SELECT id FROM school_users WHERE email=? LIMIT 1", [email]);
    if (account || schoolUser) throw new Error("The email is already in use or a super admin already exists.");
    await db.query('INSERT INTO platform_users(type,full_name,email,password_hash) VALUES ("super_admin",?,?,?)', [name, email, await bcrypt.hash(password, 12)]);
    console.log("Super admin created. Remove ADMIN_PASSWORD from the environment now.");
  } finally {
    await db.end();
  }
}

run().catch(error => {
  console.error("Admin setup failed:", error.message);
  process.exit(1);
});
