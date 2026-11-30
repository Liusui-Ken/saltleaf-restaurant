import type { ReactNode } from 'react';
import { RESTAURANT } from '../lib/config.ts';
import { DemoBadge, Leaf, ThemeButton } from '../shared.tsx';
import { href } from '../util.ts';

export function SiteShell({ children, home = false }: { children: ReactNode; home?: boolean }) {
  return (
    <>
      <header className="nav">
        <a className="logo" href={href('/')}>
          <Leaf /> {RESTAURANT.name}
        </a>
        <nav className="nav-links" aria-label="Sections">
          <a href={home ? '#menu' : href('/')} onClick={(e) => home && scrollTo(e, 'menu')}>
            Menu
          </a>
          <a href={home ? '#story' : href('/')} onClick={(e) => home && scrollTo(e, 'story')}>
            Our story
          </a>
          <a href={home ? '#visit' : href('/')} onClick={(e) => home && scrollTo(e, 'visit')}>
            Visit
          </a>
          <a href={href('/manage')}>My booking</a>
        </nav>
        <div className="nav-actions">
          <ThemeButton />
          <a className="btn primary" href={href('/book')}>
            Book a table
          </a>
        </div>
      </header>
      <main>{children}</main>
      <footer className="foot">
        <div className="wrap">
          <div>
            <b>{RESTAURANT.name}</b> · {RESTAURANT.tagline}
            <br />
            {RESTAURANT.address} · {RESTAURANT.phone}
          </div>
          <div>
            <a href={href('/manage')}>Change or cancel a booking</a> · <a href={href('/admin')}>Staff login</a>
            <br />A fictional restaurant built as a portfolio demo.
          </div>
        </div>
      </footer>
      <DemoBadge />
    </>
  );
}

// Section links inside the home page: scroll instead of changing the hash route.
function scrollTo(e: React.MouseEvent, id: string) {
  e.preventDefault();
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
}
