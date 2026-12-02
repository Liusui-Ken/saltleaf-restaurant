import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, FLOOR } from './config.ts';
import { bestOption, daySlots, freeTables, nextOpenDays, onlinePartyLimit, options, strandedBookings, type Ctx } from './engine.ts';
import { bookingIcs } from './ics.ts';
import { LocalStore } from './local-store.ts';
import { holdsOf, makeCode, makeId, matchesGuest, planAdminCreate, planAdminUpdate, planGuestBooking, planGuestCancel, planGuestChange, validateSettings } from './ops.ts';
import { seedBookings } from './seed.ts';
import { clock } from './time.ts';
import { ACTIVE, BookingError, type Booking, type GuestInput, type Settings } from './types.ts';

// Monday Nov 30 2026, 10:00 local. Friday Dec 4 is a normal lunch + dinner day; Mondays are closed.
const NOW = new Date(2026, 10, 30, 10, 0);
const FRI = '2026-12-04';
const t = (h: number, m = 0) => h * 60 + m;

let n = 0;
const ids = { id: () => `id${++n}`, code: () => `C${String(++n).padStart(5, '0')}` };

function guest(over: Partial<GuestInput> = {}): GuestInput {
  return { date: FRI, start: t(19), party: 2, tableIds: [], area: 'any', name: 'Ada Park', phone: '(555) 010-1234', email: 'Ada@Example.com', occasion: '', notes: '', ...over };
}

/** A tiny in-memory restaurant: book through the real rules and keep the results. */
function house(settings: Settings = DEFAULT_SETTINGS) {
  const bookings: Booking[] = [];
  const ctx = (): Ctx => ({ settings, floor: FLOOR, holds: holdsOf(bookings) });
  return {
    bookings,
    ctx,
    book(over: Partial<GuestInput> = {}, now = NOW) {
      const b = planGuestBooking(ctx(), guest(over), now, ids);
      bookings.push(b);
      return b;
    },
    replace(b: Booking) {
      bookings[bookings.findIndex((x) => x.id === b.id)] = b;
    },
  };
}

function expectError(fn: () => unknown, code: BookingError['code'], field?: string) {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(BookingError);
    expect((e as BookingError).code).toBe(code);
    if (field) expect((e as BookingError).field).toBe(field);
    return;
  }
  throw new Error('expected a BookingError');
}

/** The one promise a booking system must keep: a table never holds two parties at once. */
function assertNoDoubleBooking(bs: Booking[], buffer: number) {
  const active = bs.filter((b) => ACTIVE.includes(b.status));
  for (const a of active) {
    for (const b of active) {
      if (a.id >= b.id || a.date !== b.date) continue;
      if (!a.tableIds.some((x) => b.tableIds.includes(x))) continue;
      const clash = a.start < b.start + b.duration + buffer && b.start < a.start + a.duration + buffer;
      expect(clash, `${a.id} and ${b.id} share a table at overlapping times`).toBe(false);
    }
  }
}

