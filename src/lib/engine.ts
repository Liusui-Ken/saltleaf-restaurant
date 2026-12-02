// Availability rules. Pure functions of (settings, floor, current holds, now): the browser uses
// them to draw the booking screens and the server re-runs the same checks before saving anything.
import { addDays, clock, daysBetween, isDateKey, weekday } from './time.ts';
import { ACTIVE, type Area, type Booking, type Floor, type Hold, type Service, type Settings, type Table } from './types.ts';

export interface Ctx {
  settings: Settings;
  floor: Floor;
  holds: Hold[];
}

export interface Option {
  tableIds: string[];
  seats: number;
  area: Area;
}

export interface Slot {
  start: number;
  service: string;
  available: boolean;
  /** Why it can't be booked: already started, too soon, or every fitting table is taken. */
  reason?: 'past' | 'soon' | 'full';
}

export function turnTime(s: Settings, party: number): number {
  const sorted = [...s.turnTimes].sort((a, b) => a.upTo - b.upTo);
  return (sorted.find((t) => party <= t.upTo) ?? sorted[sorted.length - 1]).minutes;
}

export function servicesOn(s: Settings, date: string): Service[] {
  if (s.closedDates.includes(date)) return [];
  return s.week[weekday(date)] ?? [];
}

export function slotStarts(s: Settings, date: string): { start: number; service: string }[] {
  const out: { start: number; service: string }[] = [];
  for (const sv of servicesOn(s, date)) {
    for (let m = sv.open; m <= sv.lastSeating; m += s.slotMinutes) out.push({ start: m, service: sv.name });
  }
  return out;
}

/** Is this day open for online booking at all, given today's date and the booking window? */
export function dateState(s: Settings, date: string, now: Date): 'ok' | 'past' | 'closed' | 'too-far' {
  if (!isDateKey(date)) return 'closed';
  const ahead = daysBetween(clock(now, s.timeZone).date, date);
  if (ahead < 0) return 'past';
  if (ahead > s.bookingWindowDays) return 'too-far';
  return servicesOn(s, date).length ? 'ok' : 'closed';
}

const overlaps = (aStart: number, aEnd: number, bStart: number, bEnd: number) => aStart < bEnd && bStart < aEnd;

/**
 * Tables free for [start, start + duration) on a date. A held table also stays blocked for the
 * cleaning buffer after its party, and a new party needs the buffer before the next one arrives.
 */
export function freeTables(ctx: Ctx, date: string, start: number, duration: number, ignoreId?: string): Set<string> {
  const free = new Set(ctx.floor.tables.map((t) => t.id));
  const buf = ctx.settings.bufferMinutes;
  for (const h of ctx.holds) {
    if (h.date !== date || h.id === ignoreId || !ACTIVE.includes(h.status)) continue;
    if (overlaps(start, start + duration + buf, h.start, h.start + h.duration + buf)) {
      for (const id of h.tableIds) free.delete(id);
    }
  }
  // A late dinner that runs past midnight would block the first slots of the next day.
  const prev = addDays(date, -1);
  for (const h of ctx.holds) {
    if (h.date !== prev || h.id === ignoreId || !ACTIVE.includes(h.status)) continue;
    const end = h.start + h.duration + buf - 1440;
    if (end > start) for (const id of h.tableIds) free.delete(id);
  }
  // …and a late dinner tonight must not run into a table booked just after midnight.
  const next = addDays(date, 1);
  for (const h of ctx.holds) {
    if (h.date !== next || h.id === ignoreId || !ACTIVE.includes(h.status)) continue;
    if (overlaps(start, start + duration + buf, h.start + 1440, h.start + 1440 + h.duration + buf)) {
      for (const id of h.tableIds) free.delete(id);
    }
  }
  return free;
}

/**
 * Every table, or pushed-together group, that can take this party at this time; smallest first so
 * a couple never ends up on a six-top while two-tops are free. `admin` lets staff seat a small
 * party at a big table (walk-ins on a quiet night) and seat closed areas.
 */
export function options(
  ctx: Ctx,
  date: string,
  start: number,
  party: number,
  opts: { ignoreId?: string; admin?: boolean } = {},
): Option[] {
  const duration = turnTime(ctx.settings, party);
  const free = freeTables(ctx, date, start, duration, opts.ignoreId);
  const closed = opts.admin ? [] : ctx.settings.closedAreas;
  const fits = (seats: number, min: number) => party <= seats && (opts.admin || party >= min);
  const byId = new Map(ctx.floor.tables.map((t) => [t.id, t]));
  const out: Option[] = [];
  for (const t of ctx.floor.tables) {
    if (free.has(t.id) && !closed.includes(t.area) && fits(t.seats, t.minSeats)) {
      out.push({ tableIds: [t.id], seats: t.seats, area: t.area });
    }
  }
  for (const j of ctx.floor.joins) {
    const ts = j.tables.map((id) => byId.get(id)).filter((t): t is Table => !!t);
    if (ts.length !== j.tables.length) continue;
    if (ts.every((t) => free.has(t.id) && !closed.includes(t.area)) && fits(j.seats, j.minSeats)) {
      out.push({ tableIds: [...j.tables], seats: j.seats, area: ts[0].area });
    }
  }
  return out.sort((a, b) => a.seats - b.seats || a.tableIds.length - b.tableIds.length);
}

