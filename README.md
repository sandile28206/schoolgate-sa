# SchoolGate SA – multi-school admissions (Node.js + Express + MySQL)

## Structure
- public/        index.html, css/style.css, js/app.js – the website (calls the API; stores nothing itself)
- server/        index.js (REST API), seed.js (demo data), test-isolation.js (cross-school security tests)
- database/      schema.sql (MySQL 8, 27 tables), seed.sql (roles, permissions, grades, streams, subjects)
- server/uploads created at runtime: private document storage (never served statically)

## Setup (Node 20+ and MySQL 8 / MariaDB)

phpMyAdmin is a browser-based manager for MySQL; the Node backend connects directly to the MySQL server.

### Using phpMyAdmin
1. Start MySQL/MariaDB and open phpMyAdmin.
2. Create a database (for example `schoolgate`) using `utf8mb4_unicode_ci`.
3. Select that database, choose **Import**, and import `database/schema.sql`. Import `database/seed.sql` into the same database.
4. Copy `.env.example` to `.env`. Set `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, and `DB_NAME` to the connection values provided by your MySQL host. `DB_NAME` must match the database you created.
5. Set `JWT_SECRET` and `ENCRYPTION_KEY` to separate random secrets. Generate each with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
6. Run `npm install`, then `npm run seed` to create demo schools and hashed demo logins.
7. Run `npm start` and open `http://localhost:3000`.

Alternatively, with a MySQL account that has permission to create databases, run `npm run setup-db`; it creates the configured `DB_NAME` and imports the schema and reference data. Then run `npm run seed`.

Run `npm test` while the server is running to check that one school cannot reach another school's data.

## Public frontend and hosted API
GitHub Pages serves only the static frontend. Deploy the Node server and database separately. Set `window.SG_API_BASE` in `public/js/config.js` to the backend origin (without `/api`); configure `CORS_ORIGIN` on the backend to `https://sandile28206.github.io`. Never put database credentials or private documents in the frontend or GitHub.

### Free demo stack (testing only)
Free plans have sleep, quota, and storage limits; do not use this setup for real student applications or documents.

1. Create a TiDB Cloud Starter database and a private Cloudflare R2 bucket. Create an R2 access key limited to that bucket with object read/write access.
2. Deploy the repository root as a Render **Free Web Service**, with build command `npm ci` and start command `npm start`.
3. Configure the Render service variables: `NODE_ENV=production`, `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME=schoolgate`, `DB_SSL=true`, `CORS_ORIGIN=https://sandile28206.github.io`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, and `R2_BUCKET`. Add separate strong random values for `JWT_SECRET` and `ENCRYPTION_KEY`.
4. Run `npm run setup-db` once against TiDB, then create a unique administrator with `ADMIN_NAME`, `ADMIN_EMAIL`, and a 14+ character `ADMIN_PASSWORD` using `npm run create-admin`. Remove `ADMIN_PASSWORD` from the environment after creation. Do not run demo seeding in production.
5. After checking `https://<render-domain>/api/health`, set `window.SG_API_BASE` in `public/js/config.js` to the Render domain (without `/api`) and push the frontend change.

Render's free service sleeps after inactivity and has ephemeral local files, so use private R2 there. Other production hosts may use R2 or an explicitly configured persistent `UPLOAD_DIR`. Keep the R2 bucket private: document access is proxied through the authenticated API.

For production use with real student data, choose a hosting plan with persistent services, backups, access controls, and an appropriate privacy/compliance posture. Do not store real student records in the free demo stack.

## Demo data
`npm run seed` is for local development only and creates known demo accounts. It is blocked when `NODE_ENV=production`; never seed demo accounts into a public database. Parents can register through the application.

## Security built in
bcrypt (12 rounds) passwords, signed JWTs, role + permission checks from MySQL, school id always taken
from the signed token, parameterised SQL, helmet + CSP, rate limiting, upload type/size/magic-byte checks,
AES-256-GCM encrypted ID numbers, audit log, transactional capacity checks.

## Not done yet
OCR (marks are entered by staff), email sending (notifications are in-platform; email_sent stays false),
PDF/CSV exports, staff management screens, password reset, data retention jobs, backups, HTTPS (use a reverse proxy).
