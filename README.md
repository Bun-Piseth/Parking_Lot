# Campus Park — University Parking Lot Management System

A full-stack parking lot management system for a university campus: students
and staff register vehicles, view live slot availability on a visual map,
park or reserve a spot, and check out; admins create lots and monitor usage.

- **Frontend:** plain HTML, CSS, and JavaScript (no build step, no framework)
- **Backend:** Node.js core `http` module (no Express)
- **Database:** SQLite, via Node's built-in `node:sqlite` module

No `npm install` is required — everything runs on Node's standard library.
Requires **Node.js 22.5+** (for built-in SQLite support).

## Project structure

```
university-parking-system/
├── backend/
│   ├── server.js              # HTTP server + router, serves the API and the frontend
│   ├── db.js                  # SQLite schema, seed data, password hashing
│   ├── routes/
│   │   ├── auth.js            # register / login / logout / me
│   │   ├── lots.js            # parking lots + slots (list, create, delete, update)
│   │   ├── vehicles.js        # vehicle registration
│   │   ├── sessions.js        # park, reserve, check-in, checkout, cancel, history
│   │   └── dashboard.js       # aggregate stats
│   ├── utils/
│   │   ├── http.js            # sendJSON / readJSONBody helpers
│   │   └── auth-middleware.js # bearer-token session lookup
│   └── data/parking.db        # SQLite file (created automatically on first run)
└── frontend/
    ├── index.html              # sign in / register
    ├── dashboard.html           # app shell: overview, map, vehicles, history, admin
    ├── css/style.css
    └── js/
        ├── api.js               # fetch wrapper + toast helper
        ├── login.js
        └── dashboard.js
```

## Running it

```bash
cd backend
node server.js
```

Then open **http://localhost:3000** — the backend also serves the frontend
static files, so there's nothing else to start.

The database is created and seeded automatically the first time you run the
server (`backend/data/parking.db`). Delete that file to reset all data.

### Demo accounts

| Role    | Email                       | Password    |
|---------|------------------------------|-------------|
| Admin   | admin@university.edu         | admin123    |
| Student | jordan.lee@university.edu    | student123  |

Two lots are seeded to start: **Lot A – Engineering** (3×8 grid) and
**Lot B – Library** (2×10 grid), each with a mix of standard, accessible,
EV, and motorcycle slots.

## How it works

- **Auth:** passwords are hashed with `scrypt` (salted, per-user). Login
  issues a random bearer token stored in a `sessions` table with a 7‑day
  expiry; the frontend keeps it in `localStorage` and sends it as
  `Authorization: Bearer <token>`.
- **Parking map:** each lot renders as a grid of slot tiles colored by
  status (available / occupied / reserved), matching the lot's real
  row/column layout. Selecting an available tile plus a vehicle enables
  **Park now** (immediate check-in) or **Reserve** (hold the slot for later).
- **Fees:** on checkout, the backend computes elapsed time from `entry_time`
  to now, rounds up to the nearest 15 minutes, and multiplies by the lot's
  hourly rate.
- **Roles:** `student`/`staff` manage their own vehicles and sessions;
  `admin` additionally sees every user's sessions/vehicles, can create or
  delete lots, and can mark individual slots out of service via
  `PATCH /api/slots/:id`.

## API reference

All endpoints are under `/api` and return JSON. Authenticated routes expect
`Authorization: Bearer <token>`.

| Method | Path                        | Auth   | Description |
|--------|-----------------------------|--------|-------------|
| POST   | /api/auth/register          | —      | Create a student/staff account |
| POST   | /api/auth/login             | —      | Get a bearer token |
| POST   | /api/auth/logout            | token  | Invalidate the current token |
| GET    | /api/auth/me                | token  | Current user |
| GET    | /api/lots                   | —      | All lots with capacity summary |
| GET    | /api/lots/:id                | —      | One lot + its full slot grid |
| POST   | /api/lots                   | admin  | Create a lot (auto-generates its slot grid) |
| DELETE | /api/lots/:id                | admin  | Delete a lot and its slots |
| PATCH  | /api/slots/:id               | admin  | Change a slot's type/status |
| GET    | /api/vehicles                | token  | Your vehicles (all, for admin) |
| POST   | /api/vehicles                | token  | Register a vehicle |
| DELETE | /api/vehicles/:id             | token  | Remove a vehicle (must be unparked) |
| POST   | /api/sessions/park            | token  | Immediately occupy a slot |
| POST   | /api/sessions/reserve         | token  | Reserve a slot ahead of time |
| POST   | /api/sessions/:id/checkin      | token  | Convert a reservation into an active session |
| POST   | /api/sessions/:id/checkout     | token  | End an active session, compute the fee |
| POST   | /api/sessions/:id/cancel       | token  | Cancel a pending reservation |
| GET    | /api/sessions                 | token  | Your session history (all, for admin) |
| GET    | /api/dashboard                | token  | Aggregate stats + your active sessions |

## Notes / possible extensions

- Swap `backend/data/parking.db` for a networked database by replacing
  `db.js` — the rest of the app only talks to the `db` object it exports.
- Add email notifications, license-plate camera integration, or payment
  processing at the checkout step in `routes/sessions.js`.
- The slot grid layout (`rows`/`cols`) is stored per lot, so the map
  reflects each lot's real physical shape.
