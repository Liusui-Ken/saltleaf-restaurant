// Believable demo bookings for the two weeks either side of "today", placed with the real engine so
// the demo data obeys the same rules as anything booked through the site.
import { bestOption, slotStarts, turnTime, type Ctx } from './engine.ts';
import { holdsOf, makeCode, makeId } from './ops.ts';
import { addDays, dateKey, minutesOf, weekday } from './time.ts';
import type { Booking, Floor, Occasion, Settings, Source, Status } from './types.ts';

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FIRST = ['Olivia', 'Liam', 'Mei', 'Noah', 'Ava', 'Ethan', 'Sofia', 'Lucas', 'Hana', 'Mateo', 'Chloe', 'James', 'Yuki', 'Amir', 'Grace', 'Daniel', 'Priya', 'Leo', 'Isla', 'Marcus', 'Elena', 'Kai', 'Zoe', 'Ryan', 'Nora', 'Wei', 'Clara', 'Omar', 'Lily', 'Jonah'];
const LAST = ['Chen', 'Garcia', 'Smith', 'Nguyen', 'Patel', 'Kim', 'Rossi', 'Müller', 'Lin', 'Okafor', 'Silva', 'Brown', 'Tanaka', 'Cohen', 'Walker', 'Huang', 'Martin', 'Lopez', 'Wang', 'Novak'];
const NOTES = ['', '', '', '', '', 'Window seat if possible', 'One vegetarian', 'Nut allergy', 'High chair please', 'Celebrating a promotion', 'Gluten free', 'Running 10 min late maybe', 'Quiet table please'];
const STAFF_NOTES = ['', '', '', '', '', '', '', '', 'Regular, likes W2', 'VIP, comp dessert', 'Asked for the bill quickly last time', 'Confirmed by phone'];
const OCC: Occasion[] = ['', '', '', '', '', '', 'birthday', 'anniversary', 'business', 'date'];

/** Busier on weekends and at 7 pm. */
function demand(day: number, start: number): number {
  const base = day === 5 || day === 6 ? 1 : day === 0 ? 0.75 : 0.55;
  const peak = start < 15 * 60 ? Math.exp(-(((start - 12.5 * 60) / 50) ** 2)) : Math.exp(-(((start - 19 * 60) / 70) ** 2));
  return base * (0.25 + 0.75 * peak);
}

export function seedBookings(settings: Settings, floor: Floor, now: Date, seed = 7): Booking[] {
  const r = rng(seed);
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const today = dateKey(now);
  const nowMin = minutesOf(now);
  const out: Booking[] = [];
  const ctx: Ctx = { settings, floor, holds: [] };

  for (let off = -14; off <= 14; off++) {
    const date = addDays(today, off);
    const day = weekday(date);
    for (const { start } of slotStarts(settings, date)) {
      // Fewer bookings the further out a date is, like a real book filling up.
      const lead = off <= 0 ? 1 : off <= 3 ? 0.85 : off <= 7 ? 0.6 : 0.35;
      const tries = Math.round(demand(day, start) * lead * 4.2 + r() * 0.6);
      for (let k = 0; k < tries; k++) {
        const party = pick([2, 2, 2, 2, 3, 4, 4, 4, 2, 5, 6, 1, 2, 4, 8]);
        ctx.holds = holdsOf(out);
        const opt = bestOption(ctx, date, start, party, 'any');
        if (!opt) continue;
        const duration = turnTime(settings, party);
        let status: Status = 'confirmed';
        const past = off < 0 || (off === 0 && start + duration <= nowMin);
        const started = off === 0 && start <= nowMin && !past;
        const x = r();
        if (past) status = x < 0.05 ? 'no-show' : x < 0.1 ? 'cancelled' : 'completed';
        else if (started) status = x < 0.08 ? 'no-show' : 'seated';
        else if (x < 0.06) status = 'cancelled';
        const first = pick(FIRST);
        const last = pick(LAST);
        const source: Source = r() < 0.72 ? 'online' : 'phone';
        const created = new Date(now.getTime() - (Math.max(0, -off) + 1 + r() * 10) * 86_400_000);
        if (created > now) created.setTime(now.getTime() - 3_600_000);
        out.push({
          id: makeId(r),
          code: makeCode(r),
          date,
          start,
          duration,
          party,
          tableIds: opt.tableIds,
          name: `${first} ${last}`,
          phone: `(555) 01${Math.floor(r() * 10)}-${String(Math.floor(r() * 10000)).padStart(4, '0')}`,
          email: `${first}.${last}`.toLowerCase().replace(/[^a-z.]/g, '') + '@example.com',
          occasion: pick(OCC),
          notes: pick(NOTES),
          // Picked by position, not from the random stream, so every other sample detail stays the same.
          staffNotes: STAFF_NOTES[out.length % STAFF_NOTES.length],
          source,
          status,
          createdAt: created.toISOString(),
          updatedAt: created.toISOString(),
        });
      }
    }
  }
  return out;
}
