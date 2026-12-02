import { useEffect, useMemo, useState } from 'react';
import { addDays, fmtDate, fmtTime } from '../lib/time.ts';
import type { Booking, Status } from '../lib/types.ts';
import { Icon, StatusBadge } from '../shared.tsx';
import { download, errText, STATUS_LABEL, store } from '../util.ts';

type Range = 'day' | 'week' | 'past';
const RANGES: [Range, string][] = [
  ['day', 'This day'],
  ['week', 'Next 7 days'],
  ['past', 'Past 14 days'],
];

const csvCell = (v: string | number) => {
  const s = String(v);
  // Quote anything with separators, and defuse formulas so the file is safe to open in Excel.
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function BookingList({ date, onSelect, onBookings }: { date: string; onSelect: (b: Booking) => void; onBookings: (bs: Booking[]) => void }) {
  const [range, setRange] = useState<Range>('day');
  const [status, setStatus] = useState<Status | 'all'>('all');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<Booking[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [from, to] = range === 'day' ? [date, date] : range === 'week' ? [date, addDays(date, 6)] : [addDays(date, -14), addDays(date, -1)];
  useEffect(() => {
    let live = true;
    store
      .bookings(from, to)
      .then((bs) => {
        if (!live) return;
        setRows(bs);
        onBookings(bs);
      })
      .catch((e) => live && setError(errText(e)));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (rows ?? [])
      .filter((b) => status === 'all' || b.status === status)
      .filter((b) => !needle || [b.name, b.phone, b.email, b.code, b.notes, b.staffNotes, b.tableIds.join(' ')].some((s) => s.toLowerCase().includes(needle)))
      .sort((a, b) => (a.date === b.date ? a.start - b.start : a.date < b.date ? -1 : 1));
  }, [rows, status, q]);

  const exportCsv = () => {
    const head = ['Date', 'Time', 'Name', 'Guests', 'Tables', 'Status', 'Source', 'Phone', 'Email', 'Occasion', 'Guest requests', 'Staff notes', 'Code'];
    const lines = shown.map((b) => [b.date, fmtTime(b.start), b.name, b.party, b.tableIds.join('+'), b.status, b.source, b.phone, b.email, b.occasion, b.notes, b.staffNotes, b.code].map(csvCell).join(','));
    download(`saltleaf-bookings-${from}${to !== from ? '-to-' + to : ''}.csv`, '﻿' + [head.join(','), ...lines].join('\r\n'), 'text/csv');
  };

  return (
    <div className="card" style={{ padding: 0 }}>
      <div className="toolbar" style={{ padding: 12, borderBottom: '1px solid var(--border)' }}>
        <div className="seg" role="group" aria-label="Range">
          {RANGES.map(([r, l]) => (
            <button key={r} aria-pressed={range === r} onClick={() => setRange(r)}>
              {l}
            </button>
          ))}
        </div>
        <select className="input" style={{ width: 150 }} aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as Status | 'all')}>
          <option value="all">All statuses</option>
          {(Object.keys(STATUS_LABEL) as Status[]).map((s) => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]}
            </option>
          ))}
        </select>
        <input className="input" style={{ width: 220 }} type="search" placeholder="Search name, phone, code…" aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="grow" />
        <span className="small muted">
          {shown.length} bookings · {shown.filter((b) => b.status !== 'cancelled' && b.status !== 'no-show').reduce((n, b) => n + b.party, 0)} guests
        </span>
        <button className="btn" onClick={exportCsv} disabled={!shown.length}>
          <Icon name="download" /> CSV
        </button>
      </div>
      {error && (
        <div className="banner error" style={{ margin: 12 }}>
          {error}
        </div>
      )}
      <div className="list-wrap">
        <table className="list">
          <thead>
            <tr>
              {range !== 'day' && <th>Date</th>}
              <th>Time</th>
              <th>Name</th>
              <th className="num">Guests</th>
              <th>Table</th>
              <th>Status</th>
              <th>Source</th>
              <th>Phone</th>
              <th>Notes</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((b) => (
              <tr key={b.id} onClick={() => onSelect(b)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && onSelect(b)}>
                {range !== 'day' && <td>{fmtDate(b.date)}</td>}
                <td>{fmtTime(b.start)}</td>
                <td>
                  <b style={{ fontWeight: 600 }}>{b.name}</b>
                  {b.occasion && <span className="tag" style={{ marginLeft: 6 }}>{b.occasion}</span>}
                </td>
                <td className="num">{b.party}</td>
                <td>{b.tableIds.join(' + ')}</td>
                <td>
                  <StatusBadge s={b.status} />
                </td>
                <td className="muted">{b.source}</td>
                <td className="muted">{b.phone}</td>
                <td className="notes">
                  {b.notes}
                  {b.staffNotes && (
                    <div className="muted">
                      <b>Staff:</b> {b.staffNotes}
                    </div>
                  )}
                </td>
              </tr>
            ))}
            {rows && !shown.length && (
              <tr>
                <td colSpan={9} className="muted" style={{ textAlign: 'center', padding: 28 }}>
                  No bookings match.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
