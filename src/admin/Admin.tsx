import { useCallback, useEffect, useMemo, useState } from 'react';
import { FloorPlan } from '../components/FloorPlan.tsx';
import { dayLoad, servicesOn, slotStarts, type Ctx } from '../lib/engine.ts';
import { holdsOf } from '../lib/ops.ts';
import type { PublicInfo } from '../lib/store.ts';
import { addDays, clock, fmtDate, fmtTime } from '../lib/time.ts';
import { ACTIVE, type Booking, type Table } from '../lib/types.ts';
import { DemoBadge, Icon, Leaf, ThemeButton } from '../shared.tsx';
import { errText, href, store, useNow } from '../util.ts';
import { BookingList } from './BookingList.tsx';
import { BookingPanel, NewBooking, type Draft } from './BookingPanel.tsx';
import { SettingsView } from './SettingsView.tsx';
import { Timeline } from './Timeline.tsx';

type View = 'timeline' | 'floor' | 'list' | 'settings';
const VIEWS: [View, string][] = [
  ['timeline', 'Timeline'],
  ['floor', 'Floor plan'],
  ['list', 'List'],
  ['settings', 'Settings'],
];

export function Admin() {
  const [authed, setAuthed] = useState(store.isAdmin());
  if (!authed) return <Login onIn={() => setAuthed(true)} />;
  return <Desk onOut={() => (store.logout(), setAuthed(false))} />;
}

