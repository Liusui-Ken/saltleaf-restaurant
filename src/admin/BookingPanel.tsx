import { useEffect, useState } from 'react';
import { bestOption, freeTables, turnTime, type Ctx } from '../lib/engine.ts';
import { nextStatuses } from '../lib/ops.ts';
import { fmtDate, fmtTime, hhmm, parseHhmm } from '../lib/time.ts';
import type { Booking, Occasion, Source, Status } from '../lib/types.ts';
import { Icon, StatusBadge } from '../shared.tsx';
import { errText, fmtDuration, store, useNow } from '../util.ts';

const ACTION_LABEL: Record<Status, string> = {
  seated: 'Seat now',
  completed: 'Mark left',
  'no-show': 'No-show',
  cancelled: 'Cancel',
  confirmed: 'Undo',
};

function useEscape(fn: () => void) {
  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === 'Escape' && fn();
    addEventListener('keydown', on);
    return () => removeEventListener('keydown', on);
  }, [fn]);
}

/** Tables to pick from in staff forms. Free ones are clickable; the engine still has the final say. */
function TablePicker({ ctx, date, start, party, ignoreId, value, onChange }: { ctx: Ctx; date: string; start: number; party: number; ignoreId?: string; value: string[]; onChange: (v: string[]) => void }) {
  const free = freeTables(ctx, date, start, turnTime(ctx.settings, party), ignoreId);
  const auto = bestOption(ctx, date, start, party, 'any', { admin: true, ignoreId });
  return (
    <div>
      <div className="table-picks" role="group" aria-label="Tables">
        <button type="button" className="chip" aria-pressed={value.length === 0} onClick={() => onChange([])}>
          Auto{auto ? ` (${auto.tableIds.join('+')})` : ''}
        </button>
        {ctx.floor.tables.map((t) => (
          <button
            type="button"
            key={t.id}
            className="chip"
            aria-pressed={value.includes(t.id)}
            disabled={!free.has(t.id) && !value.includes(t.id)}
            title={`${t.seats} seats${free.has(t.id) ? '' : ' · taken at this time'}`}
            onClick={() => onChange(value.includes(t.id) ? value.filter((x) => x !== t.id) : [...value, t.id])}
          >
            {t.id}
          </button>
        ))}
      </div>
      {!auto && value.length === 0 && <div className="small" style={{ color: 'var(--bad)', marginTop: 4 }}>No free table fits {party} at this time. Pick tables to push together, or another time.</div>}
    </div>
  );
}

const formOf = (b: Booking) => ({ date: b.date, time: hhmm(b.start), party: b.party, tableIds: b.tableIds, notes: b.notes, staffNotes: b.staffNotes });

