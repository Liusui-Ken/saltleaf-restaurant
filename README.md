# Saltleaf · Restaurant website with online booking and a staff dashboard

**A complete reservation system for a restaurant: a website guests book from in under a minute, and a back office where staff run the night.** Guests pick party size, time and even the exact table on a floor plan. Staff see every table on a timeline, seat walk-ins, move bookings and change opening hours, and the booking page follows instantly.

**[▶ Live demo](https://liusui-ken.github.io/saltleaf-restaurant/)** · [staff screen](https://liusui-ken.github.io/saltleaf-restaurant/#/admin) (password `demo`)

![Home page](docs/screenshot-home.png)

> Saltleaf is a fictional restaurant. The live demo runs entirely in your browser (no server, nothing is sent anywhere), and each visitor gets their own copy with a month of sample bookings. The same app also runs against a real Node.js + SQLite server.

## For guests

- **Book in three steps:** party size, date and time → optionally choose a table → name, phone, email. Instant confirmation with a booking code.
- **Only real availability.** Times are worked out from opening hours, how long each party size keeps a table, a cleaning buffer between parties and every existing booking. Full times are greyed out, and a fully booked day suggests the next days that still have room.
- **Pick your table.** A to-scale floor plan highlights the tables that fit your party at that time. Larger groups get two tables pushed together automatically.
- **Seating preference:** dining room, window, patio or chef's counter.
- **Change or cancel online** with the booking code and email, up to the table time. Moving a booking keeps the same table when it is still free.
- **Add to calendar** (.ics), a date strip showing how busy each day is, a closed-day notice, and a "call us" path for groups above the online limit.
- Restaurant website around it: menu with dietary tags, story, opening hours that come from the same settings the booking engine uses, contact details.

## For staff

![Staff timeline](docs/screenshot-admin.png)

- **Timeline:** every table down the side, the evening across, each booking as a bar. Click a bar to open it, click an empty spot to book that table at that time. A red line marks "now".
- **Floor plan at any time:** who is sitting where, who is due next, which tables are free. Click a free table to book it.
- **One-click service flow:** Seat → Mark left (the table is handed back early if the party leaves before its time) · No-show · Cancel, each with Undo.
- **Phone bookings and walk-ins**, with automatic table choice or manual tables (staff may seat a couple at a four-top on a quiet night, which online guests can't).
- **Move a booking** to another time, date, party size or table. Conflicts are refused with a clear reason.
- **Today at a glance:** bookings, guests per service, seated now, next arrival, no-shows, how much of the room is booked.
- **List view** with search and filters, exportable to CSV (safe to open in Excel).
- **Settings:** opening hours per day with several services (lunch, dinner), closed dates, closing an area such as the patio, largest online party, booking cut-off, how far ahead guests can book, turn times per party size, cleaning buffer.

## Screens

| Choosing a table | Staff floor plan, dark mode | Phone |
|---|---|---|
| ![Booking](docs/screenshot-booking.png) | ![Dark mode](docs/screenshot-dark.png) | ![Phone](docs/screenshot-mobile.png) |

## The rules that matter

All booking rules live in one place (`src/lib/engine.ts` and `src/lib/ops.ts`) and are shared by the browser and the server, so the screen and the database can never disagree.

- A table is never given to two parties at once, including the cleaning buffer and dinners that run past midnight.
- The smallest table that fits is used first, so couples don't take the six-top a family needs.
- The server re-checks every booking inside a database transaction, so two people clicking the last table at the same moment can't both get it.
- Guests only ever see *which* tables are taken, never names, phones or emails. Looking up a booking needs both the code and the email it was made with.
- Bookings can't be made for times that have passed or start within the online cut-off.

31 automated tests cover these rules (each states *why* the rule matters), plus the HTTP server: double-booking under concurrent requests, privacy of the public endpoints, unpredictable booking codes, the staff password and its rate limit (also behind a hosting proxy).

## Run it

Requires Node.js 22.5 or newer.

```bash
npm install
npm run dev        # browser-only demo at http://localhost:5173
npm test           # run the test suite
npm run build      # static build in dist/, ready for any static host (GitHub Pages, Netlify…)
```

Staff screen: open `#/admin`. Demo password: `demo`.

### With the real server (Node.js + SQLite)

The server uses only Node's built-in modules: no database to install, the data is one SQLite file.

```bash
npm run build:server                     # builds the site to talk to the server
ADMIN_PASSWORD='choose-a-long-one' RESTAURANT_TZ=America/New_York npm run server
# → http://localhost:8787  (site + API in one process, data in saltleaf.db)
```

| Variable | Meaning |
|---|---|
| `ADMIN_PASSWORD` | Staff password (required, 8+ characters). |
| `RESTAURANT_TZ` | The restaurant's time zone, e.g. `America/New_York` or `Asia/Taipei` (required). Hosting servers usually run on UTC; this is what decides "today" and when online booking closes for tonight. |
| `PORT` | Default `8787`. |
| `DB_PATH` | SQLite file, default `saltleaf.db`. |
| `TOKEN_SECRET` | Keeps staff signed in across restarts. |
| `CORS_ORIGIN` | Only if the site is hosted on a different domain from the API. |
| `TRUST_PROXY` | Set to `1` when the host puts a proxy or load balancer in front (most do), so rate limits apply per guest. |

**Backups.** `npm run backup` saves a snapshot to `backups/` (safe while the server is running; keeps the newest 30). Run it daily from the host's scheduler, and copy `backups/` somewhere else now and then. Don't copy `saltleaf.db` by hand while the server runs: the latest bookings may not be in that file yet. To restore, stop the server and put a backup in place of `saltleaf.db`.

### Deploy on Railway

Any host that runs Node.js and keeps a file between restarts works. On [Railway](https://railway.com):

1. **New Project → Deploy from GitHub repo** → pick this repository.
2. On the service, **Variables → Raw Editor**, paste and fill in:
   ```
   ADMIN_PASSWORD=choose-a-long-one
   RESTAURANT_TZ=America/New_York
   DB_PATH=/data/saltleaf.db
   TOKEN_SECRET=any-long-random-string
   TRUST_PROXY=1
   RAILPACK_NODE_VERSION=24
   RAILPACK_BUILD_CMD=npm run build:server
   RAILPACK_START_CMD=npm run server
   ```
3. **Add a volume** to the service, mounted at `/data` (this is where bookings live; without it they are lost on every deploy).
4. **Settings → Networking → Generate Domain**, then open it. Staff screen: `/#/admin`.

The Hobby plan (about $5/month) keeps the site awake; on the free plan it sleeps when idle and takes a few seconds to wake.

API: `GET /api/info`, `GET /api/holds`, `POST /api/bookings`, `POST /api/bookings/find|cancel|change`, `POST /api/admin/login`, `GET|POST /api/admin/bookings`, `PATCH /api/admin/bookings/:id`, `PUT /api/admin/settings`.

## Making it yours

- Restaurant name, address and phone: `src/lib/config.ts` (`RESTAURANT`).
- Tables, areas and which tables push together: `FLOOR` in the same file. The floor plan draws itself from it.
- Default opening hours and rules: `DEFAULT_SETTINGS` (staff can change them later in Settings).
- Colours: CSS variables at the top of `src/styles.css`, with a matching dark theme.

Natural next steps for a production install: confirmation emails or SMS (the booking code and .ics are already generated), deposits for large groups, and a waitlist.

## Tech

React 19 + TypeScript + Vite, no UI framework and no runtime dependencies beyond React. Node.js `node:http` + `node:sqlite` on the server. Vitest for tests. Light and dark themes, works down to phone width, keyboard accessible.
