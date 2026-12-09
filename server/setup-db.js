require("dotenv").config();
const fs = require("fs");
const path = require("path");
const mysql = require("mysql2/promise");

const config = {
  host: process.env.DB_HOST || "localhost",
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  multipleStatements: true
};
const database = process.env.DB_NAME || "schoolgate";

async function run() {
  if (!/^[A-Za-z0-9_]+$/.test(database)) throw new Error("DB_NAME may contain only letters, numbers, and underscores.");
  const connection = await mysql.createConnection(config);
  try {
    await connection.query(`CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await connection.query(`USE \`${database}\``);
    const schema = fs.readFileSync(path.join(__dirname, "..", "database", "schema.sql"), "utf8")
      .replace(/^CREATE DATABASE IF NOT EXISTS schoolgate CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;\s*USE schoolgate;\s*/im, "");
    const seed = fs.readFileSync(path.join(__dirname, "..", "database", "seed.sql"), "utf8")
      .replace(/^\s*USE schoolgate;\s*/im, "");
    await connection.query(schema);
    await connection.query(seed);
    console.log(`Database schema and reference data installed in "${database}".`);
  } finally {
    await connection.end();
  }
}

run().catch(error => {
  console.error("Database setup failed:", error.message);
  process.exit(1);
});
