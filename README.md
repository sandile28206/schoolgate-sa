# SchoolGate SA – multi-school admissions (Node.js + Express + MySQL)

## Structure
- public/        index.html, css/style.css, js/app.js – the website (calls the API; stores nothing itself)
- server/        index.js (REST API), seed.js (demo data), test-isolation.js (cross-school security tests)
- database/      schema.sql (MySQL 8, 27 tables), seed.sql (roles, permissions, grades, streams, subjects)
- server/uploads created at runtime: private document storage (never served statically)

## Setup (Node 18+ and MySQL 8 / MariaDB)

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
GitHub Pages serves only the static frontend. Deploy the Node server and MySQL database separately. Set `window.SG_API_BASE` in `public/js/config.js` to the backend origin (for example, `https://api.example.com`, without `/api`); configure `CORS_ORIGIN` on the backend to the frontend origin `https://sandile28206.github.io`. Configure `UPLOAD_DIR` to a persistent private storage mount on the backend host so uploaded documents survive restarts. Never put database credentials or private documents in the frontend or GitHub.

### Railway
1. Publish a clean project repository without `.env`, `node_modules`, or any `uploads/` files. Railway charges may apply; check its current pricing before deploying.
2. In Railway, create a project, add a MySQL service, and deploy the project root as a Node service. Railway detects `package.json` and runs `npm start`.
3. In the Node service variables, map `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, and `DB_NAME` to the MySQL service's `MYSQLHOST`, `MYSQLPORT`, `MYSQLUSER`, `MYSQLPASSWORD`, and `MYSQLDATABASE` reference variables. Set `NODE_ENV=production`, `CORS_ORIGIN=https://sandile28206.github.io`, and strong unique `JWT_SECRET` and `ENCRYPTION_KEY` values.
4. Attach a persistent volume to the Node service at `/app/uploads` and set `UPLOAD_DIR=/app/uploads`.
5. Run `npm run setup-db` once, then create the administrator with `ADMIN_NAME`, `ADMIN_EMAIL`, and a unique `ADMIN_PASSWORD` (14+ characters) using `npm run create-admin`. Remove `ADMIN_PASSWORD` from the service variables after creation. Do not run `npm run seed` in production.
6. In GitHub **Settings → Pages**, set the source to **GitHub Actions**. The included workflow publishes only the `public/` frontend folder.
7. Generate the Node service's public domain. Set `window.SG_API_BASE` in `public/js/config.js` to that domain (without `/api`) and publish the frontend update. Check `https://<your-domain>/api/health` before using the public site.

## Demo data
`npm run seed` is for local development only and creates known demo accounts. It is blocked when `NODE_ENV=production`; never seed demo accounts into a public database. Parents can register through the application.

## Security built in
bcrypt (12 rounds) passwords, signed JWTs, role + permission checks from MySQL, school id always taken
from the signed token, parameterised SQL, helmet + CSP, rate limiting, upload type/size/magic-byte checks,
AES-256-GCM encrypted ID numbers, audit log, transactional capacity checks.

## Not done yet
OCR (marks are entered by staff), email sending (notifications are in-platform; email_sent stays false),
PDF/CSV exports, staff management screens, password reset, data retention jobs, backups, HTTPS (use a reverse proxy).