describe('availability', () => {
  it('never double-books a table, however many guests try the same evening', () => {
    // Why: this is the failure that costs a restaurant a customer at the door.
    const h = house();
    let accepted = 0;
    let refused = 0;
    for (let i = 0; i < 200; i++) {
      const party = [1, 2, 2, 3, 4, 4, 5, 6, 8][i % 9];
      const start = t(17, 30) + 15 * (i % 15);
      try {
        h.book({ party, start });
        accepted++;
      } catch (e) {
        expect((e as BookingError).code).toBe('unavailable');
        refused++;
      }
    }
    expect(accepted).toBeGreaterThan(20);
    expect(refused).toBeGreaterThan(0); // the night really did fill up
    assertNoDoubleBooking(h.bookings, DEFAULT_SETTINGS.bufferMinutes);
  });

  it('keeps the cleaning buffer between two parties at the same table', () => {
    // Why: back-to-back seatings with no reset time are what make the next party wait.
    const settings = { ...DEFAULT_SETTINGS, closedAreas: ['dining', 'patio', 'bar'] as Settings['closedAreas'] };
    const h = house(settings);
    const first = h.book({ start: t(18), tableIds: ['W1'] });
    expect(first.duration).toBe(90);
    const ctx = h.ctx();
    // 18:00 + 90 min + 15 min buffer = 19:45 is the first time W1 can be used again.
    expect(freeTables(ctx, FRI, t(19, 30), 90).has('W1')).toBe(false);
    expect(freeTables(ctx, FRI, t(19, 45), 90).has('W1')).toBe(true);
    // ...and a booking before it must finish, plus buffer, before 18:00.
    expect(freeTables(ctx, FRI, t(16, 30), 90).has('W1')).toBe(false);
    expect(freeTables(ctx, FRI, t(16, 15), 90).has('W1')).toBe(true);
  });

  it('gives a couple the smallest free table, not a six-top', () => {
    // Why: wasting big tables on small parties turns away the groups that fill them.
    const opt = bestOption({ settings: DEFAULT_SETTINGS, floor: FLOOR, holds: [] }, FRI, t(19), 2, 'any');
    expect(opt?.seats).toBe(2);
    // Online, a party of 2 is not even offered the 6-top or a pushed-together 8.
    const all = options({ settings: DEFAULT_SETTINGS, floor: FLOOR, holds: [] }, FRI, t(19), 2);
    expect(all.some((o) => o.tableIds.includes('D6') || o.tableIds.length > 1)).toBe(false);
    // Staff can still seat them there on a quiet night.
    const staff = options({ settings: DEFAULT_SETTINGS, floor: FLOOR, holds: [] }, FRI, t(19), 2, { admin: true });
    expect(staff.some((o) => o.tableIds.includes('D6'))).toBe(true);
  });

  it('pushes two tables together for a party of eight, and only when both are free', () => {
    const h = house();
    const big = h.book({ party: 8 });
    expect(big.tableIds.length).toBe(2);
    const second = h.book({ party: 8 });
    expect(second.tableIds.length).toBe(2);
    expect(second.tableIds).not.toEqual(big.tableIds);
    // Both joinable pairs are now taken, so a third 8 can't be seated at 19:00.
    expectError(() => h.book({ party: 8 }), 'unavailable');
  });

  it('offers no times on closed days, closed dates or beyond the booking window', () => {
    const ctx: Ctx = { settings: { ...DEFAULT_SETTINGS, closedDates: [FRI] }, floor: FLOOR, holds: [] };
    expect(daySlots(ctx, '2026-12-07', 2, 'any', NOW)).toEqual([]); // a Monday
    expect(daySlots(ctx, FRI, 2, 'any', NOW)).toEqual([]); // holiday closure
    expect(daySlots(ctx, '2027-03-01', 2, 'any', NOW)).toEqual([]); // > 60 days out
    expectError(() => planGuestBooking(ctx, guest(), NOW, ids), 'invalid', 'date');
  });

  it('does not sell times that have passed or start within the online cut-off', () => {
    // Why: a guest booking "7:00" at 6:55 arrives before the kitchen knows they exist.
    const sat = '2026-12-05';
    const at = new Date(2026, 11, 5, 18, 10);
    const slots = daySlots({ settings: DEFAULT_SETTINGS, floor: FLOOR, holds: [] }, sat, 2, 'any', at);
    const at1800 = slots.find((s) => s.start === t(18));
    const at1900 = slots.find((s) => s.start === t(19));
    const at1915 = slots.find((s) => s.start === t(19, 15));
    expect(at1800?.reason).toBe('past');
    expect(at1900?.reason).toBe('soon');
    expect(at1915?.available).toBe(true);
    expectError(() => planGuestBooking({ settings: DEFAULT_SETTINGS, floor: FLOOR, holds: [] }, guest({ date: sat, start: t(19) }), at, ids), 'invalid', 'start');
  });

  it('suggests the next days that still have room when a night is full', () => {
    const h = house();
    for (let i = 0; i < 40; i++) {
      try {
        h.book({ party: 4, start: t(19) });
      } catch {
        break;
      }
    }
    const slots = daySlots(h.ctx(), FRI, 4, 'any', NOW);
    expect(slots.find((s) => s.start === t(19))?.reason).toBe('full');
    expect(nextOpenDays(h.ctx(), FRI, 4, 'any', NOW).length).toBe(3);
  });

  it('keeps closed areas out of online booking', () => {
    const settings = { ...DEFAULT_SETTINGS, closedAreas: ['patio'] as Settings['closedAreas'] };
    const ctx: Ctx = { settings, floor: FLOOR, holds: [] };
    expect(options(ctx, FRI, t(19), 2).some((o) => o.area === 'patio')).toBe(false);
    expectError(() => planGuestBooking(ctx, guest({ area: 'patio' }), NOW, ids), 'invalid', 'area');
  });
});

