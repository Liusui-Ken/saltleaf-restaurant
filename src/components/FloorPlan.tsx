import type { Floor, Table } from '../lib/types.ts';

export interface TableLook {
  className: string;
  /** Second line under the table name (seats, or a guest name in the staff view). */
  sub?: string;
  title?: string;
  onClick?: () => void;
}

/** The dining room drawn to scale. Callers decide how each table looks and what a click does. */
export function FloorPlan({ floor, look, label }: { floor: Floor; look: (t: Table) => TableLook; label: string }) {
  return (
    <svg className="floor" viewBox="0 0 1000 640" role="group" aria-label={label}>
      <rect className="room" x="20" y="14" width="960" height="456" rx="14" />
      <line className="window-line" x1="40" y1="16" x2="580" y2="16" />
      <rect className="counter" x="780" y="40" width="54" height="390" rx="10" />
      <rect className="patio-zone" x="20" y="490" width="640" height="136" rx="14" />
      <text className="zone-label" x="40" y="138">Dining room</text>
      <text className="zone-label" x="610" y="38" textAnchor="end">Window</text>
      <text className="zone-label" x="807" y="455" textAnchor="middle">Counter</text>
      <text className="zone-label" x="640" y="514" textAnchor="end">Patio</text>
      {floor.tables.map((t) => {
        const l = look(t);
        const cx = t.x + t.w / 2;
        const cy = t.y + t.h / 2;
        const interactive = !!l.onClick;
        return (
          <g
            key={t.id}
            className={`tbl ${l.className}`}
            onClick={l.onClick}
            role={interactive ? 'button' : undefined}
            tabIndex={interactive ? 0 : undefined}
            aria-label={l.title ?? `Table ${t.id}`}
            onKeyDown={(e) => {
              if (interactive && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                l.onClick!();
              }
            }}
          >
            {l.title && <title>{l.title}</title>}
            {t.shape === 'round' ? (
              <ellipse cx={cx} cy={cy} rx={t.w / 2} ry={t.h / 2} />
            ) : (
              <rect x={t.x} y={t.y} width={t.w} height={t.h} rx="10" />
            )}
            <text x={cx} y={l.sub ? cy - 9 : cy}>{t.id}</text>
            {l.sub && (
              <text className={l.sub.match(/^\d/) ? 'seats' : 'who'} x={cx} y={cy + 13}>
                {l.sub.length > 11 ? l.sub.slice(0, 10) + '…' : l.sub}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
