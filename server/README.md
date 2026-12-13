# SciencePrep backend

Zero-dependency Node.js server (built-ins only): auth (scrypt passwords + JWT),
profiles/onboarding, progress sync, catalog, and an admin question API.
It also serves the frontend statically, so one process = one public URL.

## Run locally

```bash
cd server
node server.js            # http://127.0.0.1:4180
```

## Configuration (env vars or `server/.env.local`)

| Variable | Purpose |
|---|---|
| `PORT` | Port to listen on (default 4180) |
| `HOST` | Bind address (default 127.0.0.1) |
| `AUTH_SECRET` | JWT signing secret. **Set a long random value in production.** A dev default is used with a warning if unset. |
| `DATA_FILE` | JSON store path (default `server/data/store.json`) |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | If both set and the user does not exist, an admin account is seeded on boot |

## API

- `GET  /api/health`
- `POST /api/auth/signup` `{name,email,password}` → `{token,user}` (409 if email taken)
- `POST /api/auth/login` `{email,password}` → `{token,user}` (401 generic)
- `GET  /api/me` (Bearer) → profile incl. course/onboarding fields
- `PUT  /api/me/profile` (Bearer) `{courseId,extraSubjects,examYear,goal,dailyTarget}`
- `GET  /api/me/progress` (Bearer) → `{progress,updatedAt}`
- `PUT  /api/me/progress` (Bearer) `{progress}` (same shape as the frontend localStorage object)
- `GET  /api/catalog` → faculties/courses/subjects/topics/questions (published only; same shape as `js/data.js`)
- Admin (role `admin` required):
  - `GET   /api/admin/questions` — flat list incl. drafts
  - `POST  /api/admin/questions` — create (defaults to draft)
  - `PATCH /api/admin/questions/:id` — `{status: draft|published|flagged}`

The catalog is seeded from `catalog.seed.json` on first run and then persisted
in the data file (admin edits survive restarts).

## Deploy

Any Node ≥18 host works: set `PORT` and `AUTH_SECRET`, give the process a
persistent disk (or `DATA_FILE` path) for `store.json`, and run
`node server/server.js` from the repo root of this folder. The frontend is
served from the same process, so no CORS or separate static hosting is needed.