describe('guest bookings', () => {
  it('rejects a stale screen: the table the guest picked was taken a moment ago', () => {
    // Why: two people can look at the same free table; the server must recheck, not trust the page.
    const h = house();
    h.book({ tableIds: ['W2'] });
    expectError(() => h.book({ tableIds: ['W2'] }), 'unavailable');
  });

  it('sends big groups to the phone instead of taking them online', () => {
    expectError(() => house().book({ party: 9 }), 'invalid', 'party');
  });

  it('validates contact details before anything is saved', () => {
    expectError(() => house().book({ email: 'not-an-email' }), 'invalid', 'email');
    expectError(() => house().book({ phone: '12' }), 'invalid', 'phone');
    expectError(() => house().book({ name: ' ' }), 'invalid', 'name');
  });

  it('lets a guest find a booking only with both its code and email', () => {
    // Why: codes are short enough to guess; requiring the email keeps other guests' details private.
    const b = house().book();
    expect(matchesGuest(b, b.code.toLowerCase(), ' ADA@example.com ')).toBe(true);
    expect(matchesGuest(b, b.code, 'someone@else.com')).toBe(false);
  });

  it('frees the table when a guest cancels, so someone else can have it', () => {
    const settings = { ...DEFAULT_SETTINGS, closedAreas: ['dining', 'patio', 'bar'] as Settings['closedAreas'] };
    const h = house(settings);
    for (let i = 0; i < 4; i++) h.book(); // all four window tables at 19:00
    expectError(() => h.book(), 'unavailable');
    h.replace(planGuestCancel(h.bookings[0], NOW));
    expect(h.book().tableIds).toEqual(h.bookings[0].tableIds);
  });

  it('moves a booking to a new time, keeping the table when it is still free', () => {
    const h = house();
    const b = h.book({ tableIds: ['W3'] });
    const moved = planGuestChange(h.ctx(), b, { date: FRI, start: t(20), party: 2 }, NOW);
    expect(moved.tableIds).toEqual(['W3']); // it doesn't collide with itself
    const bigger = planGuestChange(h.ctx(), b, { date: FRI, start: t(20), party: 4 }, NOW);
    expect(bigger.duration).toBe(105);
    expect(FLOOR.tables.find((x) => x.id === bigger.tableIds[0])!.seats).toBeGreaterThanOrEqual(4);
  });

  it('does not let a guest change or cancel once the table time has started', () => {
    const b = house().book();
    const during = new Date(2026, 11, 4, 19, 5);
    expectError(() => planGuestCancel(b, during), 'invalid');
  });
});

