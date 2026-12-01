import { useEffect, useRef, useState } from 'react';
import { SlotPicker, type Pick } from '../components/SlotPicker.tsx';
import { RESTAURANT } from '../lib/config.ts';
import { bookingIcs } from '../lib/ics.ts';
import { notStarted } from '../lib/ops.ts';
import { fmtDate, fmtTime } from '../lib/time.ts';
import type { Booking } from '../lib/types.ts';
import { Icon, StatusBadge } from '../shared.tsx';
import { download, errText, store, useNow, type Route, fmtDuration } from '../util.ts';
import { SiteShell } from './SiteShell.tsx';
import { usePublic } from './usePublic.ts';

export function Manage({ route }: { route: Route }) {
  const [code, setCode] = useState(route.query.get('code') ?? '');
  const [email, setEmail] = useState(route.query.get('email') ?? '');
  const [b, setB] = useState<Booking | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<'view' | 'change' | 'cancel'>('view');

  const find = async (c = code, e = email) => {
    setBusy(true);
    setError(null);
    try {
      setB(await store.find(c, e));
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  };

  // Arriving from the confirmation page: look the booking up straight away.
  const auto = useRef(false);
  useEffect(() => {
    if (auto.current) return;
    auto.current = true;
    const c = route.query.get('code');
    const e = route.query.get('email');
    // Fetching from the store is the external system this effect syncs with.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (c && e) void find(c, e);
  });

  // Whether it has started is judged by the restaurant's clock, not the guest's.
  const [timeZone, setTimeZone] = useState<string | undefined>();
  useEffect(() => {
    store.info().then((i) => setTimeZone(i.settings.timeZone), () => {});
  }, []);
  const now = useNow();
  const editable = b && b.status === 'confirmed' && notStarted(b, now, timeZone);

  return (
    <SiteShell>
      <div className="wrap book-page">
        <div className="narrow">
          <div className="book-head">
            <h1>Your booking</h1>
            <p className="muted" style={{ margin: '4px 0 0' }}>
              Enter the booking code you were shown when you booked, and the email you booked with.
            </p>
          </div>
          {!b && (
            <form
              className="card step form-grid"
              onSubmit={(e) => {
                e.preventDefault();
                void find();
              }}
            >
              <label className="field">
                <span>Booking code</span>
                <input value={code} autoCapitalize="characters" onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="e.g. K7Q4MZ" />
              </label>
              <label className="field">
                <span>Email</span>
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
              </label>
              {error && (
                <div className="banner error full" role="alert">
                  {error}
                </div>
              )}
              <div className="full">
                <button className="btn primary" disabled={busy || !code || !email}>
                  {busy ? 'Looking…' : 'Find my booking'}
                </button>
              </div>
            </form>
          )}

          {b && (
            <div className="card step">
              {msg && (
                <div className="banner ok" role="status" style={{ marginBottom: 12 }}>
                  {msg}
                </div>
              )}
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                <h2 style={{ fontSize: 20 }}>
                  {fmtDate(b.date, { year: true })}, {fmtTime(b.start)}
                </h2>
                <StatusBadge s={b.status} />
              </div>
              <div className="sum-row">
                <span>Name</span>
                <span>{b.name}</span>
              </div>
              <div className="sum-row">
                <span>Guests</span>
                <span>{b.party}</span>
              </div>
              <div className="sum-row">
                <span>Table</span>
                <span>{b.tableIds.join(' + ')}</span>
              </div>
              <div className="sum-row">
                <span>Table held for</span>
                <span>{fmtDuration(b.duration)}</span>
              </div>
              <div className="sum-row">
                <span>Code</span>
                <span style={{ fontFamily: 'ui-monospace, Consolas, monospace', letterSpacing: '0.1em' }}>{b.code}</span>
              </div>
              {b.notes && (
                <div className="sum-row">
                  <span>Requests</span>
                  <span>{b.notes}</span>
                </div>
              )}

              {mode === 'view' && (
                <div className="actions" style={{ marginTop: 16 }}>
                  {editable && (
                    <>
                      <button className="btn primary" onClick={() => (setMode('change'), setMsg(null))}>
                        Change date, time or guests
                      </button>
                      <button className="btn danger" onClick={() => (setMode('cancel'), setMsg(null))}>
                        Cancel booking
                      </button>
                    </>
                  )}
                  {b.status === 'confirmed' && (
                    <button className="btn" onClick={() => download(`saltleaf-${b.code}.ics`, bookingIcs(b), 'text/calendar')}>
                      <Icon name="cal" /> Add to calendar
                    </button>
                  )}
                  <button className="btn ghost" onClick={() => (setB(null), setMsg(null))}>
                    Look up another
                  </button>
                </div>
              )}
              {!editable && b.status === 'confirmed' && <p className="fine">Your table time has started, so changes can only be made by phone: {RESTAURANT.phone}.</p>}

              {mode === 'cancel' && (
                <div className="banner error" style={{ marginTop: 16, flexDirection: 'column', alignItems: 'stretch' }}>
                  <span>Cancel this booking? The table will be released to other guests.</span>
                  {error && <b>{error}</b>}
                  <div className="actions">
                    <button
                      className="btn primary"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        setError(null);
                        try {
                          setB(await store.cancel(b.code, b.email));
                          setMode('view');
                          setMsg('Your booking is cancelled. We hope to see you another time.');
                        } catch (e) {
                          setError(errText(e));
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      {busy ? 'Cancelling…' : 'Yes, cancel it'}
                    </button>
                    <button className="btn" onClick={() => (setMode('view'), setError(null))}>
                      Keep my booking
                    </button>
                  </div>
                </div>
              )}

              {mode === 'change' && (
                <ChangeForm
                  b={b}
                  onDone={(nb) => {
                    setB(nb);
                    setMode('view');
                    setMsg(`Done. You’re now booked for ${fmtDate(nb.date)} at ${fmtTime(nb.start)}, ${nb.party} ${nb.party === 1 ? 'guest' : 'guests'}.`);
                  }}
                  onClose={() => setMode('view')}
                />
              )}
            </div>
          )}
        </div>
      </div>
    </SiteShell>
  );
}

function ChangeForm({ b, onDone, onClose }: { b: Booking; onDone: (b: Booking) => void; onClose: () => void }) {
  const { ctx } = usePublic();
  const now = useNow();
  const [pick, setPick] = useState<Pick>({ party: b.party, date: b.date, start: b.start, area: 'any' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!ctx) return <div className="spinner" style={{ marginTop: 16 }} />;
  const same = pick.date === b.date && pick.start === b.start && pick.party === b.party;
  return (
    <div style={{ marginTop: 18, borderTop: '1px solid var(--border)', paddingTop: 16 }}>
      <SlotPicker ctx={ctx} value={pick} onChange={setPick} now={now} ignoreId={b.id} showArea={false} />
      {error && (
        <div className="banner error" role="alert" style={{ marginTop: 12 }}>
          {error}
        </div>
      )}
      <div className="actions" style={{ marginTop: 16 }}>
        <button
          className="btn primary"
          disabled={busy || pick.start === null || same}
          onClick={async () => {
            if (pick.start === null) return;
            setBusy(true);
            setError(null);
            try {
              onDone(await store.change(b.code, b.email, { date: pick.date, start: pick.start, party: pick.party }));
            } catch (e) {
              setError(errText(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? 'Saving…' : 'Save change'}
        </button>
        <button className="btn" onClick={onClose}>
          Back
        </button>
      </div>
    </div>
  );
}
