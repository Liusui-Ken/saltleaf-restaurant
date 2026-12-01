// Dates are plain local "YYYY-MM-DD" strings and times are minutes after midnight in the restaurant's
// own time zone, so a booking never shifts when it is viewed from somewhere else.

const pad = (n: number) => String(n).padStart(2, '0');

export function dateKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function parseDate(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function isDateKey(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  return dateKey(parseDate(s)) === s;
}

export function addDays(key: string, days: number): string {
  const d = parseDate(key);
  d.setDate(d.getDate() + days);
  return dateKey(d);
}

/** Whole days from a to b (b - a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((parseDate(b).getTime() - parseDate(a).getTime()) / 86_400_000);
}

export function weekday(key: string): number {
  return parseDate(key).getDay();
}

export function minutesOf(d: Date): number {
  return d.getHours() * 60 + d.getMinutes();
}

const clocks = new Map<string, Intl.DateTimeFormat>();

/**
 * The restaurant's own date and time of day at the instant `now`. Every "is it too late to book
 * tonight?" check goes through here, because the computer asking is often somewhere else: a
 * hosting server runs on UTC, and a tourist books from home. Without a zone (the browser demo)
 * it is this computer's clock.
 */
export function clock(now: Date, timeZone?: string): { date: string; minutes: number } {
  if (!timeZone) return { date: dateKey(now), minutes: minutesOf(now) };
  let f = clocks.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    clocks.set(timeZone, f);
  }
  const p = Object.fromEntries(f.formatToParts(now).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: (Number(p.hour) % 24) * 60 + Number(p.minute) };
}

export function isTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function fmtTime(min: number): string {
  const h = Math.floor(min / 60) % 24;
  const m = min % 60;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`;
}

/** "18:30" style, for inputs. */
export function hhmm(min: number): string {
  return `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
}

export function parseHhmm(s: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (h > 23 || mi > 59) return null;
  return h * 60 + mi;
}

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const dayName = (i: number, long = false) => (long ? DAY_LONG[i] : DAY[i]);

export function fmtDate(key: string, opts: { weekday?: boolean; year?: boolean } = {}): string {
  const d = parseDate(key);
  const wd = opts.weekday === false ? '' : `${DAY[d.getDay()]}, `;
  const yr = opts.year ? `, ${d.getFullYear()}` : '';
  return `${wd}${MON[d.getMonth()]} ${d.getDate()}${yr}`;
}

export function fmtMonth(year: number, month: number): string {
  return `${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][month]} ${year}`;
}
