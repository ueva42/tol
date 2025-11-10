# Temple of Logic – XP Webapp

**Stack**: Node.js (Express), EJS, PostgreSQL, `bcryptjs`, `multer`.

## Env
Create `.env` with:
```
DATABASE_URL=postgres://user:pass@host:port/db
SESSION_SECRET=change_me
ADMIN_USER=admin
ADMIN_PASS=please_change
NODE_ENV=production
PORT=3000
```
On Railway: set `DATABASE_URL` via ⚡ to Postgres; set `SESSION_SECRET`, `ADMIN_USER`, `ADMIN_PASS` manually.

## First run
```
npm install
npm run init   # creates tables and default admin
npm start
```
Login at `/login` (admin). Students can login once created by admin (username generated under "Schüler:innen").
