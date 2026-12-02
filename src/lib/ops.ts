// Everything that creates or changes a booking goes through here, in the browser demo and on the
// server alike, so the rules (and their error messages) are defined exactly once.
import { bestOption, dateState, freeTables, onlinePartyLimit, options, slotStarts, turnTime, type Ctx } from './engine.ts';
import { clock, daysBetween, isDateKey } from './time.ts';
import {
  ACTIVE,
  AREAS,
  BookingError,
  type AdminInput,
  type AdminPatch,
  type Booking,
  type GuestInput,
  type Hold,
  type Occasion,
  type Settings,
  type Status,
} from './types.ts';

const OCCASIONS: Occasion[] = ['', 'birthday', 'anniversary', 'business', 'date'];
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I to misread over the phone

/**
 * Cryptographic randomness (browser and Node alike). Math.random can be predicted from a handful of
 * its outputs, and booking ids are visible to anyone through the availability data.
 */
export const secureRandom = (): number => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;

export function makeCode(rand: () => number = secureRandom): string {
  let s = '';
  for (let i = 0; i < 6; i++) s += CODE_CHARS[Math.floor(rand() * CODE_CHARS.length)];
  return s;
}

export function makeId(rand: () => number = secureRandom): string {
  return 'b_' + Math.floor(rand() * 2 ** 48).toString(36).padStart(10, '0');
}

export const holdsOf = (bs: Booking[]): Hold[] =>
  bs.map(({ id, date, start, duration, tableIds, status }) => ({ id, date, start, duration, tableIds, status }));

const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

export function normalizePhone(p: string): string {
  return p.replace(/[^\d+]/g, '');
}

function checkContact(name: string, phone: string, email: string, required: boolean) {
  if (name.length < 2) throw new BookingError('invalid', 'Please enter the name for the booking.', 'name');
  if (required || phone) {
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15) throw new BookingError('invalid', 'Please enter a valid phone number.', 'phone');
  }
  if (required || email) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new BookingError('invalid', 'Please enter a valid email address.', 'email');
  }
}

/** Date, time and party size checks that apply to anything a guest books or moves online. */
function checkGuestSlot(ctx: Ctx, date: string, start: number, party: number, now: Date) {
  const s = ctx.settings;
  if (!Number.isInteger(party) || party < 1) throw new BookingError('invalid', 'Choose how many guests.', 'party');
  const limit = onlinePartyLimit(ctx);
  if (party > limit) {
    throw new BookingError('invalid', `For ${limit + 1} or more guests please call us, so we can set up the room.`, 'party');
  }
  const st = dateState(s, date, now);
  if (st === 'past') throw new BookingError('invalid', 'That date has passed.', 'date');
  if (st === 'too-far') throw new BookingError('invalid', `We take bookings up to ${s.bookingWindowDays} days ahead.`, 'date');
  if (st === 'closed') throw new BookingError('invalid', 'We are closed that day.', 'date');
  if (!slotStarts(s, date).some((x) => x.start === start)) throw new BookingError('invalid', 'That is not one of our booking times.', 'start');
  const here = clock(now, s.timeZone);
  // Minutes from now to the table time, across days: a notice longer than what's left of today
  // (one day's notice) also applies to tomorrow's early tables.
  if (daysBetween(here.date, date) * 1440 + start < here.minutes + s.leadMinutes) {
    throw new BookingError('invalid', `Online bookings close ${s.leadMinutes} minutes before the table time. Please call us.`, 'start');
  }
}

const taken = () => new BookingError('unavailable', 'Sorry, that table was just booked by someone else. Please pick another time or table.');

export function planGuestBooking(ctx: Ctx, input: GuestInput, now: Date, ids = { id: makeId, code: makeCode }): Booking {
  const name = clean(input.name, 80);
  const phone = clean(input.phone, 30);
  const email = clean(input.email, 120).toLowerCase();
  checkContact(name, phone, email, true);
  checkGuestSlot(ctx, input.date, input.start, input.party, now);
  const area = input.area === 'any' || AREAS.includes(input.area) ? input.area : 'any';
  if (area !== 'any' && ctx.settings.closedAreas.includes(area)) throw new BookingError('invalid', 'That area is closed for now.', 'area');

  if (input.tableIds != null && (!Array.isArray(input.tableIds) || !input.tableIds.every((t) => typeof t === 'string'))) {
    throw new BookingError('invalid', 'Pick a table from the list.', 'tableIds');
  }
  let tableIds: string[];
  if (input.tableIds?.length) {
    const opt = options(ctx, input.date, input.start, input.party).find((o) => sameSet(o.tableIds, input.tableIds));
    if (!opt) throw taken();
    tableIds = opt.tableIds;
  } else {
    const opt = bestOption(ctx, input.date, input.start, input.party, area);
    if (!opt) throw taken();
    tableIds = opt.tableIds;
  }
  const at = now.toISOString();
  return {
    id: ids.id(),
    code: ids.code(),
    date: input.date,
    start: input.start,
    duration: turnTime(ctx.settings, input.party),
    party: input.party,
    tableIds,
    name,
    phone,
    email,
    occasion: OCCASIONS.includes(input.occasion) ? input.occasion : '',
    notes: clean(input.notes, 500),
    staffNotes: '',
    source: 'online',
    status: 'confirmed',
    createdAt: at,
    updatedAt: at,
  };
}

