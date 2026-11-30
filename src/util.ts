import { useEffect, useState } from 'react';
import { ApiStore } from './lib/api-store.ts';
import { LocalStore } from './lib/local-store.ts';
import type { Store } from './lib/store.ts';
import { BookingError, type Status } from './lib/types.ts';

export const store: Store =
  import.meta.env.VITE_BACKEND === 'server' ? new ApiStore(import.meta.env.VITE_API_URL ?? '') : new LocalStore();

// ---------- tiny hash router: #/book?party=2 ----------
export interface Route {
  path: string;
  query: URLSearchParams;
}

function readRoute(): Route {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, qs] = raw.split('?');
  return { path: path || '/', query: new URLSearchParams(qs ?? '') };
}

export function useRoute(): Route {
  const [r, setR] = useState(readRoute);
  useEffect(() => {
    const on = () => setR(readRoute());
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return r;
}

export function go(path: string, query?: Record<string, string | number>) {
  const qs = query ? '?' + new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)])).toString() : '';
  location.hash = path + qs;
  window.scrollTo(0, 0);
}

export const href = (path: string) => '#' + path;

/** Re-renders every `ms` so "now" lines and "starts in" labels stay current. */
export function useNow(ms = 30_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

export function errText(e: unknown): string {
  return e instanceof Error ? e.message : 'Something went wrong. Please try again.';
}
export const errField = (e: unknown) => (e instanceof BookingError ? e.field : undefined);

export const STATUS_LABEL: Record<Status, string> = {
  confirmed: 'Confirmed',
  seated: 'Seated',
  completed: 'Completed',
  'no-show': 'No-show',
  cancelled: 'Cancelled',
};

type Theme = 'system' | 'light' | 'dark';

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      const t = localStorage.getItem('theme');
      return t === 'light' || t === 'dark' ? t : 'system';
    } catch {
      return 'system';
    }
  });
  const [osDark, setOsDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches);
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const on = () => setOsDark(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  useEffect(() => {
    if (theme === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
    try {
      if (theme === 'system') localStorage.removeItem('theme');
      else localStorage.setItem('theme', theme);
    } catch {
      /* not remembered */
    }
  }, [theme]);
  const dark = theme === 'dark' || (theme === 'system' && osDark);
  return { dark, toggle: () => setTheme(dark ? 'light' : 'dark') };
}

export function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}


export const fmtDuration = (m: number) => `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
