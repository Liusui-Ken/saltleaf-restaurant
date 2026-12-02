import { createServer, type Server } from 'node:http';
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './app.ts';
import { backup } from './backup.ts';

// The real HTTP server on a random port with an in-memory database.
const NOW = new Date(2026, 10, 30, 10, 0);
let server: Server;
let base = '';
const app = createApp({ dbPath: ':memory:', adminPassword: 'correct horse', secret: 'test', now: () => NOW });

beforeAll(async () => {
  server = createServer(async (req, res) => {
    if (!(await app.handle(req, res))) res.writeHead(404).end();
  });
  await new Promise<void>((r) => server.listen(0, r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server.close();
  app.close();
});

async function call(method: string, path: string, body?: unknown, token?: string) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, data: (await res.json()) as Record<string, any> };
}

const guest = { date: '2026-12-04', start: 19 * 60, party: 2, tableIds: ['W1'], area: 'any', name: 'Ada Park', phone: '555 010 1234', email: 'ada@example.com', occasion: '', notes: '' };

describe('booking server', () => {
  it('books a table and refuses the same table twice, even when both requests arrive together', async () => {
    // Why: the server is the last line of defence against two guests getting one table.
    const [a, b] = await Promise.all([call('POST', '/api/bookings', guest), call('POST', '/api/bookings', guest)]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const ok = a.status === 200 ? a : b;
    expect(ok.data.code).toMatch(/^[A-Z0-9]{6}$/);

    const found = await call('POST', '/api/bookings/find', { code: ok.data.code, email: 'ADA@example.com' });
    expect(found.data.id).toBe(ok.data.id);
    const wrong = await call('POST', '/api/bookings/find', { code: ok.data.code, email: 'x@example.com' });
    expect(wrong.status).toBe(404);
  });

  it('shows other guests only which tables are taken, never who took them', async () => {
    const holds = await call('GET', '/api/holds?from=2026-12-01&to=2026-12-31');
    expect(holds.status).toBe(200);
    expect(JSON.stringify(holds.data)).not.toMatch(/Ada|@|555/);
  });

  it('keeps the staff screens behind the password', async () => {
    expect((await call('GET', '/api/admin/bookings?from=2026-12-01&to=2026-12-31')).status).toBe(401);
    expect((await call('GET', '/api/admin/bookings?from=2026-12-01&to=2026-12-31', undefined, '9999999999999.forged')).status).toBe(401);
    expect((await call('POST', '/api/admin/login', { password: 'nope' })).status).toBe(403);
    const { data } = await call('POST', '/api/admin/login', { password: 'correct horse' });
    const list = await call('GET', '/api/admin/bookings?from=2026-12-01&to=2026-12-31', undefined, data.token);
    expect(list.status).toBe(200);
    expect((list.data as unknown as unknown[]).length).toBe(1);
  });

  it('applies the same rules as the browser: bad input is a 400 with the field to fix', async () => {
    const r = await call('POST', '/api/bookings', { ...guest, tableIds: [], email: 'nope' });
    expect(r.status).toBe(400);
    expect(r.data.error.field).toBe('email');
  });

  it('slows down someone guessing the staff password', async () => {
    const tries = [];
    for (let i = 0; i < 6; i++) tries.push((await call('POST', '/api/admin/login', { password: 'guess' + i })).status);
    expect(tries).toContain(429);
  });
});

describe('behind a hosting proxy', () => {
  it('limits each guest separately, so one person guessing passwords does not lock the staff out', async () => {
    // Why: on most hosts every request reaches the server from the proxy's address. Without reading
    // the forwarded address, five wrong guesses from anyone would block the whole restaurant's login.
    const proxied = createApp({ dbPath: ':memory:', adminPassword: 'correct horse', secret: 'test', now: () => NOW, trustProxy: true });
    const srv = createServer(async (req, res) => {
      if (!(await proxied.handle(req, res))) res.writeHead(404).end();
    });
    await new Promise<void>((r) => srv.listen(0, r));
    const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/api/admin/login`;
    const login = (from: string, password: string) =>
      fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': from }, body: JSON.stringify({ password }) }).then((r) => r.status);
    try {
      const attacker = [];
      for (let i = 0; i < 6; i++) attacker.push(await login('203.0.113.9', 'guess' + i));
      expect(attacker).toContain(429);
      expect(await login('198.51.100.20', 'correct horse')).toBe(200);
    } finally {
      srv.close();
      proxied.close();
    }
  });
});

describe('a server running on UTC for a restaurant in New York', () => {
  it('judges "too late tonight" by the restaurant’s clock and tells the browser which zone that is', async () => {
    // 18:00 Friday in New York is 23:00 UTC, when a server on its own clock would turn tonight away.
    const ny = createApp({ dbPath: ':memory:', adminPassword: 'correct horse', secret: 't', now: () => new Date('2026-12-04T23:00:00Z'), timeZone: 'America/New_York' });
    const srv = createServer(async (req, res) => {
      if (!(await ny.handle(req, res))) res.writeHead(404).end();
    });
    await new Promise<void>((r) => srv.listen(0, r));
    const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    const post = (path: string, body: unknown, token?: string, method = 'POST') =>
      fetch(url + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
    try {
      expect((await post('/api/bookings', { ...guest, start: 19 * 60 + 30 })).status).toBe(200);
      expect((await post('/api/bookings', { ...guest, tableIds: ['W2'], start: 17 * 60 + 30 })).status).toBe(400);
      const info = (await (await fetch(url + '/api/info')).json()) as { settings: { timeZone?: string } };
      expect(info.settings.timeZone).toBe('America/New_York');
      // Saving settings from the staff screen can't change the zone; it comes from the server's configuration.
      const { token } = (await (await post('/api/admin/login', { password: 'correct horse' })).json()) as { token: string };
      const saved = await post('/api/admin/settings', { ...info.settings, timeZone: 'Asia/Taipei' }, token, 'PUT');
      expect(saved.status).toBe(200);
      const again = (await (await fetch(url + '/api/info')).json()) as { settings: { timeZone?: string } };
      expect(again.settings.timeZone).toBe('America/New_York');
    } finally {
      srv.close();
      ny.close();
    }
  });
});

async function start(opts: Parameters<typeof createApp>[0]) {
  const a = createApp(opts);
  const srv = createServer(async (req, res) => {
    if (!(await a.handle(req, res))) res.writeHead(404).end();
  });
  await new Promise<void>((r) => srv.listen(0, r));
  const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  const req = async (method: string, path: string, body?: unknown, token?: string) => {
    const res = await fetch(url + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, data: (await res.json()) as Record<string, any> };
  };
  return { req, stop: () => (srv.close(), a.close()) };
}

describe('real-life server situations', () => {
  it('two staff moving different bookings onto the same table at the same moment: one wins, one is told', async () => {
    // Why: on a busy night two hosts click at once. If both saves went through, two parties would
    // be promised the same table at the same time.
    const s = await start({ dbPath: ':memory:', adminPassword: 'pw', secret: 's', now: () => NOW });
    try {
      const token = (await s.req('POST', '/api/admin/login', { password: 'pw' })).data.token;
      const a = (await s.req('POST', '/api/bookings', { ...guest, tableIds: ['W1'] })).data;
      const b = (await s.req('POST', '/api/bookings', { ...guest, tableIds: ['W2'], email: 'bo@example.com' })).data;
      const [r1, r2] = await Promise.all([
        s.req('PATCH', `/api/admin/bookings/${a.id}`, { tableIds: ['W3'] }, token),
        s.req('PATCH', `/api/admin/bookings/${b.id}`, { tableIds: ['W3'] }, token),
      ]);
      expect([r1.status, r2.status].sort()).toEqual([200, 409]);
      expect([r1, r2].find((r) => r.status === 409)!.data.error).toBeTruthy();
      const list = (await s.req('GET', '/api/admin/bookings?from=2026-12-04&to=2026-12-04', undefined, token)).data as unknown as { tableIds: string[] }[];
      expect(list.filter((x) => x.tableIds.includes('W3'))).toHaveLength(1);
    } finally {
      s.stop();
    }
  });

  it('after a restart the bookings are still there, and with TOKEN_SECRET set staff stay signed in', async () => {
    // Why: hosts restart servers for updates. Losing tonight's bookings, or kicking the host out of
    // the staff screen mid-service, is not acceptable.
    const dbPath = join(mkdtempSync(join(tmpdir(), 'saltleaf-')), 'test.db');
    const first = await start({ dbPath, adminPassword: 'pw', secret: 'kept', now: () => NOW });
    const token = (await first.req('POST', '/api/admin/login', { password: 'pw' })).data.token;
    const made = (await first.req('POST', '/api/bookings', guest)).data;
    first.stop();

    const second = await start({ dbPath, adminPassword: 'pw', secret: 'kept', now: () => NOW });
    try {
      const list = await second.req('GET', '/api/admin/bookings?from=2026-12-04&to=2026-12-04', undefined, token);
      expect(list.status).toBe(200);
      expect((list.data as unknown as { code: string }[]).map((x) => x.code)).toContain(made.code);
    } finally {
      second.stop();
    }
    // Without a fixed secret the old sign-in stops working (as documented), but the data is kept.
    const third = await start({ dbPath, adminPassword: 'pw', now: () => NOW });
    try {
      expect((await third.req('GET', '/api/admin/bookings?from=2026-12-04&to=2026-12-04', undefined, token)).status).toBe(401);
      expect((await third.req('POST', '/api/bookings/find', { code: made.code, email: guest.email })).status).toBe(200);
    } finally {
      third.stop();
    }
  });
});

describe('staff notes stay with the staff', () => {
  it('a guest never gets the staff notes back, whether booking, looking up, changing or cancelling', async () => {
    // Why: staff write things like "complained last time"; the guest reading that on their phone is a lost customer.
    const s = await start({ dbPath: ':memory:', adminPassword: 'pw', secret: 's', now: () => NOW });
    try {
      const token = (await s.req('POST', '/api/admin/login', { password: 'pw' })).data.token;
      const made = (await s.req('POST', '/api/bookings', { ...guest, notes: 'One vegetarian' })).data;
      expect(made.staffNotes).toBe('');
      const saved = await s.req('PATCH', `/api/admin/bookings/${made.id}`, { staffNotes: 'Complained last time' }, token);
      expect(saved.data.staffNotes).toBe('Complained last time');
      expect(saved.data.notes).toBe('One vegetarian');
      const who = { code: made.code, email: guest.email };
      for (const [p, body] of [['/api/bookings/find', who], ['/api/bookings/change', { ...who, date: guest.date, start: 20 * 60, party: 2 }], ['/api/bookings/cancel', who]] as const) {
        const r = await s.req('POST', p, body);
        expect(r.status, p).toBe(200);
        expect(JSON.stringify(r.data), p).not.toMatch(/Complained/);
        expect(r.data.notes, p).toBe('One vegetarian');
      }
      // …and staff still see it after the guest's change and cancel.
      const list = (await s.req('GET', '/api/admin/bookings?from=2026-12-04&to=2026-12-04', undefined, token)).data as unknown as { id: string; staffNotes: string }[];
      expect(list.find((x) => x.id === made.id)?.staffNotes).toBe('Complained last time');
    } finally {
      s.stop();
    }
  });

  it('a database from before the split keeps its bookings, and the old shared notes move to the staff side', async () => {
    // Why: a restaurant already running the old version must not lose bookings when it updates, and
    // staff wrote remarks into the old shared box ("rude to server") that the guest must not now read.
    const dbPath = join(mkdtempSync(join(tmpdir(), 'saltleaf-')), 'old.db');
    const old = new DatabaseSync(dbPath);
    old.exec(`CREATE TABLE bookings (
      id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, date TEXT NOT NULL, start INTEGER NOT NULL,
      duration INTEGER NOT NULL, party INTEGER NOT NULL, table_ids TEXT NOT NULL, name TEXT NOT NULL,
      phone TEXT NOT NULL, email TEXT NOT NULL, occasion TEXT NOT NULL, notes TEXT NOT NULL,
      source TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`);
    old.prepare(`INSERT INTO bookings VALUES ('b1','OLD123','2026-12-04',1140,90,2,'["W1"]','Ada Park','555 010 1234','ada@example.com','','Complained last time','online','confirmed','2026-11-01T00:00:00Z','2026-11-01T00:00:00Z')`).run();
    old.close();
    const s = await start({ dbPath, adminPassword: 'pw', secret: 's', now: () => NOW });
    try {
      const token = (await s.req('POST', '/api/admin/login', { password: 'pw' })).data.token;
      const list = (await s.req('GET', '/api/admin/bookings?from=2026-12-04&to=2026-12-04', undefined, token)).data as unknown as { code: string; notes: string; staffNotes: string }[];
      expect(list).toEqual([expect.objectContaining({ code: 'OLD123', notes: '', staffNotes: 'Complained last time' })]);
      const seen = await s.req('POST', '/api/bookings/find', { code: 'OLD123', email: 'ada@example.com' });
      expect(seen.status).toBe(200);
      expect(JSON.stringify(seen.data)).not.toMatch(/Complained/);
      expect((await s.req('POST', '/api/bookings', { ...guest, tableIds: ['W2'] })).status).toBe(200);
    } finally {
      s.stop();
    }
  });
  it('a restart after the update does not move notes a second time', async () => {
    // Why: the move runs once, when the column is added; after that, guest requests are guest requests.
    const dbPath = join(mkdtempSync(join(tmpdir(), 'saltleaf-')), 'new.db');
    const s1 = await start({ dbPath, adminPassword: 'pw', secret: 's', now: () => NOW });
    const made = (await s1.req('POST', '/api/bookings', { ...guest, notes: 'One vegetarian' })).data;
    s1.stop();
    const s2 = await start({ dbPath, adminPassword: 'pw', secret: 's', now: () => NOW });
    try {
      const seen = await s2.req('POST', '/api/bookings/find', { code: made.code, email: guest.email });
      expect(seen.data.notes).toBe('One vegetarian');
    } finally {
      s2.stop();
    }
  });

  it('tables sent in the wrong shape get a 400, not a server error', async () => {
    const s = await start({ dbPath: ':memory:', adminPassword: 'pw', secret: 's', now: () => NOW });
    try {
      for (const tableIds of [{ length: 1 }, 'W1', [1]]) expect((await s.req('POST', '/api/bookings', { ...guest, tableIds })).status, JSON.stringify(tableIds)).toBe(400);
    } finally {
      s.stop();
    }
  });
});

describe('minor reviewer findings, 2026-12-02', () => {
  it('changing the staff password signs out everyone who signed in with the old one', async () => {
    // Why: you change the password because someone left or it leaked; their sign-in must stop working now, not in 12 hours.
    const dbPath = join(mkdtempSync(join(tmpdir(), 'saltleaf-')), 'test.db');
    const first = await start({ dbPath, adminPassword: 'old password', secret: 'kept', now: () => NOW });
    const token = (await first.req('POST', '/api/admin/login', { password: 'old password' })).data.token;
    first.stop();
    const second = await start({ dbPath, adminPassword: 'new password', secret: 'kept', now: () => NOW });
    try {
      expect((await second.req('GET', '/api/admin/bookings?from=2026-12-04&to=2026-12-04', undefined, token)).status).toBe(401);
      const fresh = (await second.req('POST', '/api/admin/login', { password: 'new password' })).data.token;
      expect((await second.req('GET', '/api/admin/bookings?from=2026-12-04&to=2026-12-04', undefined, fresh)).status).toBe(200);
    } finally {
      second.stop();
    }
  });

  it('wrongly shaped requests get a 400 saying what to fix, not a server error', async () => {
    // Why: a 500 reads as "the system is down" in logs and to the person calling the API.
    const s = await start({ dbPath: ':memory:', adminPassword: 'pw', secret: 's', now: () => NOW });
    try {
      const token = (await s.req('POST', '/api/admin/login', { password: 'pw' })).data.token;
      const made = (await s.req('POST', '/api/bookings', guest)).data;
      const settings = (await s.req('GET', '/api/info')).data.settings;
      const tries: [string, string, unknown, string?][] = [
        ['POST', '/api/bookings', { ...guest, date: null }],
        ['POST', '/api/bookings', { ...guest, date: 20261204 }],
        ['POST', '/api/admin/bookings', { ...guest, source: 'phone', tableIds: 'W2' }, token],
        ['PATCH', `/api/admin/bookings/${made.id}`, { tableIds: 'W2' }, token],
        ['PATCH', `/api/admin/bookings/${made.id}`, { date: true }, token],
        ['PATCH', `/api/admin/bookings/${made.id}`, { party: {} }, token],
        ['PUT', '/api/admin/settings', { ...settings, closedAreas: 'patio' }, token],
        ['PUT', '/api/admin/settings', { ...settings, turnTimes: [] }, token],
      ];
      for (const [m, p, body, tok] of tries) expect([m, p, JSON.stringify(body).slice(0, 60), (await s.req(m, p, body, tok)).status]).toEqual([m, p, JSON.stringify(body).slice(0, 60), 400]);
      // …and the restaurant still takes bookings afterwards.
      expect((await s.req('POST', '/api/bookings', { ...guest, start: 20 * 60, tableIds: [] })).status).toBe(200);
    } finally {
      s.stop();
    }
  });
});

describe('backups', () => {
  it('a backup taken while the server is running includes the booking made a moment ago', async () => {
    // Why: copying the database file by hand while the server runs can miss recent bookings; the
    // backup command must not.
    const dir = mkdtempSync(join(tmpdir(), 'saltleaf-'));
    const dbPath = join(dir, 'live.db');
    const s = await start({ dbPath, adminPassword: 'pw', secret: 's', now: () => NOW });
    try {
      const made = (await s.req('POST', '/api/bookings', guest)).data;
      const out = backup(dbPath, join(dir, 'backups'), NOW);
      const copy = new DatabaseSync(out, { readOnly: true });
      expect(copy.prepare('SELECT code FROM bookings').all().map((r) => r.code)).toContain(made.code);
      copy.close();
    } finally {
      s.stop();
    }
  });

  it('keeps only the newest backups and never deletes other files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'saltleaf-'));
    const dbPath = join(dir, 'live.db');
    new DatabaseSync(dbPath).close();
    const bk = join(dir, 'backups');
    mkdirSync(bk);
    writeFileSync(join(bk, 'my-notes.txt'), 'keep me');
    writeFileSync(join(bk, 'saltleaf-before-move.db'), 'a copy the owner made by hand');
    for (let i = 0; i < 5; i++) backup(dbPath, bk, new Date(2026, 11, 1 + i, 3, 0), 3);
    backup(dbPath, bk, new Date(2026, 11, 5, 3, 0), 3); // same minute twice: a second file, not an overwrite
    expect(new Set(readdirSync(bk))).toEqual(
      new Set(['my-notes.txt', 'saltleaf-before-move.db', 'saltleaf-2026-12-04-0300.db', 'saltleaf-2026-12-05-0300.db', 'saltleaf-2026-12-05-0300-2.db']),
    );
  });
});
