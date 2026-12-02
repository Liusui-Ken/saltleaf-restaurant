// Shared data model. The browser demo, the admin screens and the Node server all use these shapes.

export type Area = 'dining' | 'window' | 'patio' | 'bar';
export const AREAS: Area[] = ['dining', 'window', 'patio', 'bar'];
export const AREA_LABEL: Record<Area, string> = {
  dining: 'Dining room',
  window: 'Window',
  patio: 'Patio',
  bar: 'Chef’s counter',
};

export interface Table {
  id: string;
  area: Area;
  /** Most guests the table seats. */
  seats: number;
  /** Fewest guests we seat here online, so a couple doesn't take a six-top. */
  minSeats: number;
  shape: 'round' | 'rect';
  /** Floor plan position, in a 1000 x 640 room. */
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Tables that can be pushed together for a larger party. */
export interface Join {
  tables: string[];
  seats: number;
  minSeats: number;
}

export type Status = 'confirmed' | 'seated' | 'completed' | 'no-show' | 'cancelled';
/** Bookings in these states hold their table. */
export const ACTIVE: Status[] = ['confirmed', 'seated'];

export type Occasion = '' | 'birthday' | 'anniversary' | 'business' | 'date';
export type Source = 'online' | 'phone' | 'walk-in';

export interface Booking {
  id: string;
  /** Short code the guest uses to find the booking again. */
  code: string;
  /** Local restaurant date, YYYY-MM-DD. */
  date: string;
  /** Minutes after midnight. */
  start: number;
  /** Minutes the table is held (turn time). */
  duration: number;
  party: number;
  tableIds: string[];
  name: string;
  phone: string;
  email: string;
  occasion: Occasion;
  /** The guest's own requests ("one vegetarian"). The guest sees these when looking up the booking. */
  notes: string;
  /** Staff only ("complained last time", "regular, likes W2"). Never sent to the guest. */
  staffNotes: string;
  source: Source;
  status: Status;
  createdAt: string;
  updatedAt: string;
}

/** What other guests may see about a booking: when a table is taken, nothing about who. */
export type Hold = Pick<Booking, 'id' | 'date' | 'start' | 'duration' | 'tableIds' | 'status'>;

export interface Service {
  name: string;
  /** Minutes after midnight. */
  open: number;
  /** Latest time a table can be booked to start. */
  lastSeating: number;
}

export interface TurnTime {
  /** Applies to parties up to this size. */
  upTo: number;
  minutes: number;
}

export interface Settings {
  /** Index 0 = Sunday. Empty array = closed that day. */
  week: Service[][];
  closedDates: string[];
  closedAreas: Area[];
  slotMinutes: number;
  /** Cleaning and resetting time between two parties at a table. */
  bufferMinutes: number;
  turnTimes: TurnTime[];
  maxOnlineParty: number;
  /** How long before a slot online booking closes. */
  leadMinutes: number;
  bookingWindowDays: number;
  /**
   * The restaurant's time zone (e.g. "America/New_York"), which decides what "today" and "too late
   * to book" mean. The server fills it in from its configuration; the browser-only demo leaves it
   * out and uses the visitor's own clock.
   */
  timeZone?: string;
}

export interface Floor {
  tables: Table[];
  joins: Join[];
}

export interface GuestInput {
  date: string;
  start: number;
  party: number;
  /** Specific tables the guest picked on the floor plan, or empty for "best available". */
  tableIds: string[];
  area: Area | 'any';
  name: string;
  phone: string;
  email: string;
  occasion: Occasion;
  notes: string;
}

export interface AdminInput {
  date: string;
  start: number;
  party: number;
  tableIds: string[];
  name: string;
  phone: string;
  email: string;
  occasion: Occasion;
  notes: string;
  staffNotes?: string;
  source: Source;
  status: 'confirmed' | 'seated';
}

export interface AdminPatch {
  status?: Status;
  date?: string;
  start?: number;
  party?: number;
  tableIds?: string[];
  notes?: string;
  staffNotes?: string;
  name?: string;
  phone?: string;
  email?: string;
  occasion?: Occasion;
}

export class BookingError extends Error {
  readonly code: 'invalid' | 'unavailable' | 'not-found' | 'forbidden';
  readonly field?: string;
  constructor(code: BookingError['code'], message: string, field?: string) {
    super(message);
    this.code = code;
    this.field = field;
  }
}
