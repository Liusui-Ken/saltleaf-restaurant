// One interface, two back ends: the browser-only demo (no server, works on any static host) and a
// real Node + SQLite server. The screens never know which one they talk to.
import type { AdminInput, AdminPatch, Booking, Floor, GuestInput, Hold, Settings } from './types.ts';

export interface PublicInfo {
  settings: Settings;
  floor: Floor;
}

export interface Store {
  readonly mode: 'demo' | 'server';
  info(): Promise<PublicInfo>;
  /** Which tables are taken from `from` to `to` (and late the night before), without any guest details. */
  holds(from: string, to: string): Promise<Hold[]>;
  book(input: GuestInput): Promise<Booking>;
  find(code: string, email: string): Promise<Booking>;
  cancel(code: string, email: string): Promise<Booking>;
  change(code: string, email: string, to: { date: string; start: number; party: number }): Promise<Booking>;

  login(password: string): Promise<void>;
  logout(): void;
  isAdmin(): boolean;
  bookings(from: string, to: string): Promise<Booking[]>;
  create(input: AdminInput): Promise<Booking>;
  update(id: string, patch: AdminPatch): Promise<Booking>;
  saveSettings(s: Settings): Promise<Settings>;
  /** Demo only: throw away changes and regenerate the sample bookings. */
  reset?(): Promise<void>;
}