describe('staff', () => {
  it('only allows status changes that make sense, including undo', () => {
    const h = house();
    const b = h.book();
    const onTheDay = new Date(2026, 11, 4, 19, 0);
    const seated = planAdminUpdate(h.ctx(), b, { status: 'seated' }, onTheDay);
    expectError(() => planAdminUpdate(h.ctx(), seated, { status: 'no-show' }, onTheDay), 'invalid', 'status');
    expect(planAdminUpdate(h.ctx(), seated, { status: 'confirmed' }, onTheDay).status).toBe('confirmed');
  });

  it('only lets staff seat or no-show a booking on its own day', () => {
    // Why: a mis-tap on next week's booking must not mark that guest as seated or as a no-show.
    const h = house();
    const b = h.book(); // Friday, while "now" is Monday
    expectError(() => planAdminUpdate(h.ctx(), b, { status: 'seated' }, NOW), 'invalid', 'status');
    expectError(() => planAdminUpdate(h.ctx(), b, { status: 'no-show' }, NOW), 'invalid', 'status');
    const friday = new Date(2026, 11, 4, 19, 2);
    expect(planAdminUpdate(h.ctx(), b, { status: 'seated' }, friday).status).toBe('seated');
  });

  it('hands the table back early when a party leaves before their time is up', () => {
    // Why: a table that sits "booked" but empty is lost revenue on a busy night.
    const at = new Date(2026, 11, 4, 19, 50);
    const h = house();
    const b = h.book();
    const done = planAdminUpdate(h.ctx(), { ...b, status: 'seated' }, { status: 'completed' }, at);
    expect(done.duration).toBe(50);
  });

  it('will not restore a cancelled booking onto a table someone else now has', () => {
    const settings = { ...DEFAULT_SETTINGS, closedAreas: ['dining', 'patio', 'bar'] as Settings['closedAreas'] };
    const h = house(settings);
    const b = h.book({ tableIds: ['W1'] });
    const cancelled = planGuestCancel(b, NOW);
    h.replace(cancelled);
    h.book({ tableIds: ['W1'] });
    // Restoring finds another free table instead of stacking two parties on W1.
    const restored = planAdminUpdate(h.ctx(), cancelled, { status: 'confirmed' }, NOW);
    expect(restored.tableIds).not.toContain('W1');
    h.replace(restored);
    assertNoDoubleBooking(h.bookings, settings.bufferMinutes);
  });

  it('refuses to put a phone booking on a table that is too small or already taken', () => {
    const h = house();
    h.book({ tableIds: ['D1'], party: 4 });
    const input = { date: FRI, start: t(19), party: 4, tableIds: ['W1'], name: 'Phone', phone: '', email: '', occasion: '' as const, notes: '', source: 'phone' as const, status: 'confirmed' as const };
    expectError(() => planAdminCreate(h.ctx(), input, NOW, ids), 'invalid', 'tableIds');
    expectError(() => planAdminCreate(h.ctx(), { ...input, tableIds: ['D1'] }, NOW, ids), 'unavailable');
    expect(planAdminCreate(h.ctx(), { ...input, tableIds: [] }, NOW, ids).tableIds.length).toBe(1);
  });

  it('rejects opening hours that overlap or end before they start', () => {
    const week = DEFAULT_SETTINGS.week.map((d) => [...d]);
    week[5] = [
      { name: 'Lunch', open: t(11), lastSeating: t(18) },
      { name: 'Dinner', open: t(17), lastSeating: t(21) },
    ];
    expectError(() => validateSettings({ ...DEFAULT_SETTINGS, week }), 'invalid');
    week[5] = [{ name: 'Dinner', open: t(21), lastSeating: t(17) }];
    expectError(() => validateSettings({ ...DEFAULT_SETTINGS, week }), 'invalid');
  });
});

