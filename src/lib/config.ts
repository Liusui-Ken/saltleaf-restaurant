import type { Floor, Settings } from './types.ts';

const t = (h: number, m = 0) => h * 60 + m;

export const RESTAURANT = {
  name: 'Saltleaf',
  tagline: 'Modern Taiwanese bistro',
  address: '128 Harbor Lane, Portside',
  phone: '(555) 014-2290',
  email: 'hello@saltleaf.example',
};

export const DEFAULT_SETTINGS: Settings = {
  week: [
    // Sun
    [
      { name: 'Lunch', open: t(11, 30), lastSeating: t(14) },
      { name: 'Dinner', open: t(17, 30), lastSeating: t(20, 30) },
    ],
    // Mon: closed
    [],
    [{ name: 'Dinner', open: t(17, 30), lastSeating: t(21) }],
    [{ name: 'Dinner', open: t(17, 30), lastSeating: t(21) }],
    [{ name: 'Dinner', open: t(17, 30), lastSeating: t(21) }],
    [
      { name: 'Lunch', open: t(11, 30), lastSeating: t(14) },
      { name: 'Dinner', open: t(17, 30), lastSeating: t(21, 30) },
    ],
    [
      { name: 'Lunch', open: t(11, 30), lastSeating: t(14) },
      { name: 'Dinner', open: t(17, 30), lastSeating: t(21, 30) },
    ],
  ],
  closedDates: [],
  closedAreas: [],
  slotMinutes: 15,
  bufferMinutes: 15,
  turnTimes: [
    { upTo: 2, minutes: 90 },
    { upTo: 4, minutes: 105 },
    { upTo: 6, minutes: 120 },
    { upTo: 99, minutes: 150 },
  ],
  maxOnlineParty: 8,
  leadMinutes: 60,
  bookingWindowDays: 60,
};

// 64 seats: window two-tops, a dining room with two pairs of tables that push together,
// a chef's counter and a patio.
export const FLOOR: Floor = {
  tables: [
    { id: 'W1', area: 'window', seats: 2, minSeats: 1, shape: 'rect', x: 60, y: 40, w: 84, h: 58 },
    { id: 'W2', area: 'window', seats: 2, minSeats: 1, shape: 'rect', x: 190, y: 40, w: 84, h: 58 },
    { id: 'W3', area: 'window', seats: 2, minSeats: 1, shape: 'rect', x: 320, y: 40, w: 84, h: 58 },
    { id: 'W4', area: 'window', seats: 2, minSeats: 1, shape: 'rect', x: 450, y: 40, w: 84, h: 58 },
    { id: 'D1', area: 'dining', seats: 4, minSeats: 2, shape: 'rect', x: 60, y: 160, w: 104, h: 80 },
    { id: 'D2', area: 'dining', seats: 4, minSeats: 2, shape: 'rect', x: 220, y: 160, w: 104, h: 80 },
    { id: 'D3', area: 'dining', seats: 4, minSeats: 2, shape: 'rect', x: 380, y: 160, w: 104, h: 80 },
    { id: 'D4', area: 'dining', seats: 4, minSeats: 2, shape: 'rect', x: 60, y: 300, w: 104, h: 80 },
    { id: 'D5', area: 'dining', seats: 4, minSeats: 2, shape: 'rect', x: 166, y: 300, w: 104, h: 80 },
    { id: 'D6', area: 'dining', seats: 6, minSeats: 4, shape: 'round', x: 340, y: 285, w: 116, h: 116 },
    { id: 'D7', area: 'dining', seats: 4, minSeats: 2, shape: 'rect', x: 560, y: 160, w: 104, h: 80 },
    { id: 'D8', area: 'dining', seats: 4, minSeats: 2, shape: 'rect', x: 560, y: 242, w: 104, h: 80 },
    { id: 'C1', area: 'bar', seats: 2, minSeats: 1, shape: 'rect', x: 860, y: 50, w: 70, h: 58 },
    { id: 'C2', area: 'bar', seats: 2, minSeats: 1, shape: 'rect', x: 860, y: 128, w: 70, h: 58 },
    { id: 'C3', area: 'bar', seats: 2, minSeats: 1, shape: 'rect', x: 860, y: 206, w: 70, h: 58 },
    { id: 'C4', area: 'bar', seats: 2, minSeats: 1, shape: 'rect', x: 860, y: 284, w: 70, h: 58 },
    { id: 'C5', area: 'bar', seats: 2, minSeats: 1, shape: 'rect', x: 860, y: 362, w: 70, h: 58 },
    { id: 'P1', area: 'patio', seats: 2, minSeats: 1, shape: 'round', x: 60, y: 520, w: 76, h: 76 },
    { id: 'P2', area: 'patio', seats: 2, minSeats: 1, shape: 'round', x: 190, y: 520, w: 76, h: 76 },
    { id: 'P3', area: 'patio', seats: 4, minSeats: 2, shape: 'rect', x: 320, y: 518, w: 104, h: 80 },
    { id: 'P4', area: 'patio', seats: 4, minSeats: 2, shape: 'rect', x: 480, y: 518, w: 104, h: 80 },
  ],
  joins: [
    { tables: ['D4', 'D5'], seats: 8, minSeats: 5 },
    { tables: ['D7', 'D8'], seats: 8, minSeats: 5 },
  ],
};