function Login({ onIn }: { onIn: () => void }) {
  const [pw, setPw] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="wrap">
      <form
        className="card login"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await store.login(pw);
            onIn();
          } catch (err) {
            setError(errText(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <a className="logo" href={href('/')}>
          <Leaf /> Saltleaf
        </a>
        <h1>Staff sign in</h1>
        <label className="field">
          <span>Password</span>
          <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus autoComplete="current-password" />
        </label>
        {error && (
          <div className="banner error" role="alert">
            {error}
          </div>
        )}
        <button className="btn primary big" disabled={busy || !pw}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
        {store.mode === 'demo' && (
          <div className="banner info">
            <span>
              Demo password: <b>demo</b>. You get your own copy of the restaurant with a month of sample bookings.
            </span>
          </div>
        )}
      </form>
      <DemoBadge />
    </div>
  );
}

function Desk({ onOut }: { onOut: () => void }) {
  const now = useNow(30_000);
  const [view, setView] = useState<View>('timeline');
  const [info, setInfo] = useState<PublicInfo | null>(null);
  // "Today" is the restaurant's today, known once its settings arrive; until a day is picked the
  // screen follows it, so it also rolls over at midnight on its own.
  const here = clock(now, info?.settings.timeZone);
  const today = here.date;
  const [picked, setDate] = useState<string | null>(null);
  const date = picked ?? today;
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [selId, setSelId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [floorTime, setFloorTime] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const [i, bs] = await Promise.all([store.info(), store.bookings(addDays(date, -1), addDays(date, 1))]);
      setInfo(i);
      setBookings(bs);
      setError(null);
    } catch (e) {
      if (!store.isAdmin()) onOut();
      setError(errText(e));
    }
  }, [date, onOut]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    // Online bookings and guests' own changes arrive while staff have this screen open.
    const t = setInterval(() => void load(), 30_000);
    return () => clearInterval(t);
  }, [load]);

  const ctx: Ctx | null = useMemo(() => (info ? { settings: info.settings, floor: info.floor, holds: holdsOf(bookings) } : null), [info, bookings]);
  const day = useMemo(() => bookings.filter((b) => b.date === date).sort((a, b) => a.start - b.start), [bookings, date]);
  const sel = bookings.find((b) => b.id === selId) ?? null;
  const saved = (b: Booking) => setBookings((bs) => (bs.some((x) => x.id === b.id) ? bs.map((x) => (x.id === b.id ? b : x)) : [...bs, b]));

  const nowMin = here.minutes;
  const newDraft = (over: Partial<Draft> = {}): Draft => {
    const slots = ctx ? slotStarts(ctx.settings, date) : [];
    const nextSlot = slots.find((s) => date !== today || s.start > nowMin)?.start ?? 19 * 60;
    return { source: 'phone', date, start: nextSlot, party: 2, tableIds: [], name: '', phone: '', email: '', occasion: '', notes: '', staffNotes: '', ...over };
  };

  return (
    <div className="admin">
      <header className="admin-top">
        <a className="logo" href={href('/')} title="Open the public site">
          <Leaf /> Saltleaf <small>Staff</small>
        </a>
        <nav className="seg" aria-label="Views">
          {VIEWS.map(([v, l]) => (
            <button key={v} aria-pressed={view === v} onClick={() => setView(v)}>
              {l}
            </button>
          ))}
        </nav>
        <div className="grow" />
        <button className="btn primary" onClick={() => setDraft(newDraft())}>
          <Icon name="plus" /> New booking
        </button>
        <button
          className="btn"
          onClick={() => setDraft(newDraft({ source: 'walk-in', date: today, start: Math.floor(nowMin / 5) * 5, name: 'Walk-in' }))}
          title="Seat a guest without a booking, right now"
        >
          Walk-in
        </button>
        <ThemeButton />
        <button className="icon-btn" onClick={onOut} aria-label="Sign out" title="Sign out">
          <Icon name="logout" />
        </button>
      </header>

      <main className="admin-main">
        {error && (
          <div className="banner error" role="alert">
            {error}
          </div>
        )}
        {view !== 'settings' && (
          <div className="toolbar">
            <div className="date-nav">
              <button className="icon-btn" aria-label="Previous day" onClick={() => setDate(addDays(date, -1))}>
                <Icon name="left" />
              </button>
              <button className="icon-btn" aria-label="Next day" onClick={() => setDate(addDays(date, 1))}>
                <Icon name="right" />
              </button>
              <h2>{date === today ? `Today · ${fmtDate(date, { weekday: false })}` : fmtDate(date)}</h2>
              <input className="input" type="date" aria-label="Go to date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
              {date !== today && (
                <button className="btn" onClick={() => setDate(today)}>
                  Today
                </button>
              )}
            </div>
          </div>
        )}
        {ctx && view !== 'settings' && <Kpis ctx={ctx} date={date} day={day} now={now} />}

        {ctx && view === 'timeline' && (
          <Timeline
            ctx={ctx}
            date={date}
            day={day}
            now={now}
            selId={selId}
            onSelect={(b) => setSelId(b.id)}
            onEmpty={(tableId, start) => setDraft(newDraft({ start, tableIds: [tableId] }))}
          />
        )}
        {ctx && view === 'floor' && (
          <FloorView
            ctx={ctx}
            date={date}
            day={day}
            time={floorTime ?? (date === today ? Math.ceil(nowMin / 15) * 15 : 19 * 60)}
            setTime={setFloorTime}
            onSelect={(b) => setSelId(b.id)}
            onFree={(t, start) => setDraft(newDraft({ start, tableIds: [t.id], party: Math.min(t.seats, 2) }))}
          />
        )}
        {view === 'list' && <BookingList date={date} onSelect={(b) => setSelId(b.id)} onBookings={(bs) => setBookings((cur) => mergeById(cur, bs))} />}
        {ctx && view === 'settings' && <SettingsView settings={ctx.settings} onSaved={(s) => setInfo((i) => (i ? { ...i, settings: s } : i))} onReset={() => void load()} />}
      </main>

      {sel && ctx && (
        <BookingPanel
          b={sel}
          ctx={ctx}
          onClose={() => setSelId(null)}
          onSaved={(b) => {
            saved(b);
            if (b.date !== date) void load();
          }}
        />
      )}
      {draft && ctx && (
        <NewBooking
          draft={draft}
          ctx={ctx}
          onClose={() => setDraft(null)}
          onSaved={(b) => {
            saved(b);
            setDraft(null);
            if (b.date !== date) setDate(b.date);
            setSelId(b.id);
          }}
        />
      )}
      <DemoBadge />
    </div>
  );
}

function mergeById(cur: Booking[], add: Booking[]): Booking[] {
  const m = new Map(cur.map((b) => [b.id, b]));
  for (const b of add) m.set(b.id, b);
  return [...m.values()];
}