describe('changing opening hours when guests are already booked', () => {
  // Why: closing Dec 24 for a private event, or cutting dinner short, does not cancel the guests who
  // already booked. If staff aren't told who they are, those guests arrive at a closed restaurant.
  it('lists the upcoming bookings that now fall on a closed day or outside the new hours', () => {
    const h = house();
    const late = h.book({ start: t(20, 30) });
    const early = h.book({ start: t(18), tableIds: [] });
    const lunch = h.book({ start: t(12), tableIds: [] });
    const cancelled = { ...h.book({ start: t(20, 30), tableIds: [] }), status: 'cancelled' as const };
    h.replace(cancelled);
    const past = { ...late, id: 'old', date: '2026-11-27' };
    const all = [...h.bookings, past];

    const closedDay = { ...DEFAULT_SETTINGS, closedDates: [FRI] };
    expect(strandedBookings(closedDay, all, NOW).map((x) => x.booking.id).sort()).toEqual([early.id, late.id, lunch.id].sort());

    const shortDinner: Settings = { ...DEFAULT_SETTINGS, week: DEFAULT_SETTINGS.week.map((d) => d.map((sv) => (sv.lastSeating > t(19) ? { ...sv, lastSeating: t(19) } : sv))) };
    const hit = strandedBookings(shortDinner, all, NOW);
    expect(hit.map((x) => x.booking.id)).toEqual([late.id]);
    expect(hit[0].reason).toMatch(/opening hours/);
  });
  it('does not flag bookings in an area closed to online booking, since staff can still seat them there', () => {
    const h = house();
    h.book({ start: t(19), area: 'patio' });
    expect(strandedBookings({ ...DEFAULT_SETTINGS, closedAreas: ['patio'] }, h.bookings, NOW)).toEqual([]);
  });
});

describe('demo data and storage', () => {
  it('generates sample bookings that obey the same rules, whatever day the demo is opened', () => {
    for (const day of [new Date(2026, 10, 30, 10), new Date(2027, 1, 13, 20, 15), new Date(2027, 6, 4, 13)]) {
      const bs = seedBookings(DEFAULT_SETTINGS, FLOOR, day);
      expect(bs.length).toBeGreaterThan(150);
      assertNoDoubleBooking(bs, DEFAULT_SETTINGS.bufferMinutes);
      // Nothing in the future is already "completed".
      expect(bs.some((b) => b.status === 'completed' && new Date(b.date) > day)).toBe(false);
    }
  });

  it('keeps a demo booking across page reloads and finds it by code and email', async () => {
    const mem = new Map<string, string>();
    globalThis.localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) } as Storage;
    globalThis.sessionStorage = globalThis.localStorage;
    const s1 = new LocalStore({ now: () => NOW, latency: 0 });
    const b = await s1.book(guest({ start: t(21), party: 3 }));
    const s2 = new LocalStore({ now: () => NOW, latency: 0 });
    expect((await s2.find(b.code, 'ada@example.com')).id).toBe(b.id);
    // Guests never see who else booked: holds carry no names, phones or emails.
    const holds = await s2.holds(FRI, FRI);
    expect(JSON.stringify(holds)).not.toMatch(/@|Ada|555/);
    await expect(s2.bookings(FRI, FRI)).rejects.toThrow(/sign in/);
  });

  it('writes a calendar file at the booked local time', () => {
    const b = house().book({ start: t(19, 45), party: 4 });
    const ics = bookingIcs(b, NOW);
    expect(ics).toContain('DTSTART:20261204T194500');
    expect(ics).toContain('DTEND:20261204T213000');
    expect(ics).toContain(b.code);
  });
});

describe('booking codes', () => {
  it('come from cryptographic randomness, not Math.random', () => {
    // Why: a code is half of what lets someone open, change or cancel a booking. Math.random can be
    // predicted from a few of its outputs, and booking ids (also random) are public in the availability data.
    const spy = vi.spyOn(Math, 'random');
    const codes = new Set(Array.from({ length: 200 }, () => makeCode()));
    makeId();
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
    expect(codes.size).toBeGreaterThan(195);
    for (const c of codes) expect(c).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
  });
});