/**
 * The largest party guests can book online: the setting, but never more than the biggest open table
 * or pushed-together group, so a party nothing can seat is told to call rather than "fully booked".
 */
export function onlinePartyLimit(ctx: Ctx): number {
  const open = (id: string) => {
    const t = ctx.floor.tables.find((x) => x.id === id);
    return !!t && !ctx.settings.closedAreas.includes(t.area);
  };
  const seats = [...ctx.floor.tables.filter((t) => open(t.id)).map((t) => t.seats), ...ctx.floor.joins.filter((j) => j.tables.every(open)).map((j) => j.seats)];
  return Math.min(ctx.settings.maxOnlineParty, Math.max(0, ...seats));
}

export function bestOption(
  ctx: Ctx,
  date: string,
  start: number,
  party: number,
  area: Area | 'any',
  opts: { ignoreId?: string; admin?: boolean } = {},
): Option | null {
  return options(ctx, date, start, party, opts).find((o) => area === 'any' || o.area === area) ?? null;
}

/** The time slots of a day for a party, each marked bookable or not, as a guest would see them. */
export function daySlots(ctx: Ctx, date: string, party: number, area: Area | 'any', now: Date, ignoreId?: string): Slot[] {
  const state = dateState(ctx.settings, date, now);
  if (state === 'closed' || state === 'too-far') return [];
  const here = clock(now, ctx.settings.timeZone);
  const today = date === here.date;
  const nowMin = here.minutes;
  return slotStarts(ctx.settings, date).map(({ start, service }) => {
    if (state === 'past' || (today && start <= nowMin)) return { start, service, available: false, reason: 'past' };
    // The notice can reach into tomorrow (one day's notice = 1440 minutes), so count from now across days.
    if (daysBetween(here.date, date) * 1440 + start < nowMin + ctx.settings.leadMinutes) return { start, service, available: false, reason: 'soon' };
    const ok = !!bestOption(ctx, date, start, party, area, { ignoreId });
    return ok ? { start, service, available: true } : { start, service, available: false, reason: 'full' };
  });
}

/** When the asked-for day is full, the next few days that still have a slot for this party. */
export function nextOpenDays(ctx: Ctx, from: string, party: number, area: Area | 'any', now: Date, count = 3): string[] {
  const out: string[] = [];
  for (let i = 1; i <= ctx.settings.bookingWindowDays && out.length < count; i++) {
    const d = addDays(from, i);
    if (dateState(ctx.settings, d, now) === 'too-far') break;
    if (daySlots(ctx, d, party, area, now).some((s) => s.available)) out.push(d);
  }
  return out;
}

/** Share of the day's seat-minutes that are booked, used for the "filling fast" hint and the admin. */
export function dayLoad(ctx: Ctx, date: string): number {
  const svs = servicesOn(ctx.settings, date);
  if (!svs.length) return 0;
  const seats = ctx.floor.tables.reduce((n, t) => n + t.seats, 0);
  const minutes = svs.reduce((n, s) => n + (s.lastSeating - s.open + 90), 0);
  const seatsById = new Map(ctx.floor.tables.map((t) => [t.id, t.seats]));
  let used = 0;
  for (const h of ctx.holds) {
    if (h.date !== date || !ACTIVE.includes(h.status)) continue;
    used += h.tableIds.reduce((n, id) => n + (seatsById.get(id) ?? 0), 0) * h.duration;
  }
  return Math.min(1, used / (seats * minutes));
}

/**
 * Upcoming bookings that new settings would leave stranded: on a day now closed, or at a time no
 * longer inside opening hours. Saving settings never cancels anyone, so staff must contact them.
 * Closing an area is not listed: it only stops online booking there, staff can still seat people.
 */
export function strandedBookings(s: Settings, bookings: Booking[], now: Date): { booking: Booking; reason: string }[] {
  const today = clock(now, s.timeZone).date;
  const out: { booking: Booking; reason: string }[] = [];
  for (const b of bookings) {
    if (!ACTIVE.includes(b.status) || b.date < today) continue;
    const svs = servicesOn(s, b.date);
    if (!svs.length) out.push({ booking: b, reason: 'The restaurant is now closed that day.' });
    else if (!svs.some((sv) => b.start >= sv.open && b.start <= sv.lastSeating)) out.push({ booking: b, reason: 'The time is now outside the opening hours.' });
  }
  return out.sort((a, b) => a.booking.date.localeCompare(b.booking.date) || a.booking.start - b.booking.start);
}