/** A guest can find their own booking only with both the code and the email it was made with. */
export function matchesGuest(b: Booking, code: string, email: string): boolean {
  // A phone booking with no email must not be found with the code alone.
  const e = email.trim().toLowerCase();
  return e !== '' && b.code === code.trim().toUpperCase() && b.email === e;
}

/** Not yet started, by the restaurant's clock. */
export function notStarted(b: Booking, now: Date, timeZone?: string): boolean {
  const here = clock(now, timeZone);
  return b.date > here.date || (b.date === here.date && b.start > here.minutes);
}

function guestEditable(b: Booking, now: Date, timeZone?: string) {
  if (b.status !== 'confirmed') throw new BookingError('invalid', 'This booking can no longer be changed online.');
  if (!notStarted(b, now, timeZone)) {
    throw new BookingError('invalid', 'This booking has already started.');
  }
}

/** A booking as its guest may see it: everything about their own booking except the staff's notes. */
export const forGuest = (b: Booking): Booking => ({ ...b, staffNotes: '' });

export function planGuestCancel(b: Booking, now: Date, timeZone?: string): Booking {
  guestEditable(b, now, timeZone);
  return { ...b, status: 'cancelled', updatedAt: now.toISOString() };
}

export function planGuestChange(ctx: Ctx, b: Booking, change: { date: string; start: number; party: number }, now: Date): Booking {
  guestEditable(b, now, ctx.settings.timeZone);
  checkGuestSlot(ctx, change.date, change.start, change.party, now);
  const opts = options(ctx, change.date, change.start, change.party, { ignoreId: b.id });
  // Keep the guest's table if it still works; otherwise the best table, preferring the same area.
  const area = ctx.floor.tables.find((t) => t.id === b.tableIds[0])?.area;
  const opt = opts.find((o) => sameSet(o.tableIds, b.tableIds)) ?? opts.find((o) => o.area === area) ?? opts[0];
  if (!opt) throw new BookingError('unavailable', 'Sorry, nothing is free for that time. Your booking has not been changed.');
  return {
    ...b,
    date: change.date,
    start: change.start,
    party: change.party,
    duration: turnTime(ctx.settings, change.party),
    tableIds: opt.tableIds,
    updatedAt: now.toISOString(),
  };
}

// ---------------- staff ----------------

/** Status changes staff can make, including undoing a mis-tap. */
const NEXT: Record<Status, Status[]> = {
  confirmed: ['seated', 'no-show', 'cancelled'],
  seated: ['completed', 'confirmed'],
  completed: ['seated'],
  'no-show': ['confirmed'],
  cancelled: ['confirmed'],
};
/** The status buttons to show staff for a booking right now. */
export const nextStatuses = (b: Booking, now: Date, timeZone?: string) =>
  NEXT[b.status].filter((s) => b.date <= clock(now, timeZone).date || !['seated', 'completed', 'no-show'].includes(s));

function staffTables(ctx: Ctx, date: string, start: number, party: number, duration: number, tableIds: string[], ignoreId?: string): string[] {
  if (!Array.isArray(tableIds) || !tableIds.every((t) => typeof t === 'string')) throw new BookingError('invalid', 'Pick tables from the list.', 'tableIds');
  if (!tableIds.length) {
    const opt = bestOption(ctx, date, start, party, 'any', { admin: true, ignoreId });
    if (!opt) throw new BookingError('unavailable', 'No table is free for that party at that time.');
    return opt.tableIds;
  }
  const unknown = tableIds.find((id) => !ctx.floor.tables.some((t) => t.id === id));
  if (unknown) throw new BookingError('invalid', `There is no table ${unknown}.`, 'tableIds');
  const seats = ctx.floor.tables.filter((t) => tableIds.includes(t.id)).reduce((n, t) => n + t.seats, 0);
  if (seats < party) throw new BookingError('invalid', `Those tables seat ${seats}, not ${party}.`, 'tableIds');
  const free = freeTables(ctx, date, start, duration, ignoreId);
  const busy = tableIds.find((id) => !free.has(id));
  if (busy) throw new BookingError('unavailable', `Table ${busy} is taken at that time.`, 'tableIds');
  return tableIds;
}