describe('the restaurant’s clock, not the computer’s', () => {
  // Hosting servers run on UTC and guests book from other countries. These instants are absolute,
  // so the tests mean the same on any machine.
  const ny: Settings = { ...DEFAULT_SETTINGS, timeZone: 'America/New_York' };
  const taipei: Settings = { ...DEFAULT_SETTINGS, timeZone: 'Asia/Taipei' };
  const friday6pmNY = new Date('2026-12-04T23:00:00Z'); // 18:00 Friday in New York, 23:00 UTC
  const friday8pmTaipei = new Date('2026-12-04T12:00:00Z'); // 20:00 Friday in Taipei, 12:00 UTC

  it('keeps tonight bookable in New York at 6 PM, though it is already 11 PM on the UTC server', () => {
    const slots = daySlots({ settings: ny, floor: FLOOR, holds: [] }, FRI, 2, 'any', friday6pmNY);
    const at = (min: number) => slots.find((s) => s.start === min);
    expect(at(t(18))?.reason).toBe('past');
    expect(at(t(18, 30))?.reason).toBe('soon'); // inside the 60-minute cut-off
    expect(at(t(19))?.available).toBe(true);
    expect(planGuestBooking({ settings: ny, floor: FLOOR, holds: [] }, guest({ start: t(19, 30) }), friday6pmNY, ids).status).toBe('confirmed');
  });

  it('refuses a time that has already passed in Taipei, though it is only noon on the UTC server', () => {
    expectError(() => planGuestBooking({ settings: taipei, floor: FLOOR, holds: [] }, guest({ start: t(19) }), friday8pmTaipei, ids), 'invalid', 'start');
    const h = house(taipei);
    const b = h.book({ start: t(19) }, new Date('2026-12-04T03:00:00Z')); // booked at 11:00 Taipei
    expectError(() => planGuestCancel(b, friday8pmTaipei, 'Asia/Taipei'), 'invalid'); // the dinner has started
  });

  it('gives the table back when a party leaves early, measured on the restaurant’s clock', () => {
    const h = house(taipei);
    const b = h.book({ start: t(19) }, new Date('2026-12-04T03:00:00Z'));
    const seated = planAdminUpdate(h.ctx(), b, { status: 'seated' }, new Date('2026-12-04T11:00:00Z'));
    // Left at 19:45 Taipei after 45 minutes of a 90-minute booking.
    const done = planAdminUpdate(h.ctx(), seated, { status: 'completed' }, new Date('2026-12-04T11:45:00Z'));
    expect(done.duration).toBe(45);
  });

  it('knows which day it is around midnight and across a daylight-saving change', () => {
    expect(clock(new Date('2026-12-05T04:30:00Z'), 'America/New_York')).toEqual({ date: '2026-12-04', minutes: t(23, 30) });
    expect(clock(new Date('2026-12-04T16:30:00Z'), 'Asia/Taipei')).toEqual({ date: '2026-12-05', minutes: t(0, 30) });
    // 8 March 2026: New York moves to summer time at 2 AM, so 12:00 UTC is 8 AM, not 7.
    expect(clock(new Date('2026-03-08T12:00:00Z'), 'America/New_York').minutes).toBe(t(8));
  });
});

