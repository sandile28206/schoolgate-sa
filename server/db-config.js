function getDbConfig(options) {
  const config = {
    host: process.env.DB_HOST || "localhost",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
    database: process.env.DB_NAME || "schoolgate",
    ...(process.env.DB_SSL === "true" ? { ssl: { rejectUnauthorized: true } } : {})
  };
  return { ...config, ...options };
}

module.exports = getDbConfig;
