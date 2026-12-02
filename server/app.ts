// Booking API over SQLite. Uses only Node built-ins (node:http, node:sqlite, node:crypto) and the
// same rule code as the browser demo, so the server re-checks every booking before it is saved.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { DEFAULT_SETTINGS, FLOOR } from '../src/lib/config.ts';
import type { Ctx } from '../src/lib/engine.ts';
import { forGuest, holdsOf, makeCode, matchesGuest, planAdminCreate, planAdminUpdate, planGuestBooking, planGuestCancel, planGuestChange, validateSettings } from '../src/lib/ops.ts';
import { addDays, daysBetween, isDateKey } from '../src/lib/time.ts';
import { BookingError, type Booking, type Settings } from '../src/lib/types.ts';

export interface AppOptions {
  dbPath: string;
  adminPassword: string;
  /** Signs admin tokens. Random per start if not given, which logs staff out on restart. */
  secret?: string;
  now?: () => Date;
  /** Allowed browser origin for the API (the site's address), or '*' while developing. */
  corsOrigin?: string;
  /** Running behind a hosting proxy or load balancer: read the guest's address from X-Forwarded-For. */
  trustProxy?: boolean;
  /** The restaurant's time zone, e.g. "America/New_York". The server's own clock zone is usually UTC. */
  timeZone?: string;
}

const COLS = ['id', 'code', 'date', 'start', 'duration', 'party', 'table_ids', 'name', 'phone', 'email', 'occasion', 'notes', 'staff_notes', 'source', 'status', 'created_at', 'updated_at'];