describe('reviewer findings, 2026-12-02', () => {
  const walkIn = { party: 2, name: '', phone: '', email: '', occasion: '' as const, notes: '', source: 'walk-in' as const };

  it('undoing "Mark left" gives the table time back, so the table cannot be booked while the party is still there', () => {
    // Why: a waiter taps "Mark left" by mistake and then undoes it; the table must not look free.
    const h = house();
    const at = new Date(2026, 11, 4, 18, 30);
    const sat = planAdminCreate(h.ctx(), { ...walkIn, date: FRI, start: t(18), tableIds: ['W1'], status: 'seated' }, at, ids);
    h.bookings.push(sat);
    const left = planAdminUpdate(h.ctx(), sat, { status: 'completed' }, at);
    h.replace(left);
    const back = planAdminUpdate(h.ctx(), left, { status: 'seated' }, at);
    h.replace(back);
    expect(back.duration).toBe(sat.duration);
    expect(() => planAdminCreate(h.ctx(), { ...walkIn, date: FRI, start: t(18, 45), tableIds: ['W1'], status: 'confirmed' }, at, ids)).toThrow(BookingError);
  });

  it('undoing "Mark left" after someone else took the table says so instead of moving the party on screen', () => {
    // Why: the party is still physically at W1; quietly showing them at W2 blocks W2 for 90 minutes
    // while the real W2 is free, and staff never learn the floor plan is wrong.
    const h = house();
    const at = new Date(2026, 11, 4, 18, 30);
    const sat = planAdminCreate(h.ctx(), { ...walkIn, date: FRI, start: t(18), tableIds: ['W1'], status: 'seated' }, at, ids);
    h.bookings.push(sat);
    const left = planAdminUpdate(h.ctx(), sat, { status: 'completed' }, at);
    h.replace(left);
    h.bookings.push(planAdminCreate(h.ctx(), { ...walkIn, date: FRI, start: t(18, 30), tableIds: ['W1'], status: 'seated' }, at, { id: () => 'b_next', code: () => 'NEXT01' }));
    expectError(() => planAdminUpdate(h.ctx(), left, { status: 'seated' }, at), 'unavailable', 'tableIds');
    expect(() => planAdminUpdate(h.ctx(), left, { status: 'seated' }, at)).toThrow(/W1 is taken.*Change time, guests or table/);
    // The way out the message gives: move them to the table they're really at, then seat them.
    const moved = planAdminUpdate(h.ctx(), left, { tableIds: ['W2'] }, at);
    h.replace(moved);
    const back = planAdminUpdate(h.ctx(), moved, { status: 'seated' }, at);
    expect(back.tableIds).toEqual(['W2']);
  });

  it('choosing Auto for a booking on a big table moves it to the best-fitting free table', () => {
    // Why: staff picked Auto to free the six-top, saw "saved", and the couple stayed on D6.
    const h = house();
    const b = h.book({ party: 2 });
    const onBig = planAdminUpdate(h.ctx(), b, { tableIds: ['D6'] }, NOW);
    h.replace(onBig);
    const auto = planAdminUpdate(h.ctx(), onBig, { tableIds: [] }, NOW);
    expect(auto.tableIds).not.toContain('D6');
    expect(auto.tableIds).toHaveLength(1);
  });

  it('a guest request with tables in the wrong shape is turned away as invalid, not a server error', () => {
    const h = house();
    expectError(() => planGuestBooking(h.ctx(), guest({ tableIds: { length: 1 } as unknown as string[] }), NOW, ids), 'invalid', 'tableIds');
    expectError(() => planGuestBooking(h.ctx(), guest({ tableIds: 'W1' as unknown as string[] }), NOW, ids), 'invalid', 'tableIds');
  });

  it('a late dinner cannot run into a table already booked just after midnight', () => {
    // Why: the check only looked back at the day before, so the second booking of the pair went through.
    const h = house();
    const b = h.book();
    h.replace({ ...b, date: '2026-12-05', start: t(0, 15), tableIds: ['W1'] });
    expect(freeTables(h.ctx(), FRI, t(23, 30), 90).has('W1')).toBe(false);
    expect(freeTables(h.ctx(), FRI, t(19), 90).has('W1')).toBe(true);
  });

  it('a phone booking without an email cannot be looked up with the code alone', () => {
    const b = { ...house().book(), email: '' };
    expect(matchesGuest(b, b.code, '')).toBe(false);
    expect(matchesGuest(b, b.code, '   ')).toBe(false);
  });

  it('a notice longer than what is left of today also applies to tomorrow', () => {
    // Why: "one day's notice" (1440 minutes) let a guest book tomorrow morning at 8 pm the night before.
    const settings = { ...DEFAULT_SETTINGS, leadMinutes: 1440 };
    const h = house(settings);
    const friEvening = new Date(2026, 11, 4, 20, 0);
    expectError(() => h.book({ date: '2026-12-05', start: t(11, 30) }, friEvening), 'invalid', 'start');
    const slot = daySlots(h.ctx(), '2026-12-05', 2, 'any', friEvening).find((s) => s.start === t(11, 30));
    expect(slot?.available).toBe(false);
    // …while a table two days away is fine.
    expect(() => h.book({ date: '2026-12-06', start: t(11, 30) }, friEvening)).not.toThrow();
  });
});

