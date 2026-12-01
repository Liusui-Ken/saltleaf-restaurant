import { useMemo, useState } from 'react';
import { FloorPlan } from '../components/FloorPlan.tsx';
import { SlotPicker, type Pick } from '../components/SlotPicker.tsx';
import { RESTAURANT } from '../lib/config.ts';
import { dateState, freeTables, options, turnTime } from '../lib/engine.ts';
import { bookingIcs } from '../lib/ics.ts';
import { addDays, dateKey, fmtDate, fmtTime, isDateKey } from '../lib/time.ts';
import { AREA_LABEL, BookingError, type Booking, type Occasion } from '../lib/types.ts';
import { Icon } from '../shared.tsx';
import { download, errField, errText, fmtDuration, go, href, store, useNow, type Route } from '../util.ts';
import { SiteShell } from './SiteShell.tsx';
import { usePublic } from './usePublic.ts';

const OCCASIONS: [Occasion, string][] = [
  ['', 'None'],
  ['birthday', 'Birthday'],
  ['anniversary', 'Anniversary'],
  ['date', 'Date night'],
  ['business', 'Business'],
];

export function Book({ route }: { route: Route }) {
  const { ctx, error: loadError, reload } = usePublic();
  const now = useNow();
  const today = dateKey(now);
  const qParty = Number(route.query.get('party'));
  const qDate = route.query.get('date');
  const [pick, setPick] = useState<Pick>({
    party: qParty >= 1 && qParty <= 20 ? qParty : 2,
    date: isDateKey(qDate) && qDate >= today ? qDate : today,
    start: null,
    area: 'any',
  });
  const [tableIds, setTableIds] = useState<string[]>([]);
  const [form, setForm] = useState({ name: '', phone: '', email: '', occasion: '' as Occasion, notes: '', agree: false });
  const [fieldErr, setFieldErr] = useState<{ field?: string; msg: string } | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Booking | null>(null);
  const [callUs, setCallUs] = useState(false);

  // First open on a closed day (e.g. a Monday): jump to the next open day.
  const [fixedDate, setFixedDate] = useState(false);
  if (ctx && !fixedDate) {
    setFixedDate(true);
    const next = { ...pick };
    if (dateState(ctx.settings, pick.date, now) !== 'ok') {
      for (let i = 1; i < 14; i++) {
        const d = addDays(pick.date, i);
        if (dateState(ctx.settings, d, now) === 'ok') {
          next.date = d;
          break;
        }
      }
    }
    if (pick.party > ctx.settings.maxOnlineParty) {
      next.party = ctx.settings.maxOnlineParty;
      setCallUs(true);
    }
    setPick(next);
  }

  const opts = useMemo(
    () => (ctx && pick.start !== null ? options(ctx, pick.date, pick.start, pick.party).filter((o) => pick.area === 'any' || o.area === pick.area) : []),
    [ctx, pick],
  );
  const free = useMemo(() => (ctx && pick.start !== null ? freeTables(ctx, pick.date, pick.start, turnTime(ctx.settings, pick.party)) : new Set<string>()), [ctx, pick]);

  if (done) return <Confirmation b={done} />;

  const change = (p: Pick) => {
    setPick(p);
    setTableIds([]);
    setBanner(null);
  };

  const submit = async () => {
    if (!ctx || pick.start === null) return;
    setFieldErr(null);
    setBanner(null);
    if (!form.agree) {
      setFieldErr({ field: 'agree', msg: 'Please confirm you have read the booking policy.' });
      return;
    }
    setBusy(true);
    try {
      const b = await store.book({ ...pick, start: pick.start, tableIds, name: form.name, phone: form.phone, email: form.email, occasion: form.occasion, notes: form.notes });
      setDone(b);
      window.scrollTo(0, 0);
      void reload();
    } catch (e) {
      if (e instanceof BookingError && e.code === 'unavailable') {
        setBanner(e.message);
        setPick({ ...pick, start: null });
        setTableIds([]);
        await reload();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (errField(e) && ['name', 'phone', 'email'].includes(errField(e)!)) {
        setFieldErr({ field: errField(e), msg: errText(e) });
      } else {
        setBanner(errText(e));
      }
    } finally {
      setBusy(false);
    }
  };

  const err = (f: string) => (fieldErr?.field === f ? fieldErr.msg : null);
  const pickedOpt = opts.find((o) => o.tableIds.join() === tableIds.join());
  const tableText = tableIds.length ? `${tableIds.join(' + ')} · ${AREA_LABEL[pickedOpt?.area ?? 'dining']}` : pick.area === 'any' ? 'Best available' : `Best in ${AREA_LABEL[pick.area].toLowerCase()}`;
  const ready = pick.start !== null && form.name && form.phone && form.email;

  return (
    <SiteShell>
      <div className="wrap book-page">
        <div className="book-head">
          <h1>Book a table</h1>
          <p className="muted" style={{ margin: '4px 0 0' }}>
            Instant confirmation. Free to change or cancel online until your table time.
          </p>
        </div>
        {loadError && <div className="banner error">{loadError}</div>}
        {!ctx && !loadError && <div className="spinner" aria-label="Loading" />}
        {ctx && (
          <div className="book-grid">
            <div>
              {banner && (
                <div className="banner error" role="alert" style={{ marginBottom: 12 }}>
                  {banner}
                </div>
              )}
              <section className="card step" aria-labelledby="s1">
                <h2 className="step-title" id="s1">
                  <span className="step-num">1</span> When are you coming?
                </h2>
                {callUs && (
                  <div className="banner info" style={{ marginBottom: 12 }}>
                    <span>
                      For {ctx.settings.maxOnlineParty + 1} or more guests, please call <a href={`tel:${RESTAURANT.phone.replace(/\D/g, '')}`}>{RESTAURANT.phone}</a> so we can set up the room for you.
                    </span>
                    <button className="icon-btn" style={{ marginLeft: 'auto' }} aria-label="Dismiss" onClick={() => setCallUs(false)}>
                      <Icon name="close" />
                    </button>
                  </div>
                )}
                <SlotPicker ctx={ctx} value={pick} onChange={change} now={now} onCall={() => setCallUs(true)} />
              </section>

              <section className="card step" aria-labelledby="s2" style={pick.start === null ? { opacity: 0.55 } : undefined}>
                <h2 className="step-title" id="s2">
                  <span className="step-num">2</span> Choose your table <span className="muted small" style={{ fontWeight: 400 }}>optional</span>
                </h2>
                {pick.start === null ? (
                  <p className="muted" style={{ margin: 0 }}>
                    Pick a time first, then you can choose an exact table or let us seat you at the best one.
                  </p>
                ) : (
                  <>
                    <div className="chips" style={{ marginBottom: 10 }}>
                      <button className="chip" aria-pressed={tableIds.length === 0} onClick={() => setTableIds([])}>
                        Best available
                      </button>
                      <span className="small muted" style={{ alignSelf: 'center' }}>
                        or tap a highlighted table · {opts.length} {opts.length === 1 ? 'option' : 'options'} for {pick.party}
                      </span>
                    </div>
                    <div className="floor-wrap">
                      <FloorPlan
                        floor={ctx.floor}
                        label="Floor plan. Highlighted tables are free for your party."
                        look={(t) => {
                          const opt = opts.find((o) => o.tableIds.includes(t.id));
                          if (tableIds.includes(t.id)) return { className: 'picked', sub: `${t.seats} seats`, title: `Table ${t.id}, selected`, onClick: () => setTableIds([]) };
                          if (opt)
                            return {
                              className: 'free',
                              sub: opt.tableIds.length > 1 ? `${opt.seats} joined` : `${t.seats} seats`,
                              title: `Table ${opt.tableIds.join(' + ')}, ${AREA_LABEL[opt.area]}, seats ${opt.seats}`,
                              onClick: () => setTableIds(opt.tableIds),
                            };
                          if (!free.has(t.id)) return { className: 'taken', sub: 'booked', title: `Table ${t.id} is booked at this time` };
                          return { className: 'nofit', sub: `${t.seats} seats`, title: `Table ${t.id} doesn’t suit a party of ${pick.party}` };
                        }}
                      />
                    </div>
                    <div className="legend">
                      <span>
                        <i style={{ borderColor: 'var(--accent)' }} />
                        Free for {pick.party}
                      </span>
                      <span>
                        <i style={{ borderColor: 'var(--accent)', background: 'var(--accent)' }} />
                        Your pick
                      </span>
                      <span>
                        <i style={{ borderColor: 'var(--axis)', borderStyle: 'dashed', background: 'var(--surface-2)' }} />
                        Booked
                      </span>
                      <span>
                        <i style={{ borderColor: 'var(--grid)' }} />
                        Wrong size
                      </span>
                    </div>
                  </>
                )}
              </section>

              <section className="card step" aria-labelledby="s3">
                <h2 className="step-title" id="s3">
                  <span className="step-num">3</span> Your details
                </h2>
                <form
                  className="form-grid"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void submit();
                  }}
                  noValidate
                >
                  <label className="field">
                    <span>Name</span>
                    <input autoComplete="name" value={form.name} aria-invalid={!!err('name')} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                    {err('name') && <span className="err">{err('name')}</span>}
                  </label>
                  <label className="field">
                    <span>Phone</span>
                    <input type="tel" autoComplete="tel" value={form.phone} aria-invalid={!!err('phone')} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
                    {err('phone') && <span className="err">{err('phone')}</span>}
                  </label>
                  <label className="field full">
                    <span>Email · with your booking code, it lets you change or cancel online</span>
                    <input type="email" autoComplete="email" value={form.email} aria-invalid={!!err('email')} onChange={(e) => setForm({ ...form, email: e.target.value })} />
                    {err('email') && <span className="err">{err('email')}</span>}
                  </label>
                  <label className="field">
                    <span>Occasion</span>
                    <select value={form.occasion} onChange={(e) => setForm({ ...form, occasion: e.target.value as Occasion })}>
                      {OCCASIONS.map(([v, l]) => (
                        <option key={v} value={v}>
                          {l}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field full">
                    <span>Allergies or requests</span>
                    <textarea value={form.notes} maxLength={500} placeholder="e.g. one vegetarian, high chair, celebrating…" onChange={(e) => setForm({ ...form, notes: e.target.value })} />
                  </label>
                  <label className="check full">
                    <input type="checkbox" checked={form.agree} onChange={(e) => setForm({ ...form, agree: e.target.checked })} />
                    <span>
                      I understand we hold the table for {fmtDuration(turnTime(ctx.settings, pick.party))} and for 15 minutes after the booked time if I’m running late.
                    </span>
                  </label>
                  {err('agree') && <span className="err full" style={{ color: 'var(--bad)', fontSize: 12 }}>{err('agree')}</span>}
                  <button type="submit" className="sr-only" tabIndex={-1}>
                    Confirm
                  </button>
                </form>
              </section>
            </div>

            <aside className="card summary" aria-label="Booking summary">
              <h2>Your booking</h2>
              <div className="sum-row">
                <span>Date</span>
                <span>{fmtDate(pick.date)}</span>
              </div>
              <div className="sum-row">
                <span>Time</span>
                <span>{pick.start === null ? '—' : fmtTime(pick.start)}</span>
              </div>
              <div className="sum-row">
                <span>Guests</span>
                <span>{pick.party}</span>
              </div>
              <div className="sum-row">
                <span>Table</span>
                <span>{pick.start === null ? '—' : tableText}</span>
              </div>
              <div className="sum-row">
                <span>Table held for</span>
                <span>{fmtDuration(turnTime(ctx.settings, pick.party))}</span>
              </div>
              <button className="btn primary big" disabled={!ready || busy} onClick={() => void submit()}>
                {busy ? 'Booking…' : pick.start === null ? 'Choose a time' : !ready ? 'Add your details' : 'Confirm booking'}
              </button>
              <p className="fine">No card needed. Change or cancel online any time before your booking, using the code we give you.</p>
            </aside>
          </div>
        )}
      </div>
    </SiteShell>
  );
}

function Confirmation({ b }: { b: Booking }) {
  return (
    <SiteShell>
      <div className="wrap">
        <div className="card done" role="status">
          <span className="done-mark">
            <Icon name="check" size={28} />
          </span>
          <h1>You’re booked, {b.name.split(' ')[0]}!</h1>
          <p className="muted" style={{ margin: '6px 0 0' }}>
            Keep this booking code. Together with {b.email}, it lets you change or cancel online:
          </p>
          <div className="code" aria-label={`Booking code ${b.code.split('').join(' ')}`}>
            {b.code}
          </div>
          <div style={{ marginTop: 16 }}>
            <div className="sum-row">
              <span>When</span>
              <span>
                {fmtDate(b.date, { year: true })}, {fmtTime(b.start)}
              </span>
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
              <span>Where</span>
              <span>{RESTAURANT.address}</span>
            </div>
          </div>
          <div className="done-actions">
            <button className="btn" onClick={() => download(`saltleaf-${b.code}.ics`, bookingIcs(b), 'text/calendar')}>
              <Icon name="cal" /> Add to calendar
            </button>
            <a className="btn" href={href(`/manage?code=${b.code}&email=${encodeURIComponent(b.email)}`)}>
              Change or cancel
            </a>
            <button className="btn primary" onClick={() => go('/')}>
              Done
            </button>
          </div>
          {store.mode === 'demo' && (
            <p className="fine">
              Demo: open <a href={href('/admin')}>the staff screen</a> (password “demo”) to see this booking arrive.
            </p>
          )}
        </div>
      </div>
    </SiteShell>
  );
}
