// Demo back end: everything lives in this browser's localStorage, so the live demo needs no server
// and each visitor gets their own private copy of the restaurant.
import { DEFAULT_SETTINGS, FLOOR } from './config.ts';
import type { Ctx } from './engine.ts';
import { forGuest, holdsOf, matchesGuest, planAdminCreate, planAdminUpdate, planGuestBooking, planGuestCancel, planGuestChange, validateSettings } from './ops.ts';
import { seedBookings } from './seed.ts';
import type { PublicInfo, Store } from './store.ts';
import { addDays, daysBetween, dateKey } from './time.ts';
import { BookingError, type AdminInput, type AdminPatch, type Booking, type GuestInput, type Hold, type Settings } from './types.ts';

const KEY = 'saltleaf-demo-v1';
export const DEMO_PASSWORD = 'demo';

interface Saved {
  seededOn: string;
  seededAt: string;
  settings: Settings;
  bookings: Booking[];
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const copy = <T,>(x: T): T => structuredClone(x);

export class LocalStore implements Store {
  readonly mode = 'demo' as const;
  private data: Saved;
  private admin = false;
  private readonly now: () => Date;
  private readonly latency: number;

  constructor(opts: { now?: () => Date; latency?: number } = {}) {
    this.now = opts.now ?? (() => new Date());
    this.latency = opts.latency ?? 180;
    this.data = this.load();
    try {
      this.admin = sessionStorage.getItem(KEY + ':admin') === '1';
    } catch {
      /* no session storage: staff just log in again */
    }
  }

  private fresh(keep: Booking[] = []): Saved {
    const now = this.now();
    const settings = this.data?.settings ?? DEFAULT_SETTINGS;
    return { seededOn: dateKey(now), seededAt: now.toISOString(), settings, bookings: [...seedBookings(settings, FLOOR, now), ...keep] };
  }

  private load(): Saved {
    let saved: Saved | null = null;
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) saved = JSON.parse(raw) as Saved;
    } catch {
      saved = null;
    }
    if (!saved?.bookings || !saved.settings) return this.persist(this.fresh());
    // Saved by an older version, before staff notes had their own field.
    saved.bookings = saved.bookings.map((b) => ({ ...b, staffNotes: b.staffNotes ?? '' }));
    // Coming back days later: refresh the sample bookings around the new "today", but keep
    // anything the visitor booked themselves that is still upcoming.
    if (daysBetween(saved.seededOn, dateKey(this.now())) >= 3) {
      const mine = saved.bookings.filter((b) => b.createdAt >= saved.seededAt && b.date >= dateKey(this.now()));
      this.data = saved;
      return this.persist(this.fresh(mine));
    }
    return saved;
  }

  private persist(d: Saved): Saved {
    this.data = d;
    try {
      localStorage.setItem(KEY, JSON.stringify(d));
    } catch {
      /* private mode or full: the demo still works for this visit */
    }
    return d;
  }

  private ctx(): Ctx {
    return { settings: this.data.settings, floor: FLOOR, holds: holdsOf(this.data.bookings) };
  }

  private put(b: Booking): Booking {
    const i = this.data.bookings.findIndex((x) => x.id === b.id);
    const bookings = [...this.data.bookings];
    if (i >= 0) bookings[i] = b;
    else bookings.push(b);
    this.persist({ ...this.data, bookings });
    return copy(b);
  }

  private byGuest(code: string, email: string): Booking {
    const b = this.data.bookings.find((x) => matchesGuest(x, code, email));
    if (!b) throw new BookingError('not-found', 'We couldn’t find a booking with that code and email.');
    return b;
  }

  private needAdmin() {
    if (!this.admin) throw new BookingError('forbidden', 'Please sign in again.');
  }

  async info(): Promise<PublicInfo> {
    await wait(this.latency / 2);
    return { settings: copy(this.data.settings), floor: copy(FLOOR) };
  }

  async holds(from: string, to: string): Promise<Hold[]> {
    await wait(this.latency / 2);
    const prev = addDays(from, -1);
    return holdsOf(this.data.bookings.filter((b) => b.date >= prev && b.date <= to));
  }

  async book(input: GuestInput) {
    await wait(this.latency * 2);
    return forGuest(this.put(planGuestBooking(this.ctx(), input, this.now())));
  }

  async find(code: string, email: string) {
    await wait(this.latency);
    return forGuest(copy(this.byGuest(code, email)));
  }

  async cancel(code: string, email: string) {
    await wait(this.latency);
    return forGuest(this.put(planGuestCancel(this.byGuest(code, email), this.now())));
  }

  async change(code: string, email: string, to: { date: string; start: number; party: number }) {
    await wait(this.latency);
    return forGuest(this.put(planGuestChange(this.ctx(), this.byGuest(code, email), to, this.now())));
  }

  async login(password: string) {
    await wait(this.latency);
    if (password !== DEMO_PASSWORD) throw new BookingError('forbidden', 'Wrong password. In this demo it is “demo”.');
    this.admin = true;
    try {
      sessionStorage.setItem(KEY + ':admin', '1');
    } catch {
      /* ignore */
    }
  }

  logout() {
    this.admin = false;
    try {
      sessionStorage.removeItem(KEY + ':admin');
    } catch {
      /* ignore */
    }
  }

  isAdmin() {
    return this.admin;
  }

  async bookings(from: string, to: string) {
    this.needAdmin();
    await wait(this.latency / 2);
    return copy(this.data.bookings.filter((b) => b.date >= from && b.date <= to));
  }

  async create(input: AdminInput) {
    this.needAdmin();
    await wait(this.latency);
    return this.put(planAdminCreate(this.ctx(), input, this.now()));
  }

  async update(id: string, patch: AdminPatch) {
    this.needAdmin();
    await wait(this.latency);
    const b = this.data.bookings.find((x) => x.id === id);
    if (!b) throw new BookingError('not-found', 'That booking no longer exists.');
    return this.put(planAdminUpdate(this.ctx(), b, patch, this.now()));
  }

  async saveSettings(s: Settings) {
    this.needAdmin();
    await wait(this.latency);
    const settings = validateSettings(s);
    this.persist({ ...this.data, settings });
    return copy(settings);
  }

  async reset() {
    this.needAdmin();
    await wait(this.latency);
    this.data = { ...this.data, settings: DEFAULT_SETTINGS };
    this.persist(this.fresh());
  }
}
