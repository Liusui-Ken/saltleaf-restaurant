// "Add to calendar" file. Floating local time (no Z / TZID) so the event shows at the table time
// the restaurant wrote down, whatever time zone the guest's calendar is set to.
import { RESTAURANT } from './config.ts';
import type { Booking } from './types.ts';

const pad = (n: number) => String(n).padStart(2, '0');

function stamp(date: string, minutes: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(y, m - 1, d, 0, minutes);
  return `${t.getFullYear()}${pad(t.getMonth() + 1)}${pad(t.getDate())}T${pad(t.getHours())}${pad(t.getMinutes())}00`;
}

const esc = (s: string) => s.replace(/[\\;,]/g, (c) => '\\' + c).replace(/\n/g, '\\n');

export function bookingIcs(b: Booking, now = new Date()): string {
  const utc = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Saltleaf//Reservations//EN',
    'BEGIN:VEVENT',
    `UID:${b.id}@saltleaf.example`,
    `DTSTAMP:${utc}`,
    `DTSTART:${stamp(b.date, b.start)}`,
    `DTEND:${stamp(b.date, b.start + b.duration)}`,
    `SUMMARY:${esc(`Table at ${RESTAURANT.name} (${b.party} ${b.party === 1 ? 'guest' : 'guests'})`)}`,
    `LOCATION:${esc(RESTAURANT.address)}`,
    `DESCRIPTION:${esc(`Booking code ${b.code}. To change or cancel, use the code with your email on our website or call ${RESTAURANT.phone}.`)}`,
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}
