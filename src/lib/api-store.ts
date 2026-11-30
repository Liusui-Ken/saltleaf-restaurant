// Server back end: the same Store interface over HTTP to server/index.ts (Node + SQLite).
import type { PublicInfo, Store } from './store.ts';
import { BookingError, type AdminInput, type AdminPatch, type Booking, type GuestInput, type Hold, type Settings } from './types.ts';

const TOKEN = 'saltleaf-admin-token';

export class ApiStore implements Store {
  readonly mode = 'server' as const;
  private readonly base: string;
  private token: string | null = null;

  constructor(base: string) {
    this.base = base.replace(/\/$/, '');
    try {
      this.token = sessionStorage.getItem(TOKEN);
    } catch {
      this.token = null;
    }
  }

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await fetch(this.base + path, {
        method,
        headers: {
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new BookingError('invalid', 'Can’t reach the booking server. Check your connection and try again.');
    }
    const data = (await res.json().catch(() => ({}))) as { error?: { code: BookingError['code']; message: string; field?: string } };
    if (!res.ok) {
      if (res.status === 401) this.logout();
      throw new BookingError(data.error?.code ?? 'invalid', data.error?.message ?? `Server error (${res.status}).`, data.error?.field);
    }
    return data as T;
  }

  info() {
    return this.call<PublicInfo>('GET', '/api/info');
  }
  holds(from: string, to: string) {
    return this.call<Hold[]>('GET', `/api/holds?from=${from}&to=${to}`);
  }
  book(input: GuestInput) {
    return this.call<Booking>('POST', '/api/bookings', input);
  }
  find(code: string, email: string) {
    return this.call<Booking>('POST', '/api/bookings/find', { code, email });
  }
  cancel(code: string, email: string) {
    return this.call<Booking>('POST', '/api/bookings/cancel', { code, email });
  }
  change(code: string, email: string, to: { date: string; start: number; party: number }) {
    return this.call<Booking>('POST', '/api/bookings/change', { code, email, ...to });
  }

  async login(password: string) {
    const { token } = await this.call<{ token: string }>('POST', '/api/admin/login', { password });
    this.token = token;
    try {
      sessionStorage.setItem(TOKEN, token);
    } catch {
      /* ignore */
    }
  }
  logout() {
    this.token = null;
    try {
      sessionStorage.removeItem(TOKEN);
    } catch {
      /* ignore */
    }
  }
  isAdmin() {
    return !!this.token;
  }
  bookings(from: string, to: string) {
    return this.call<Booking[]>('GET', `/api/admin/bookings?from=${from}&to=${to}`);
  }
  create(input: AdminInput) {
    return this.call<Booking>('POST', '/api/admin/bookings', input);
  }
  update(id: string, patch: AdminPatch) {
    return this.call<Booking>('PATCH', `/api/admin/bookings/${encodeURIComponent(id)}`, patch);
  }
  saveSettings(s: Settings) {
    return this.call<Settings>('PUT', '/api/admin/settings', s);
  }
}
