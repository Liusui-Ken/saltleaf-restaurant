import { useState } from 'react';
import { RESTAURANT } from '../lib/config.ts';
import { onlinePartyLimit } from '../lib/engine.ts';
import { addDays, clock, dayName, fmtDate, fmtTime, weekday } from '../lib/time.ts';
import { go, useNow } from '../util.ts';
import { SiteShell } from './SiteShell.tsx';
import { usePublic } from './usePublic.ts';

type Course = 'Small plates' | 'Mains' | 'Sweets' | 'Drinks';
const MENU: Record<Course, { name: string; desc: string; price: number; tags?: string[] }[]> = {
  'Small plates': [
    { name: 'Salt & pepper squid', desc: 'Basil, garlic chips, white pepper salt.', price: 14 },
    { name: 'Oyster omelette', desc: 'Sweet potato starch, chrysanthemum, sweet-chilli glaze.', price: 13 },
    { name: 'Smashed cucumber', desc: 'Black vinegar, chilli oil, toasted sesame.', price: 9, tags: ['VG'] },
    { name: 'Pork belly gua bao', desc: 'Five-spice braise, peanut powder, pickled mustard greens. Two pieces.', price: 15 },
    { name: 'Three-cup mushrooms', desc: 'King oyster, Thai basil, sesame oil, rice wine, soy.', price: 13, tags: ['VG'] },
    { name: 'Popcorn chicken', desc: 'Sweet potato crust, fried basil, plum powder.', price: 12 },
  ],
  Mains: [
    { name: 'Beef noodle soup', desc: 'Twelve-hour broth, braised shank, hand-pulled noodles.', price: 26 },
    { name: 'Sesame oil chicken', desc: 'Old ginger, rice wine, jasmine rice.', price: 24, tags: ['GF'] },
    { name: 'Whole steamed sea bass', desc: 'Scallion, ginger, soy, sizzling oil. For two.', price: 48, tags: ['GF'] },
    { name: 'Lu rou fan', desc: 'Braised pork over rice, soy egg, pickled radish.', price: 19 },
    { name: 'Charred cabbage', desc: 'Fermented bean curd butter, crispy shallot.', price: 18, tags: ['V'] },
    { name: 'Short rib, shacha glaze', desc: 'Grilled over charcoal, pickled pear, lettuce cups.', price: 34 },
  ],
  Sweets: [
    { name: 'Mango shaved snow', desc: 'Milk ice, fresh mango, passion fruit, condensed milk.', price: 12, tags: ['V'] },
    { name: 'Peanut mochi', desc: 'Warm, rolled to order, black sesame.', price: 10, tags: ['V'] },
    { name: 'Oolong panna cotta', desc: 'Roasted oolong, brown sugar, puffed rice.', price: 11, tags: ['GF'] },
  ],
  Drinks: [
    { name: 'Plum highball', desc: 'Salted plum, Japanese whisky, soda.', price: 14 },
    { name: 'Kaoliang sour', desc: 'Sorghum spirit, lemon, egg white, bitters.', price: 15 },
    { name: 'High-mountain oolong', desc: 'Alishan, brewed gongfu-style, refills on us.', price: 8, tags: ['0%'] },
    { name: 'Winter melon tea', desc: 'House-made, lightly sweet, served iced.', price: 6, tags: ['0%'] },
  ],
};

function HeroArt() {
  // A bowl of noodle soup, seen from above.
  return (
    <svg className="hero-art" viewBox="0 0 400 400" aria-hidden="true">
      <circle cx="200" cy="200" r="182" fill="#e9dccb" opacity="0.1" />
      <circle cx="200" cy="200" r="150" fill="#f2e8dc" />
      <circle cx="200" cy="200" r="128" fill="#7a3b1d" />
      <circle cx="200" cy="200" r="128" fill="url(#broth)" />
      <g fill="none" stroke="#f4d9a6" strokeWidth="7" strokeLinecap="round" opacity="0.9">
        <path d="M110 230c40-30 80 30 120 0s70-20 70-20" />
        <path d="M105 205c45-28 85 28 125-2s65-18 75-14" />
        <path d="M120 255c40-22 70 20 110-4s50-10 60-6" />
      </g>
      <g fill="#5a2a13">
        <rect x="150" y="120" width="58" height="40" rx="12" transform="rotate(-18 179 140)" />
        <rect x="205" y="128" width="54" height="38" rx="12" transform="rotate(14 232 147)" />
      </g>
      <g fill="#8fbf5a">
        <circle cx="252" cy="208" r="9" />
        <circle cx="268" cy="224" r="7" />
        <circle cx="244" cy="230" r="6" />
        <circle cx="146" cy="176" r="7" />
        <circle cx="160" cy="190" r="5" />
      </g>
      <ellipse cx="282" cy="160" rx="26" ry="20" fill="#fff8e6" />
      <ellipse cx="282" cy="160" rx="11" ry="9" fill="#f2b232" />
      <g stroke="#e9dccb" strokeWidth="9" strokeLinecap="round">
        <line x1="80" y1="350" x2="330" y2="80" />
        <line x1="104" y1="364" x2="350" y2="98" />
      </g>
      <defs>
        <radialGradient id="broth" cx="0.4" cy="0.35" r="0.8">
          <stop offset="0" stopColor="#c46a32" />
          <stop offset="1" stopColor="#7a3b1d" />
        </radialGradient>
      </defs>
    </svg>
  );
}