function Kpis({ ctx, date, day, now }: { ctx: Ctx; date: string; day: Booking[]; now: Date }) {
  const live = day.filter((b) => b.status !== 'cancelled');
  const covers = live.filter((b) => b.status !== 'no-show').reduce((n, b) => n + b.party, 0);
  const svs = servicesOn(ctx.settings, date);
  const by = svs.map((sv, i) => {
    const end = svs[i + 1]?.open ?? 1440;
    return `${sv.name} ${live.filter((b) => b.status !== 'no-show' && b.start >= (i === 0 ? 0 : sv.open) && b.start < end).reduce((n, b) => n + b.party, 0)}`;
  });
  const here = clock(now, ctx.settings.timeZone);
  const nowMin = here.minutes;
  const seated = day.filter((b) => b.status === 'seated');
  const late = date === here.date ? day.filter((b) => b.status === 'confirmed' && b.start + 15 <= nowMin) : [];
  const noShows = day.filter((b) => b.status === 'no-show').length;
  const cancelled = day.filter((b) => b.status === 'cancelled').length;
  const nextUp = date === here.date ? day.find((b) => b.status === 'confirmed' && b.start >= nowMin) : undefined;
  return (
    <div className="kpis">
      <div className="card kpi">
        <span>Bookings</span>
        <b>{live.length}</b>
        <small>{live.filter((b) => b.source === 'online').length} online</small>
      </div>
      <div className="card kpi">
        <span>Guests</span>
        <b>{covers}</b>
        <small>{by.join(' · ') || 'Closed'}</small>
      </div>
      <div className="card kpi">
        <span>Seated now</span>
        <b>{seated.reduce((n, b) => n + b.party, 0)}</b>
        <small>{seated.length} tables</small>
      </div>
      <div className="card kpi">
        <span>Next arrival</span>
        <b>{nextUp ? fmtTime(nextUp.start) : '—'}</b>
        <small>{nextUp ? `${nextUp.name.split(' ')[0]}, ${nextUp.party}` : late.length ? `${late.length} running late` : 'none'}</small>
      </div>
      <div className="card kpi">
        <span>No-shows · cancelled</span>
        <b>
          {noShows} · {cancelled}
        </b>
        <small>{live.length ? `${Math.round((noShows / live.length) * 100)}% no-show` : ' '}</small>
      </div>
      <div className="card kpi">
        <span>Seats booked</span>
        <b>{Math.round(dayLoad(ctx, date) * 100)}%</b>
        <small>of seat-time</small>
      </div>
    </div>
  );
}

function FloorView({
  ctx,
  date,
  day,
  time,
  setTime,
  onSelect,
  onFree,
}: {
  ctx: Ctx;
  date: string;
  day: Booking[];
  time: number;
  setTime: (t: number) => void;
  onSelect: (b: Booking) => void;
  onFree: (t: Table, start: number) => void;
}) {
  const slots = slotStarts(ctx.settings, date).map((s) => s.start);
  const times = [...new Set([...slots, time])].sort((a, b) => a - b);
  const at = (t: Table) => day.find((b) => b.tableIds.includes(t.id) && (ACTIVE.includes(b.status) || b.status === 'completed') && b.start <= time && time < b.start + b.duration);
  const next = (t: Table) => day.find((b) => b.tableIds.includes(t.id) && b.status === 'confirmed' && b.start > time);
  return (
    <div className="card" style={{ padding: 16 }}>
      <div className="toolbar" style={{ marginBottom: 10 }}>
        <label className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <span>At</span>
          <select value={time} onChange={(e) => setTime(Number(e.target.value))} style={{ width: 130 }}>
            {times.map((t) => (
              <option key={t} value={t}>
                {fmtTime(t)}
              </option>
            ))}
          </select>
        </label>
        <span className="small muted">Click a table to open its booking, or a free one to book it.</span>
      </div>
      <div className="floor-wrap">
        <FloorPlan
          floor={ctx.floor}
          label={`Floor plan at ${fmtTime(time)}`}
          look={(t) => {
            const b = at(t);
            if (b) {
              const cls = b.status === 'completed' ? 's-free' : `s-${b.status}`;
              return { className: `${cls} clickable`, sub: b.status === 'completed' ? 'left' : `${b.name.split(' ')[0]} ${b.party}`, title: `${t.id}: ${b.name}, ${b.party} guests, ${fmtTime(b.start)}`, onClick: () => onSelect(b) };
            }
            const n = next(t);
            return {
              className: 's-free clickable',
              sub: n ? `next ${fmtTime(n.start).replace(' PM', 'p').replace(' AM', 'a')}` : `${t.seats} seats`,
              title: `${t.id} is free${n ? ` until ${fmtTime(n.start)}` : ''}`,
              onClick: () => onFree(t, time),
            };
          }}
        />
      </div>
      <div className="legend">
        <span>
          <i style={{ borderColor: 'var(--s-confirmed)' }} />
          Booked
        </span>
        <span>
          <i style={{ borderColor: 'var(--s-seated)' }} />
          Seated
        </span>
        <span>
          <i style={{ borderColor: 'var(--axis)' }} />
          Free
        </span>
      </div>
    </div>
  );
}