describe('reviewer findings (minor), 2026-12-02', () => {
  it('a party bigger than any table is told to call, even when the online limit is set higher', () => {
    // Why: with the limit at 20 and the biggest group of tables seating 8, a party of 12 saw
    // "that table was just booked by someone else" — they would keep retrying instead of calling.
    const settings = { ...DEFAULT_SETTINGS, maxOnlineParty: 20 };
    const h = house(settings);
    const biggest = Math.max(...FLOOR.tables.map((x) => x.seats), ...FLOOR.joins.map((j) => j.seats));
    expect(onlinePartyLimit(h.ctx())).toBe(biggest);
    expectError(() => h.book({ party: biggest + 1 }), 'invalid', 'party');
    expect(() => h.book({ party: biggest })).not.toThrow();
  });

  it('settings with no table times, or lists that are not lists, are refused instead of saved', () => {
    // Why: saving an empty table-time list made every booking afterwards fail with a server error.
    expectError(() => validateSettings({ ...DEFAULT_SETTINGS, turnTimes: [] }), 'invalid');
    expectError(() => validateSettings({ ...DEFAULT_SETTINGS, turnTimes: [null as never] }), 'invalid');
    expectError(() => validateSettings({ ...DEFAULT_SETTINGS, closedDates: 'x' as never }), 'invalid');
    expectError(() => validateSettings({ ...DEFAULT_SETTINGS, closedAreas: 'x' as never }), 'invalid');
    expectError(() => validateSettings({ ...DEFAULT_SETTINGS, week: [[], [], [], [], [], [], [null as never]] }), 'invalid');
    expect(validateSettings(DEFAULT_SETTINGS).turnTimes.length).toBe(DEFAULT_SETTINGS.turnTimes.length);
  });

  it('staff cannot move a booking to a time or party size that does not exist', () => {
    // Why: start 5000 or party 2.5 was saved as is, and the booking then broke the timeline.
    const h = house();
    const b = h.book();
    for (const start of [5000, -300, '19:00' as never, 19.5 * 60 + 0.5]) expectError(() => planAdminUpdate(h.ctx(), b, { start }, NOW), 'invalid', 'start');
    expectError(() => planAdminUpdate(h.ctx(), b, { party: 2.5 }, NOW), 'invalid', 'party');
    expectError(() => planAdminUpdate(h.ctx(), b, { tableIds: 'W1' as never }, NOW), 'invalid', 'tableIds');
    expect(planAdminUpdate(h.ctx(), b, { start: t(20) }, NOW).start).toBe(t(20));
  });
});

describe('staff notes in the browser demo', () => {
  it('looking up a booking as the guest leaves the staff notes out; staff still see them', async () => {
    // Why: in the demo the guest page and the staff screen share one store, so the filter must be in the store.
    const store = new LocalStore({ now: () => NOW, latency: 0 });
    const made = await store.book(guest());
    await store.login('demo');
    await store.update(made.id, { staffNotes: 'Complained last time' });
    expect((await store.find(made.code, 'ada@example.com')).staffNotes).toBe('');
    expect((await store.bookings(FRI, FRI)).find((b) => b.id === made.id)?.staffNotes).toBe('Complained last time');
  });
});