export function Home() {
  const { ctx } = usePublic();
  const [course, setCourse] = useState<Course>('Small plates');
  const now = useNow(60_000);
  // The restaurant's today, not the visitor's: a guest abroad may already be on tomorrow.
  const today = clock(now, ctx?.settings.timeZone).date;
  const [party, setParty] = useState(2);
  const [picked, setDate] = useState<string>();
  const date = picked ?? today;
  const max = ctx ? onlinePartyLimit(ctx) : 8;

  return (
    <SiteShell home>
      <section className="hero">
        <div className="wrap hero-inner">
          <div>
            <p className="eyebrow">{RESTAURANT.tagline} · Portside</p>
            <h1>Night-market flavours, slow-cooked and served at the table.</h1>
            <p className="lead">Small plates to share, a twelve-hour beef noodle soup, and the best oolong in the harbour. Book in under a minute, and choose your exact table.</p>
            <form
              className="quick"
              onSubmit={(e) => {
                e.preventDefault();
                go('/book', { party, date });
              }}
            >
              <label className="field">
                <span>Guests</span>
                <select value={party} onChange={(e) => setParty(Number(e.target.value))}>
                  {Array.from({ length: max }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      {n} {n === 1 ? 'guest' : 'guests'}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Date</span>
                <input type="date" value={date} min={today} onChange={(e) => e.target.value && setDate(e.target.value)} />
              </label>
              <button className="btn primary big" type="submit">
                Find a table
              </button>
            </form>
          </div>
          <HeroArt />
        </div>
      </section>

      <section className="section wrap" id="menu">
        <div className="section-head">
          <div>
            <h2>The menu</h2>
            <p className="muted" style={{ margin: '4px 0 0' }}>
              Made to share. Most guests order two or three small plates and a main each.
            </p>
          </div>
          <div className="seg" role="tablist" aria-label="Courses">
            {(Object.keys(MENU) as Course[]).map((c) => (
              <button key={c} role="tab" aria-selected={course === c} aria-pressed={course === c} onClick={() => setCourse(c)}>
                {c}
              </button>
            ))}
          </div>
        </div>
        <div className="menu-grid" role="tabpanel" aria-label={course}>
          {MENU[course].map((d) => (
            <div className="dish" key={d.name}>
              <h3>
                {d.name}
                {d.tags && (
                  <span className="tags">
                    {d.tags.map((t) => (
                      <span className="tag" key={t}>
                        {t}
                      </span>
                    ))}
                  </span>
                )}
              </h3>
              <span className="price">${d.price}</span>
              <p>{d.desc}</p>
            </div>
          ))}
        </div>
        <p className="small muted">V vegetarian · VG vegan · GF gluten free · 0% alcohol free. Tell us about allergies when you book.</p>
      </section>

      <section className="section wrap" id="story">
        <div className="story">
          <div>
            <h2>From a night-market stall to Harbor Lane</h2>
            <p>Saltleaf started as a two-wok stall selling popcorn chicken after midnight. Ten years on, the woks are bigger but the idea is the same: cook the food we grew up with, properly, and serve it while it is still too hot to eat.</p>
            <p>Our broth simmers from morning service, our noodles are pulled to order, and our tea is sourced from a single family farm in Alishan.</p>
          </div>
          <div className="facts">
            <div>
              <b>12 h</b>
              <span className="small muted">beef broth</span>
            </div>
            <div>
              <b>64</b>
              <span className="small muted">seats, 4 areas</span>
            </div>
            <div>
              <b>2016</b>
              <span className="small muted">first stall</span>
            </div>
          </div>
        </div>
      </section>

      <section className="section wrap" id="visit">
        <div className="section-head">
          <h2>Visit us</h2>
        </div>
        <div className="visit">
          <div className="card">
            <h3>Opening hours</h3>
            <table className="hours">
              <tbody>
                {[1, 2, 3, 4, 5, 6, 0].map((d) => {
                  const svs = ctx?.settings.week[d] ?? [];
                  return (
                    <tr key={d} className={weekday(today) === d ? 'today' : undefined}>
                      <td>{dayName(d, true)}</td>
                      <td>{svs.length ? svs.map((s) => `${fmtTime(s.open)} – ${fmtTime(s.lastSeating)}`).join(', ') : 'Closed'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="small muted">Times are first and last seating.</p>
            {ctx && <UpcomingClosures closed={ctx.settings.closedDates} today={today} />}
          </div>
          <div className="card">
            <h3>Find us</h3>
            <p style={{ margin: 0 }}>{RESTAURANT.address}</p>
            <p className="muted small">Five minutes from Portside ferry terminal. Street parking after 6 pm.</p>
            <p style={{ margin: '8px 0 0' }}>
              <a href={`tel:${RESTAURANT.phone.replace(/\D/g, '')}`}>{RESTAURANT.phone}</a>
              <br />
              <a href={`mailto:${RESTAURANT.email}`}>{RESTAURANT.email}</a>
            </p>
          </div>
          <div className="card">
            <h3>Groups & private dining</h3>
            <p className="muted small" style={{ marginTop: 0 }}>
              Up to {max} guests can book online. For larger parties, set menus or the whole room, call us and we will plan it with you.
            </p>
            <button className="btn primary" onClick={() => go('/book', { party: Math.min(4, max), date: addDays(today, 1) })}>
              Book a table
            </button>
          </div>
        </div>
      </section>
    </SiteShell>
  );
}

function UpcomingClosures({ closed, today }: { closed: string[]; today: string }) {
  const soon = closed.filter((d) => d >= today).slice(0, 3);
  if (!soon.length) return null;
  return <p className="small muted">Closed {soon.map((d) => fmtDate(d)).join(', ')}.</p>;
}
