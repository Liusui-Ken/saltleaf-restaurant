import { useMemo } from 'react';
import { dateState, dayLoad, daySlots, nextOpenDays, onlinePartyLimit, type Ctx } from '../lib/engine.ts';
import { addDays, clock, fmtDate, fmtTime, parseDate } from '../lib/time.ts';
import { AREA_LABEL, AREAS, type Area } from '../lib/types.ts';

export interface Pick {
  party: number;
  date: string;
  start: number | null;
  area: Area | 'any';
}

const DAYS_SHOWN = 21;

/** Party size, date strip, seating area and time slots: the heart of the booking screen. */
export function SlotPicker({
  ctx,
  value,
  onChange,
  now,
  ignoreId,
  showArea = true,
  onCall,
}: {
  ctx: Ctx;
  value: Pick;
  onChange: (p: Pick) => void;
  now: Date;
  ignoreId?: string;
  showArea?: boolean;
  onCall?: () => void;
}) {
  const s = ctx.settings;
  const limit = onlinePartyLimit(ctx);
  const today = clock(now, s.timeZone).date;
  const days = useMemo(() => Array.from({ length: DAYS_SHOWN }, (_, i) => addDays(today, i)), [today]);
  const slots = daySlots(ctx, value.date, value.party, value.area, now, ignoreId);
  const services = [...new Set(slots.map((x) => x.service))];
  const anyFree = slots.some((x) => x.available);
  const st = dateState(s, value.date, now);
  const alternatives = anyFree || st === 'past' ? [] : nextOpenDays(ctx, value.date, value.party, value.area, now);
  const set = (p: Partial<Pick>) => onChange({ ...value, start: null, ...p });
  const maxDate = addDays(today, s.bookingWindowDays);

  return (
    <div>
      <div className="label" id="party-label">Guests</div>
      <div className="chips" role="group" aria-labelledby="party-label">
        {Array.from({ length: limit }, (_, i) => i + 1).map((n) => (
          <button key={n} className="chip" aria-pressed={value.party === n} onClick={() => set({ party: n })}>
            {n}
          </button>
        ))}
        {onCall && (
          <button className="chip" onClick={onCall}>
            {limit + 1}+
          </button>
        )}
      </div>

      <div className="label" id="date-label">
        Date
      </div>
      <div className="days" role="group" aria-labelledby="date-label">
        {days.map((d) => {
          const open = dateState(s, d, now) === 'ok';
          const load = open ? dayLoad(ctx, d) : 0;
          const dt = parseDate(d);
          return (
            <button
              key={d}
              className="day"
              aria-pressed={value.date === d}
              disabled={!open}
              onClick={() => set({ date: d })}
              title={open ? (load > 0.7 ? 'Filling fast' : fmtDate(d)) : 'Closed'}
            >
              <span>{d === today ? 'Today' : fmtDate(d).split(',')[0]}</span>
              <b>{dt.getDate()}</b>
              <span>{open ? fmtDate(d, { weekday: false }).split(' ')[0] : 'Closed'}</span>
              {open && (
                <span className="load" aria-hidden="true">
                  <i style={{ width: `${Math.round(load * 100)}%` }} />
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className="small muted" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <label htmlFor="other-date">Another date:</label>
        <input
          id="other-date"
          className="input"
          type="date"
          style={{ width: 170, padding: '5px 8px', fontSize: 14 }}
          min={today}
          max={maxDate}
          value={value.date}
          onChange={(e) => e.target.value && set({ date: e.target.value })}
        />
        <span>Bar under each day shows how booked it is.</span>
      </div>

      {showArea && (
        <>
          <div className="label" id="area-label">
            Seating
          </div>
          <div className="seg" role="group" aria-labelledby="area-label">
            <button aria-pressed={value.area === 'any'} onClick={() => set({ area: 'any' })}>
              Any table
            </button>
            {AREAS.map((a) => (
              <button key={a} aria-pressed={value.area === a} disabled={s.closedAreas.includes(a)} onClick={() => set({ area: a })} title={s.closedAreas.includes(a) ? 'Closed for now' : undefined}>
                {AREA_LABEL[a]}
              </button>
            ))}
          </div>
        </>
      )}

      <div className="label">Time · {fmtDate(value.date)}</div>
      {st === 'closed' && <div className="empty">We’re closed on {fmtDate(value.date)}. Please pick another day.</div>}
      {st === 'too-far' && <div className="empty">We take bookings up to {s.bookingWindowDays} days ahead.</div>}
      {st === 'past' && <div className="empty">That date has passed.</div>}
      {st === 'ok' && (
        <div className="services">
          {services.map((sv) => (
            <div key={sv}>
              <div className="service-name">{sv}</div>
              <div className="slots" role="group" aria-label={`${sv} times`}>
                {slots
                  .filter((x) => x.service === sv)
                  .map((x) => (
                    <button
                      key={x.start}
                      className="chip"
                      disabled={!x.available}
                      aria-pressed={value.start === x.start}
                      onClick={() => onChange({ ...value, start: x.start })}
                      title={x.reason === 'full' ? 'Fully booked' : x.reason === 'soon' ? 'Too soon to book online, please call' : x.reason === 'past' ? 'Already passed' : undefined}
                    >
                      {fmtTime(x.start)}
                    </button>
                  ))}
              </div>
            </div>
          ))}
          {!anyFree && (
            <div className="empty">
              {slots.length && slots.every((x) => x.reason !== 'full')
                ? 'Online booking for today has closed.'
                : `No tables left for ${value.party} ${value.area === 'any' ? '' : `in the ${AREA_LABEL[value.area].toLowerCase()} `}on this day.`}
              {alternatives.length > 0 && (
                <>
                  <div style={{ marginTop: 6 }}>These days still have room:</div>
                  <div className="chips">
                    {alternatives.map((d) => (
                      <button key={d} className="chip" onClick={() => set({ date: d })}>
                        {fmtDate(d)}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
