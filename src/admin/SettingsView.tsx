import { useState } from 'react';
import { strandedBookings } from '../lib/engine.ts';
import { addDays, clock, dayName, fmtDate, hhmm, parseHhmm } from '../lib/time.ts';
import { AREA_LABEL, AREAS, type Booking, type Settings } from '../lib/types.ts';
import { Icon } from '../shared.tsx';
import { errText, store } from '../util.ts';

/** Times are edited as text ("17:30") and only turned back into minutes when saving. */
type Svc = { name: string; open: string; last: string };

export function SettingsView({ settings, onSaved, onReset }: { settings: Settings; onSaved: (s: Settings) => void; onReset: () => void }) {
  const [week, setWeek] = useState<Svc[][]>(() => settings.week.map((d) => d.map((s) => ({ name: s.name, open: hhmm(s.open), last: hhmm(s.lastSeating) }))));
  const [s, setS] = useState(settings);
  const [newClosed, setNewClosed] = useState('');
  const [today] = useState(() => clock(new Date(), settings.timeZone).date);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [stranded, setStranded] = useState<{ booking: Booking; reason: string }[]>([]);

  const setDay = (i: number, d: Svc[]) => setWeek(week.map((x, j) => (j === i ? d : x)));
  const num = (k: keyof Settings) => (e: React.ChangeEvent<HTMLInputElement>) => setS({ ...s, [k]: Number(e.target.value) });

  const save = async () => {
    setMsg(null);
    const parsed = week.map((d) => d.map((x) => ({ name: x.name, open: parseHhmm(x.open), lastSeating: parseHhmm(x.last) })));
    if (parsed.some((d) => d.some((x) => x.open === null || x.lastSeating === null))) {
      setMsg({ ok: false, text: 'Times must look like 17:30.' });
      return;
    }
    setBusy(true);
    try {
      const saved = await store.saveSettings({ ...s, week: parsed as Settings['week'] });
      onSaved(saved);
      setS(saved);
      setMsg({ ok: true, text: 'Saved. The booking page uses the new settings straight away.' });
      // Saving never cancels anyone: list guests already booked into hours that are now closed.
      setStranded([]);
      try {
        const today = clock(new Date(), saved.timeZone).date;
        const hit = strandedBookings(saved, await store.bookings(today, addDays(today, 366)), new Date());
        setStranded(hit);
        if (hit.length) setMsg({ ok: false, text: `Saved. ${hit.length} booked guest${hit.length > 1 ? 's' : ''} to contact, see the list above.` });
      } catch {
        setMsg({ ok: false, text: 'Saved, but the bookings could not be checked. Look for guests booked outside the new hours in the list view.' });
      }
    } catch (e) {
      setMsg({ ok: false, text: errText(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="settings">
        <div className="card">
          <h3>Opening hours</h3>
          <p className="small muted" style={{ marginTop: -6 }}>
            Online booking times run from opening to last seating, every {s.slotMinutes} minutes.
          </p>
          <div className="svc-lbl" style={{ marginLeft: 62 }}>
            <span>Service</span>
            <span>Opens</span>
            <span>Last seating</span>
            <span />
          </div>
          {[1, 2, 3, 4, 5, 6, 0].map((i) => (
            <div className="week-row" key={i}>
              <b>{dayName(i)}</b>
              <div>
                {week[i].map((sv, j) => (
                  <div className="svc" key={j}>
                    <input className="input" aria-label={`${dayName(i)} service name`} value={sv.name} onChange={(e) => setDay(i, week[i].map((x, k) => (k === j ? { ...x, name: e.target.value } : x)))} />
                    <input className="input" type="time" step={900} aria-label={`${dayName(i)} ${sv.name} opens`} value={sv.open} onChange={(e) => setDay(i, week[i].map((x, k) => (k === j ? { ...x, open: e.target.value } : x)))} />
                    <input className="input" type="time" step={900} aria-label={`${dayName(i)} ${sv.name} last seating`} value={sv.last} onChange={(e) => setDay(i, week[i].map((x, k) => (k === j ? { ...x, last: e.target.value } : x)))} />
                    <button className="icon-btn" aria-label={`Remove ${sv.name} on ${dayName(i)}`} onClick={() => setDay(i, week[i].filter((_, k) => k !== j))}>
                      <Icon name="trash" />
                    </button>
                  </div>
                ))}
                {week[i].length === 0 && <div className="small muted" style={{ padding: '8px 0' }}>Closed</div>}
                {week[i].length < 3 && (
                  <button className="link small" onClick={() => setDay(i, [...week[i], { name: 'Dinner', open: '17:30', last: '21:00' }])}>
                    + Add service
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card">
            <h3>Booking rules</h3>
            <div className="num-grid">
              <label className="field">
                <span>Largest party online</span>
                <input type="number" min={1} max={20} value={s.maxOnlineParty} onChange={num('maxOnlineParty')} />
              </label>
              <label className="field">
                <span>Stop online booking (min before)</span>
                <input type="number" min={0} max={1440} step={15} value={s.leadMinutes} onChange={num('leadMinutes')} />
              </label>
              <label className="field">
                <span>Book up to (days ahead)</span>
                <input type="number" min={1} max={365} value={s.bookingWindowDays} onChange={num('bookingWindowDays')} />
              </label>
              <label className="field">
                <span>Reset time between parties (min)</span>
                <input type="number" min={0} max={60} step={5} value={s.bufferMinutes} onChange={num('bufferMinutes')} />
              </label>
              <label className="field">
                <span>Time slot every (min)</span>
                <select value={s.slotMinutes} onChange={(e) => setS({ ...s, slotMinutes: Number(e.target.value) })}>
                  {[10, 15, 20, 30, 60].map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              </label>
            </div>
            <h3 style={{ marginTop: 18 }}>How long a table is held</h3>
            <div className="num-grid">
              {s.turnTimes.map((t, i) => (
                <label className="field" key={i}>
                  <span>{i === 0 ? `Up to ${t.upTo} guests` : i === s.turnTimes.length - 1 ? `${s.turnTimes[i - 1].upTo + 1}+ guests` : `${s.turnTimes[i - 1].upTo + 1}–${t.upTo} guests`} (min)</span>
                  <input type="number" min={30} max={300} step={15} value={t.minutes} onChange={(e) => setS({ ...s, turnTimes: s.turnTimes.map((x, j) => (j === i ? { ...x, minutes: Number(e.target.value) } : x)) })} />
                </label>
              ))}
            </div>
          </div>

          <div className="card">
            <h3>Closures</h3>
            <div className="label">Areas not bookable online</div>
            <div className="chips">
              {AREAS.map((a) => (
                <button key={a} className="chip" aria-pressed={s.closedAreas.includes(a)} onClick={() => setS({ ...s, closedAreas: s.closedAreas.includes(a) ? s.closedAreas.filter((x) => x !== a) : [...s.closedAreas, a] })}>
                  {AREA_LABEL[a]}
                </button>
              ))}
            </div>
            <div className="label">Closed dates (holidays, private events)</div>
            <div className="chips" style={{ marginBottom: 8 }}>
              {s.closedDates.map((d) => (
                <button key={d} className="chip" onClick={() => setS({ ...s, closedDates: s.closedDates.filter((x) => x !== d) })} title="Remove">
                  {fmtDate(d)} ✕
                </button>
              ))}
              {!s.closedDates.length && <span className="small muted">None</span>}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input className="input" type="date" min={today} value={newClosed} onChange={(e) => setNewClosed(e.target.value)} aria-label="Date to close" style={{ width: 170 }} />
              <button
                className="btn"
                disabled={!newClosed}
                onClick={() => {
                  setS({ ...s, closedDates: [...new Set([...s.closedDates, newClosed])].sort() });
                  setNewClosed('');
                }}
              >
                Close this date
              </button>
            </div>
            <p className="fine">Existing bookings are kept; closing only stops new online bookings.</p>
          </div>

          {store.reset && (
            <div className="card">
              <h3>Demo data</h3>
              <p className="small muted" style={{ marginTop: -6 }}>
                Start over with fresh sample bookings and the default settings. Only affects this browser.
              </p>
              {!confirmReset ? (
                <button className="btn danger" onClick={() => setConfirmReset(true)}>
                  Reset demo
                </button>
              ) : (
                <div className="actions">
                  <button
                    className="btn primary"
                    onClick={async () => {
                      await store.reset!();
                      setConfirmReset(false);
                      onReset();
                      location.reload();
                    }}
                  >
                    Yes, reset everything
                  </button>
                  <button className="btn" onClick={() => setConfirmReset(false)}>
                    Keep my changes
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      {stranded.length > 0 && (
        <div className="banner error stranded" role="alert">
          <div>
            <strong>
              {stranded.length} guest{stranded.length > 1 ? 's are' : ' is'} still booked outside the new hours. Saving did not cancel them, so please contact them:
            </strong>
            <ul>
              {stranded.map(({ booking: b, reason }) => (
                <li key={b.id}>
                  {fmtDate(b.date, { weekday: true })} {hhmm(b.start)} · {b.name}, party of {b.party} · {b.phone} · {reason}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
      <div className="save-bar">
        {msg && (
          <span className={`banner ${msg.ok ? 'ok' : 'error'}`} role="status">
            {msg.text}
          </span>
        )}
        <button className="btn primary big" disabled={busy} onClick={() => void save()}>
          {busy ? 'Saving…' : 'Save settings'}
        </button>
      </div>
    </div>
  );
}
