# The Loop

Civic grievance prototype for Team Paradox, Incursion 2027.

- Frontend: React 18, Vite 6, Tailwind 3.4, in the repository root.
- Backend: Node.js, Express 4, PostgreSQL (`pg`), in `server/`.

## Run locally

1. Install dependencies:

   ```bash
   npm install
   npm --prefix server install
   ```

2. Set the backend environment:

   ```bash
   cp server/.env.example server/.env
   ```

   Fill in either `DATABASE_URL` (hosted PostgreSQL, for example Supabase) or the `PG*` values (local PostgreSQL). Set random values for `JWT_SECRET` and `REFRESH_TOKEN_PEPPER`. See `server/README.md` for details.

3. Prepare the database:

   ```bash
   npm --prefix server run db:migrate
   npm --prefix server run db:seed
   npm --prefix server run auth:provision-demos
   ```

   For demo accounts, set the `DEMO_*_PASSWORD` values in `server/.env` before the last command. Do not commit `server/.env`.

4. Start both servers in two terminals:

   ```bash
   npm run server:dev
   npm run dev
   ```

   Frontend: `http://127.0.0.1:5173`. Backend: `http://127.0.0.1:3001`.

The frontend API address is set with `VITE_API_BASE_URL` in a root `.env` file. The default is `http://127.0.0.1:3001`; copy `.env.example` if you need to change it.

## Checks

```bash
npm run build
npm --prefix server run db:test
npm --prefix server run auth:test
npm --prefix server run api:test
```

The backend tests create and drop temporary schemas in the configured database. They do not change the main schema.

## Notes

- The frontend keeps the preview-site UI and uses the live API. Sign-in uses a one-click demo account picker (two citizens, officers for each of the six departments, assigner and oversight). Public tracking, live grievance filing, live Officer workspace with evidence upload, live Profile, live Complaint Details with citizen verify/dispute, live Assigner workspace with escalations, and live Transparency are connected. New complaints filed from the UI go straight to the officer of the matching department. Citizen pages (Home, Track, Complaint Details, Profile) no longer use local demo data or simulation buttons: guests see sign-in prompts, and signed-in citizens see their live complaints.
- Demo sign-in routes are available only when `NODE_ENV` is not `production`. Passwords stay in `server/.env`.
- Backend state and remaining work are in `server/STATUS.md`.
- Never commit `server/.env` or any database password.