export function planAdminCreate(ctx: Ctx, input: AdminInput, now: Date, ids = { id: makeId, code: makeCode }): Booking {
  const name = clean(input.name, 80) || (input.source === 'walk-in' ? 'Walk-in' : '');
  const phone = clean(input.phone, 30);
  const email = clean(input.email, 120).toLowerCase();
  checkContact(name, phone, email, false);
  if (!isDateKey(input.date)) throw new BookingError('invalid', 'Pick a date.', 'date');
  if (!Number.isInteger(input.start) || input.start < 0 || input.start >= 1440) throw new BookingError('invalid', 'Pick a time.', 'start');
  if (!Number.isInteger(input.party) || input.party < 1 || input.party > 30) throw new BookingError('invalid', 'Party size must be 1 to 30.', 'party');
  const tableIds = staffTables(ctx, input.date, input.start, input.party, turnTime(ctx.settings, input.party), input.tableIds ?? []);
  const at = now.toISOString();
  return {
    id: ids.id(),
    code: ids.code(),
    date: input.date,
    start: input.start,
    duration: turnTime(ctx.settings, input.party),
    party: input.party,
    tableIds,
    name,
    phone,
    email,
    occasion: OCCASIONS.includes(input.occasion) ? input.occasion : '',
    notes: clean(input.notes, 500),
    staffNotes: clean(input.staffNotes, 500),
    source: input.source === 'walk-in' || input.source === 'phone' ? input.source : 'phone',
    status: input.status === 'seated' ? 'seated' : 'confirmed',
    createdAt: at,
    updatedAt: at,
  };
}

export function planAdminUpdate(ctx: Ctx, b: Booking, patch: AdminPatch, now: Date): Booking {
  const next: Booking = { ...b, updatedAt: now.toISOString() };
  if (patch.name !== undefined) next.name = clean(patch.name, 80);
  if (patch.phone !== undefined) next.phone = clean(patch.phone, 30);
  if (patch.email !== undefined) next.email = clean(patch.email, 120).toLowerCase();
  if (patch.notes !== undefined) next.notes = clean(patch.notes, 500);
  if (patch.staffNotes !== undefined) next.staffNotes = clean(patch.staffNotes, 500);
  if (patch.occasion !== undefined && OCCASIONS.includes(patch.occasion)) next.occasion = patch.occasion;
  if (patch.name !== undefined || patch.phone !== undefined || patch.email !== undefined) checkContact(next.name, next.phone, next.email, false);

  if (patch.status !== undefined && patch.status !== b.status) {
    if (!NEXT[b.status].includes(patch.status)) throw new BookingError('invalid', `A ${b.status} booking can't be marked ${patch.status}.`, 'status');
    const here = clock(now, ctx.settings.timeZone);
    if (['seated', 'completed', 'no-show'].includes(patch.status) && b.date > here.date) {
      throw new BookingError('invalid', 'Guests can only be seated or marked on the day of the booking.', 'status');
    }
    next.status = patch.status;
    // Finishing early hands the table back straight away, so walk-ins can use it.
    if (patch.status === 'completed' && b.date === here.date) {
      const sat = here.minutes - b.start;
      if (sat > 0 && sat < b.duration) next.duration = Math.max(ctx.settings.slotMinutes, Math.ceil(sat / 5) * 5);
    }
    // Undoing "Mark left" (the party is still at the table) gives the full table time back;
    // otherwise the table looks free while they sit there and can be booked again.
    if (b.status === 'completed' && patch.status === 'seated') next.duration = Math.max(b.duration, turnTime(ctx.settings, b.party));
  }

  const moved =
    (patch.date !== undefined && patch.date !== b.date) ||
    (patch.start !== undefined && patch.start !== b.start) ||
    (patch.party !== undefined && patch.party !== b.party) ||
    (patch.tableIds !== undefined && (!Array.isArray(patch.tableIds) || !sameSet(patch.tableIds, b.tableIds)));
  const reactivated = !ACTIVE.includes(b.status) && ACTIVE.includes(next.status);
  if (moved || reactivated) {
    next.date = patch.date ?? b.date;
    next.start = patch.start ?? b.start;
    next.party = patch.party ?? b.party;
    if (!isDateKey(next.date)) throw new BookingError('invalid', 'Pick a date.', 'date');
    if (!Number.isInteger(next.start) || next.start < 0 || next.start >= 1440) throw new BookingError('invalid', 'Pick a time.', 'start');
    if (!Number.isInteger(next.party) || next.party < 1 || next.party > 30) throw new BookingError('invalid', 'Party size must be 1 to 30.', 'party');
    if (patch.party !== undefined && patch.party !== b.party) next.duration = turnTime(ctx.settings, next.party);
    // Moving keeps the same tables unless staff picked others; if they no longer fit, pick new ones.
    const wanted = patch.tableIds ?? b.tableIds;
    try {
      next.tableIds = staffTables(ctx, next.date, next.start, next.party, next.duration, wanted, b.id);
    } catch (e) {
      if (patch.tableIds !== undefined) throw e;
      // Undoing "Mark left" puts the party back where they are sitting. If someone else has that
      // table now, say so: moving them on screen without a word puts the floor plan out of step.
      // (A restored reservation is for a time, not a table, so it may go to another free one.)
      if (!moved && next.status === 'seated' && e instanceof BookingError) {
        throw new BookingError(e.code, `${e.message} Pick another table with “Change time, guests or table” first, then seat them.`, 'tableIds');
      }
      next.tableIds = staffTables(ctx, next.date, next.start, next.party, next.duration, [], b.id);
    }
  }
  return next;
}

