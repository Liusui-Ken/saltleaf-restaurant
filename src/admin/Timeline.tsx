import { useEffect, useRef } from 'react';
import { servicesOn, type Ctx } from '../lib/engine.ts';
import { clock, fmtTime } from '../lib/time.ts';
import { AREA_LABEL, AREAS, type Booking } from '../lib/types.ts';

const PX = 2; // pixels per minute

/** Tables down the side, time across: every booking as a bar, with the cleaning buffer after it. */
export function Timeline({
  ctx,
  date,
  day,
  now,
  selId,
  onSelect,
  onEmpty,
}: {
  ctx: Ctx;
  date: string;
  day: Booking[];
  now: Date;
  selId: string | null;
  onSelect: (b: Booking) => void;
  onEmpty: (tableId: string, start: number) => void;
}) {
  const svs = servicesOn(ctx.settings, date);
  const maxTurn = Math.max(...ctx.settings.turnTimes.map((t) => t.minutes));
  const latest = day.reduce((m, b) => Math.max(m, b.start + b.duration), 0);
  const from = Math.floor(Math.min(svs[0]?.open ?? 17 * 60, ...day.map((b) => b.start)) / 60) * 60 - 30;
  const to = Math.min(1440, Math.ceil(Math.max(svs.length ? svs[svs.length - 1].lastSeating + maxTurn : 23 * 60, latest) / 60) * 60);
  const width = (to - from) * PX;
  const x = (m: number) => (m - from) * PX;
  const hours: number[] = [];
  for (let h = Math.ceil(from / 60); h * 60 <= to; h++) hours.push(h * 60);
  const here = clock(now, ctx.settings.timeZone);
  const isToday = date === here.date;
  const nowMin = here.minutes;
  const shown = day.filter((b) => b.status !== 'cancelled');

  // Closed stretches inside the visible range (e.g. between lunch and dinner).
  const open = svs.map((s) => [s.open, s.lastSeating + 60]);
  const closed: [number, number][] = [];
  let c = from;
  for (const [a, b] of open) {
    if (a > c) closed.push([c, a]);
    c = Math.max(c, b);
  }
  if (c < to) closed.push([c, to]);

  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Open scrolled to "now" (or the start of dinner) so the useful part is on screen.
    const el = box.current;
    if (!el) return;
    const target = isToday ? nowMin - 60 : (svs[svs.length - 1]?.open ?? from) - 30;
    el.scrollLeft = Math.max(0, x(target));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date]);

  return (
    <div className="card tl" ref={box} role="region" aria-label="Bookings timeline" tabIndex={0}>
      <div className="tl-grid" style={{ width: width + 88 }}>
        <div className="tl-head">
          <div className="tl-corner" />
          <div className="tl-hours" style={{ width }}>
            {hours.map((h) => (
              <span key={h} style={{ left: x(h) }}>
                {fmtTime(h).replace(':00', '')}
              </span>
            ))}
          </div>
        </div>
        {AREAS.map((area) => {
          const tables = ctx.floor.tables.filter((t) => t.area === area);
          return (
            <div key={area}>
              <div className="tl-area">
                {AREA_LABEL[area]}
                {ctx.settings.closedAreas.includes(area) ? ' · closed online' : ''}
              </div>
              {tables.map((t) => (
                <div className="tl-row" key={t.id}>
                  <div className="tl-label">
                    {t.id}
                    <small>{t.seats} seats</small>
                  </div>
                  <div
                    className="tl-lane"
                    style={{ width }}
                    title={`Click an empty spot to book ${t.id}`}
                    onClick={(e) => {
                      if (e.target !== e.currentTarget) return;
                      const rect = e.currentTarget.getBoundingClientRect();
                      const m = from + (e.clientX - rect.left) / PX;
                      onEmpty(t.id, Math.floor(m / 15) * 15);
                    }}
                  >
                    {closed.map(([a, b]) => (
                      <div key={a} className="closed" style={{ left: x(a), width: (b - a) * PX }} />
                    ))}
                    {hours.map((h) => (
                      <div key={h} className="tick" style={{ left: x(h) }} />
                    ))}
                    {shown
                      .filter((b) => b.tableIds.includes(t.id))
                      .map((b) => (
                        <button
                          key={b.id}
                          className={`blk ${b.status}${b.id === selId ? ' sel' : ''}`}
                          style={{ left: x(b.start), width: Math.max(28, b.duration * PX - 2) }}
                          onClick={() => onSelect(b)}
                          title={`${fmtTime(b.start)} · ${b.name} · ${b.party} guests · ${b.status}${b.notes ? ' · ' + b.notes : ''}${b.staffNotes ? ' · Staff: ' + b.staffNotes : ''}`}
                        >
                          <b>{b.name.split(' ')[0]}</b> {b.party}
                          {b.tableIds.length > 1 ? ' ⧉' : ''}
                          <br />
                          <span className="muted">{fmtTime(b.start)}</span>
                          {b.occasion ? ' · ' + b.occasion : ''}
                          {b.notes || b.staffNotes ? ' · ✎' : ''}
                        </button>
                      ))}
                  </div>
                </div>
              ))}
            </div>
          );
        })}
        {isToday && nowMin >= from && nowMin <= to && <div className="now-line" style={{ left: 88 + x(nowMin) }} />}
      </div>
    </div>
  );
}