type Row = Record<string, string | number>;
const toRow = (b: Booking): Row => ({
  id: b.id,
  code: b.code,
  date: b.date,
  start: b.start,
  duration: b.duration,
  party: b.party,
  table_ids: JSON.stringify(b.tableIds),
  name: b.name,
  phone: b.phone,
  email: b.email,
  occasion: b.occasion,
  notes: b.notes,
  staff_notes: b.staffNotes,
  source: b.source,
  status: b.status,
  created_at: b.createdAt,
  updated_at: b.updatedAt,
});
const fromRow = (r: Row): Booking => ({
  id: String(r.id),
  code: String(r.code),
  date: String(r.date),
  start: Number(r.start),
  duration: Number(r.duration),
  party: Number(r.party),
  tableIds: JSON.parse(String(r.table_ids)) as string[],
  name: String(r.name),
  phone: String(r.phone),
  email: String(r.email),
  occasion: String(r.occasion) as Booking['occasion'],
  notes: String(r.notes),
  staffNotes: r.staff_notes == null ? '' : String(r.staff_notes),
  source: String(r.source) as Booking['source'],
  status: String(r.status) as Booking['status'],
  createdAt: String(r.created_at),
  updatedAt: String(r.updated_at),
});

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function createApp(opts: AppOptions) {
  const now = opts.now ?? (() => new Date());
  const secret = opts.secret || randomBytes(32).toString('hex');
  const db = new DatabaseSync(opts.dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK (id = 1), json TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS bookings (
      id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, date TEXT NOT NULL, start INTEGER NOT NULL,
      duration INTEGER NOT NULL, party INTEGER NOT NULL, table_ids TEXT NOT NULL, name TEXT NOT NULL,
      phone TEXT NOT NULL, email TEXT NOT NULL, occasion TEXT NOT NULL, notes TEXT NOT NULL, staff_notes TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS bookings_date ON bookings (date);
  `);
  // Databases made before staff notes were split from guest requests get the column. The old notes
  // move to the staff side: staff wrote remarks into that one shared box, and we can't tell them
  // from what the guest asked for, so the guest no longer sees them. Staff still see everything.
  if (!(db.prepare('PRAGMA table_info(bookings)').all() as { name: string }[]).some((c) => c.name === 'staff_notes')) {
    db.exec("BEGIN; ALTER TABLE bookings ADD COLUMN staff_notes TEXT NOT NULL DEFAULT ''; UPDATE bookings SET staff_notes = notes, notes = ''; COMMIT;");
  }
  db.prepare('INSERT OR IGNORE INTO settings (id, json) VALUES (1, ?)').run(JSON.stringify(DEFAULT_SETTINGS));

  const q = {
    settings: db.prepare('SELECT json FROM settings WHERE id = 1'),
    saveSettings: db.prepare('UPDATE settings SET json = ? WHERE id = 1'),
    around: db.prepare('SELECT * FROM bookings WHERE date BETWEEN ? AND ?'),
    byId: db.prepare('SELECT * FROM bookings WHERE id = ?'),
    byCode: db.prepare('SELECT * FROM bookings WHERE code = ?'),
    insert: db.prepare(`INSERT INTO bookings (${COLS.join(', ')}) VALUES (${COLS.map((c) => ':' + c).join(', ')})`),
    update: db.prepare(`UPDATE bookings SET ${COLS.filter((c) => c !== 'id').map((c) => `${c} = :${c}`).join(', ')} WHERE id = :id`),
  };

  const settings = (): Settings => ({ ...(JSON.parse(String((q.settings.get() as Row).json)) as Settings), timeZone: opts.timeZone });
  /** Everything that can collide with a booking on `date`: that day, late tables from the day before, and just-after-midnight tables the day after. */
  const ctxFor = (...dates: string[]): Ctx => {
    if (!dates.every(isDateKey)) throw new BookingError('invalid', 'Pick a date.', 'date');
    const rows = dates.flatMap((d) => q.around.all(addDays(d, -1), addDays(d, 1)) as Row[]);
    const seen = new Map(rows.map((r) => [String(r.id), fromRow(r)]));
    return { settings: settings(), floor: FLOOR, holds: holdsOf([...seen.values()]) };
  };

  /**
   * Check-then-write inside one immediate transaction, so two guests racing for the last table
   * can't both get it even if several server processes share the database file.
   */
  function tx<T>(fn: () => T): T {
    db.exec('BEGIN IMMEDIATE');
    try {
      const out = fn();
      db.exec('COMMIT');
      return out;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }

  const insert = (b: Booking): Booking => {
    // Codes are random; on the rare clash, draw another.
    while (q.byCode.get(b.code)) b = { ...b, code: makeCode() };
    q.insert.run(toRow(b));
    return b;
  };

  const findGuest = (code: unknown, email: unknown): Booking => {
    const row = typeof code === 'string' ? (q.byCode.get(code.trim().toUpperCase()) as Row | undefined) : undefined;
    const b = row && fromRow(row);
    if (!b || typeof email !== 'string' || !matchesGuest(b, code as string, email)) {
      throw new BookingError('not-found', 'We couldn’t find a booking with that code and email.');
    }
    return b;
  };

  // ---------- admin tokens ----------
  // The password is part of the signature, so changing ADMIN_PASSWORD signs everyone out at once
  // (someone who left, or a leaked password, must not keep a working sign-in for 12 hours).
  const sign = (payload: string) => createHmac('sha256', secret).update(`${opts.adminPassword}
${payload}`).digest('base64url');
  const issueToken = () => {
    const exp = String(now().getTime() + 12 * 3600_000);
    return `${exp}.${sign(exp)}`;
  };
  const tokenOk = (h: string | undefined) => {
    const m = /^Bearer (\d+)\.([\w-]+)$/.exec(h ?? '');
    if (!m) return false;
    const good = Buffer.from(sign(m[1]));
    const given = Buffer.from(m[2]);
    return good.length === given.length && timingSafeEqual(good, given) && Number(m[1]) > now().getTime();
  };
  const pwOk = (p: unknown) => {
    const a = createHmac('sha256', secret).update(String(p)).digest();
    const b = createHmac('sha256', secret).update(opts.adminPassword).digest();
    return timingSafeEqual(a, b);
  };

  // Simple per-IP throttle on the endpoints someone could use to guess passwords or booking codes.
  const hits = new Map<string, { n: number; reset: number }>();
  const throttle = (key: string, limit: number) => {
    const t = now().getTime();
    if (hits.size > 10_000) for (const [k, v] of hits) if (v.reset < t) hits.delete(k);
    const h = hits.get(key);
    if (!h || h.reset < t) hits.set(key, { n: 1, reset: t + 60_000 });
    else if (++h.n > limit) throw new HttpError(429, 'Too many attempts. Please wait a minute and try again.');
  };

  /** Behind a hosting proxy every request arrives from the proxy; the guest is the last address it added. */
  const clientIp = (req: IncomingMessage) =>
    (opts.trustProxy && String(req.headers['x-forwarded-for'] ?? '').split(',').pop()?.trim()) || req.socket.remoteAddress || '?';

  async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
    let size = 0;
    const chunks: Buffer[] = [];
    for await (const c of req) {
      size += (c as Buffer).length;
      if (size > 32_000) throw new HttpError(413, 'Request too large.');
      chunks.push(c as Buffer);
    }
    if (!chunks.length) return {};
    try {
      const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>;
    } catch {
      /* fall through */
    }
    throw new HttpError(400, 'Body must be a JSON object.');
  }

  async function route(req: IncomingMessage, url: URL): Promise<unknown> {
    const p = url.pathname;
    const m = req.method ?? 'GET';
    const ip = clientIp(req);

    if (m === 'GET' && p === '/api/info') return { settings: settings(), floor: FLOOR };
    if (m === 'GET' && p === '/api/holds') {
      const from = url.searchParams.get('from');
      const to = url.searchParams.get('to');
      if (!isDateKey(from) || !isDateKey(to) || to < from || daysBetween(from, to) > 100) throw new BookingError('invalid', 'Bad date range.');
      return holdsOf((q.around.all(addDays(from, -1), addDays(to, 1)) as Row[]).map(fromRow));
    }
    if (m === 'POST' && p === '/api/bookings') {
      const input = (await body(req)) as never as Parameters<typeof planGuestBooking>[1];
      throttle('book:' + ip, 20);
      return forGuest(tx(() => insert(planGuestBooking(ctxFor(input.date), input, now()))));
    }
    if (m === 'POST' && p === '/api/bookings/find') {
      const b = await body(req);
      throttle('guest:' + ip, 30);
      return forGuest(findGuest(b.code, b.email));
    }
    if (m === 'POST' && p === '/api/bookings/cancel') {
      const b = await body(req);
      throttle('guest:' + ip, 30);
      return tx(() => {
        const next = planGuestCancel(findGuest(b.code, b.email), now(), opts.timeZone);
        q.update.run(toRow(next));
        return forGuest(next);
      });
    }
    if (m === 'POST' && p === '/api/bookings/change') {
      const b = await body(req);
      throttle('guest:' + ip, 30);
      return tx(() => {
        const cur = findGuest(b.code, b.email);
        const to = { date: String(b.date), start: Number(b.start), party: Number(b.party) };
        const next = planGuestChange(ctxFor(to.date), cur, to, now());
        q.update.run(toRow(next));
        return forGuest(next);
      });
    }

    if (m === 'POST' && p === '/api/admin/login') {
      const b = await body(req);
      throttle('login:' + ip, 5);
      if (!pwOk(b.password)) throw new BookingError('forbidden', 'Wrong password.');
      return { token: issueToken() };
    }
    if (p.startsWith('/api/admin/')) {
      if (!tokenOk(req.headers.authorization)) throw new HttpError(401, 'Please sign in again.');
      if (m === 'GET' && p === '/api/admin/bookings') {
        const from = url.searchParams.get('from');
        const to = url.searchParams.get('to');
        if (!isDateKey(from) || !isDateKey(to)) throw new BookingError('invalid', 'Bad date range.');
        return (q.around.all(from, to) as Row[]).map(fromRow);
      }
      if (m === 'POST' && p === '/api/admin/bookings') {
        const input = (await body(req)) as never as Parameters<typeof planAdminCreate>[1];
        return tx(() => insert(planAdminCreate(ctxFor(input.date), input, now())));
      }
      const one = /^\/api\/admin\/bookings\/([\w-]+)$/.exec(p);
      if (m === 'PATCH' && one) {
        const patch = (await body(req)) as Parameters<typeof planAdminUpdate>[2];
        return tx(() => {
          const row = q.byId.get(one[1]) as Row | undefined;
          if (!row) throw new BookingError('not-found', 'That booking no longer exists.');
          const cur = fromRow(row);
          const next = planAdminUpdate(ctxFor(cur.date, patch.date ?? cur.date), cur, patch, now());
          q.update.run(toRow(next));
          return next;
        });
      }
      if (m === 'PUT' && p === '/api/admin/settings') {
        const s = validateSettings((await body(req)) as never as Settings);
        q.saveSettings.run(JSON.stringify(s));
        return s;
      }
    }
    throw new HttpError(404, 'Not found.');
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (!url.pathname.startsWith('/api/')) return false;
    if (opts.corsOrigin) {
      res.setHeader('Access-Control-Allow-Origin', opts.corsOrigin);
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, OPTIONS');
      if (req.method === 'OPTIONS') {
        res.writeHead(204).end();
        return true;
      }
    }
    let status = 200;
    let out: unknown;
    try {
      out = await route(req, url);
    } catch (e) {
      if (e instanceof BookingError) {
        status = { invalid: 400, unavailable: 409, 'not-found': 404, forbidden: 403 }[e.code];
        out = { error: { code: e.code, message: e.message, field: e.field } };
      } else if (e instanceof HttpError) {
        status = e.status;
        out = { error: { code: status === 401 ? 'forbidden' : 'invalid', message: e.message } };
      } else {
        console.error(e);
        status = 500;
        out = { error: { code: 'invalid', message: 'Something went wrong on our side.' } };
      }
    }
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(out));
    return true;
  }

  return { handle, close: () => db.close() };
}