export function validateSettings(s: Settings): Settings {
  const num = (v: unknown, lo: number, hi: number, label: string) => {
    if (typeof v !== 'number' || !Number.isInteger(v) || v < lo || v > hi) throw new BookingError('invalid', `${label} must be between ${lo} and ${hi}.`);
    return v;
  };
  const list = <T,>(v: T[], label: string): T[] => {
    if (!Array.isArray(v)) throw new BookingError('invalid', `${label} must be a list.`);
    return v;
  };
  const obj = <T,>(v: T, label: string): T => {
    if (!v || typeof v !== 'object') throw new BookingError('invalid', `${label} is missing.`);
    return v;
  };
  if (!Array.isArray(s.week) || s.week.length !== 7) throw new BookingError('invalid', 'Opening hours need all seven days.');
  const week = s.week.map((day) =>
    list(day, 'Opening hours').map((raw) => {
      const sv = obj(raw, 'A service');
      const open = num(sv.open, 0, 1439, 'Opening time');
      const last = num(sv.lastSeating, 0, 1439, 'Last seating');
      if (last < open) throw new BookingError('invalid', `${sv.name || 'A service'}: last seating is before opening.`);
      return { name: clean(sv.name, 30) || 'Service', open, lastSeating: last };
    }),
  );
  for (const day of week) {
    const sorted = [...day].sort((a, b) => a.open - b.open);
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].open <= sorted[i - 1].lastSeating) throw new BookingError('invalid', 'Two services on the same day overlap.');
    }
  }
  const slot = num(s.slotMinutes, 5, 60, 'Slot length');
  // Every booking looks up how long its party keeps the table; with no table times nothing can be booked.
  if (!list(s.turnTimes, 'Table times').length) throw new BookingError('invalid', 'Keep at least one table time.');
  return {
    week: week.map((d) => [...d].sort((a, b) => a.open - b.open)),
    closedDates: [...new Set(list(s.closedDates, 'Closed dates').filter(isDateKey))].sort(),
    closedAreas: list(s.closedAreas, 'Closed areas').filter((a) => AREAS.includes(a)),
    slotMinutes: slot,
    bufferMinutes: num(s.bufferMinutes, 0, 60, 'Buffer'),
    turnTimes: list(s.turnTimes, 'Table times').map((raw) => {
      const t = obj(raw, 'A table time');
      return { upTo: num(t.upTo, 1, 99, 'Party size'), minutes: num(t.minutes, 30, 300, 'Turn time') };
    }),
    maxOnlineParty: num(s.maxOnlineParty, 1, 20, 'Largest online party'),
    leadMinutes: num(s.leadMinutes, 0, 1440, 'Booking cut-off'),
    bookingWindowDays: num(s.bookingWindowDays, 1, 365, 'Booking window'),
  };
}