export function BookingPanel({ b, ctx, onClose, onSaved }: { b: Booking; ctx: Ctx; onClose: () => void; onSaved: (b: Booking) => void }) {
  useEscape(onClose);
  const now = useNow();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [edit, setEdit] = useState(false);
  const [f, setF] = useState(() => formOf(b));
  // What the form showed when staff opened it. Saving sends only fields that differ from this,
  // not from `b`: the screen refreshes every 30 s, so `b` may already hold a guest's newer change.
  const [base, setBase] = useState(() => formOf(b));

  // Opening a different booking resets the form.
  const [shownId, setShownId] = useState(b.id);
  if (shownId !== b.id) {
    setShownId(b.id);
    setEdit(false);
    setError(null);
    setF(formOf(b));
    setBase(formOf(b));
  }
  const openEdit = () => {
    setF(formOf(b));
    setBase(formOf(b));
    setEdit(true);
  };

  const run = async (patch: Parameters<typeof store.update>[1]) => {
    setBusy(true);
    setError(null);
    try {
      onSaved(await store.update(b.id, patch));
      setEdit(false);
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const start = parseHhmm(f.time);

  return (
    <div className="panel-back" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="panel" role="dialog" aria-modal="true" aria-label={`Booking for ${b.name}`}>
        <div className="panel-head">
          <div>
            <h2>{b.name}</h2>
            <div className="small muted">
              {fmtDate(b.date)} · {fmtTime(b.start)}–{fmtTime(b.start + b.duration)}
            </div>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="close" />
          </button>
        </div>
        <div className="actions" style={{ alignItems: 'center' }}>
          <StatusBadge s={b.status} />
          {nextStatuses(b, now, ctx.settings.timeZone).map((s) => (
            <button key={s} className={`btn${s === 'seated' || s === 'completed' ? ' primary' : ''}${s === 'cancelled' || s === 'no-show' ? ' danger' : ''}`} disabled={busy} onClick={() => run({ status: s })}>
              {ACTION_LABEL[s]}
            </button>
          ))}
        </div>
        {error && (
          <div className="banner error" role="alert">
            {error}
          </div>
        )}
        <dl className="kv">
          <dt>Guests</dt>
          <dd>{b.party}</dd>
          <dt>Table</dt>
          <dd>{b.tableIds.join(' + ')}</dd>
          <dt>Held for</dt>
          <dd>{fmtDuration(b.duration)}</dd>
          <dt>Phone</dt>
          <dd>{b.phone ? <a href={`tel:${b.phone.replace(/[^\d+]/g, '')}`}>{b.phone}</a> : '—'}</dd>
          <dt>Email</dt>
          <dd>{b.email ? <a href={`mailto:${b.email}`}>{b.email}</a> : '—'}</dd>
          <dt>Occasion</dt>
          <dd>{b.occasion || '—'}</dd>
          <dt>Guest requests</dt>
          <dd>{b.notes || '—'}</dd>
          <dt>Staff notes</dt>
          <dd>{b.staffNotes || '—'}</dd>
          <dt>Source</dt>
          <dd>
            {b.source} · code <span style={{ fontFamily: 'ui-monospace, Consolas, monospace' }}>{b.code}</span>
          </dd>
          <dt>Booked</dt>
          <dd>{new Date(b.createdAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}</dd>
        </dl>
        <div className="divider" />
        {!edit ? (
          <div>
            <button className="btn" onClick={openEdit}>
              Change time, guests or table
            </button>
          </div>
        ) : (
          <form
            style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
            onSubmit={(e) => {
              e.preventDefault();
              if (start === null) return setError('Enter a time like 19:30.');
              // Send only what staff changed. The booking may have moved since the form opened
              // (a guest's own change), and resending the old time would undo that.
              const sameTables = f.tableIds.length === base.tableIds.length && f.tableIds.every((t) => base.tableIds.includes(t));
              void run({
                date: f.date !== base.date ? f.date : undefined,
                start: f.time !== base.time ? start : undefined,
                party: f.party !== base.party ? f.party : undefined,
                // No tables picked means Auto: the server picks the best free table.
                tableIds: sameTables ? undefined : f.tableIds,
                notes: f.notes !== base.notes ? f.notes : undefined,
                staffNotes: f.staffNotes !== base.staffNotes ? f.staffNotes : undefined,
              });
            }}
          >
            <div className="form-grid">
              <label className="field">
                <span>Date</span>
                <input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
              </label>
              <label className="field">
                <span>Time</span>
                <input type="time" step={300} value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} />
              </label>
              <label className="field">
                <span>Guests</span>
                <input type="number" min={1} max={30} value={f.party} onChange={(e) => setF({ ...f, party: Math.max(1, Number(e.target.value) || 1) })} />
              </label>
            </div>
            {start !== null && (
              <div className="field">
                <span>Table</span>
                <TablePicker ctx={ctx} date={f.date} start={start} party={f.party} ignoreId={b.id} value={f.tableIds} onChange={(tableIds) => setF({ ...f, tableIds })} />
              </div>
            )}
            <NotesFields value={f} onChange={(v) => setF({ ...f, ...v })} />
            <div className="actions">
              <button className="btn primary" disabled={busy}>
                {busy ? 'Saving…' : 'Save'}
              </button>
              <button type="button" className="btn" onClick={() => setEdit(false)}>
                Cancel
              </button>
            </div>
          </form>
        )}
      </aside>
    </div>
  );
}

export interface Draft {
  source: Source;
  date: string;
  start: number;
  party: number;
  tableIds: string[];
  name: string;
  phone: string;
  email: string;
  occasion: Occasion;
  notes: string;
  staffNotes: string;
}

/** Two boxes, because the guest sees one of them when they look up their booking. */
function NotesFields({ value, onChange }: { value: { notes: string; staffNotes: string }; onChange: (v: { notes?: string; staffNotes?: string }) => void }) {
  return (
    <>
      <label className="field">
        <span>Guest requests · the guest sees this</span>
        <textarea maxLength={500} placeholder="One vegetarian, high chair…" value={value.notes} onChange={(e) => onChange({ notes: e.target.value })} />
      </label>
      <label className="field">
        <span>Staff notes · only staff see this</span>
        <textarea maxLength={500} placeholder="Regular, likes W2…" value={value.staffNotes} onChange={(e) => onChange({ staffNotes: e.target.value })} />
      </label>
    </>
  );
}

export function NewBooking({ draft, ctx, onClose, onSaved }: { draft: Draft; ctx: Ctx; onClose: () => void; onSaved: (b: Booking) => void }) {
  useEscape(onClose);
  const [d, setD] = useState({ ...draft, time: hhmm(draft.start) });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = parseHhmm(d.time);
  const walkIn = d.source === 'walk-in';

  return (
    <div className="modal-back" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="card modal"
        role="dialog"
        aria-modal="true"
        aria-label="New booking"
        onSubmit={async (e) => {
          e.preventDefault();
          if (start === null) return setError('Enter a time like 19:30.');
          setBusy(true);
          setError(null);
          try {
            onSaved(await store.create({ ...d, start, status: walkIn ? 'seated' : 'confirmed' }));
          } catch (err) {
            setError(errText(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="panel-head">
          <h2>{walkIn ? 'Seat a walk-in' : 'New booking'}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="close" />
          </button>
        </div>
        <div className="seg" role="group" aria-label="Booking type">
          <button type="button" aria-pressed={!walkIn} onClick={() => setD({ ...d, source: 'phone', name: d.name === 'Walk-in' ? '' : d.name })}>
            Phone / in person
          </button>
          <button type="button" aria-pressed={walkIn} onClick={() => setD({ ...d, source: 'walk-in', name: d.name || 'Walk-in' })}>
            Walk-in, seat now
          </button>
        </div>
        <div className="form-grid">
          <label className="field">
            <span>Date</span>
            <input type="date" value={d.date} onChange={(e) => setD({ ...d, date: e.target.value })} />
          </label>
          <label className="field">
            <span>Time</span>
            <input type="time" step={300} value={d.time} onChange={(e) => setD({ ...d, time: e.target.value })} />
          </label>
          <label className="field">
            <span>Guests</span>
            <input type="number" min={1} max={30} value={d.party} onChange={(e) => setD({ ...d, party: Math.max(1, Number(e.target.value) || 1) })} />
          </label>
          <label className="field">
            <span>Name</span>
            <input value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} autoFocus={!walkIn} />
          </label>
          <label className="field">
            <span>Phone {walkIn ? '(optional)' : ''}</span>
            <input type="tel" value={d.phone} onChange={(e) => setD({ ...d, phone: e.target.value })} />
          </label>
          <label className="field">
            <span>Email (optional)</span>
            <input type="email" value={d.email} onChange={(e) => setD({ ...d, email: e.target.value })} />
          </label>
        </div>
        {start !== null && (
          <div className="field">
            <span>Table</span>
            <TablePicker ctx={ctx} date={d.date} start={start} party={d.party} value={d.tableIds} onChange={(tableIds) => setD({ ...d, tableIds })} />
          </div>
        )}
        <NotesFields value={d} onChange={(v) => setD({ ...d, ...v })} />
        {error && (
          <div className="banner error" role="alert">
            {error}
          </div>
        )}
        <div className="actions">
          <button className="btn primary" disabled={busy}>
            {busy ? 'Saving…' : walkIn ? 'Seat now' : 'Add booking'}
          </button>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}
