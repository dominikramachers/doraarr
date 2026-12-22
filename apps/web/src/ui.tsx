import type { CSSProperties, ReactNode } from 'react';

interface ServiceDef {
  label: string;
  role: string;
  color: string;
}

/** Die angebundenen Dienste: Anzeigename, Aufgabe und Markenfarbe (für Leuchtrand und Glow). */
const DEFS = {
  radarr: { label: 'Radarr', role: 'Filme', color: '#ffc230' },
  sonarr: { label: 'Sonarr', role: 'Serien', color: '#35c5f4' },
  prowlarr: { label: 'Prowlarr', role: 'Indexer', color: '#e66001' },
  sabnzbd: { label: 'SABnzbd', role: 'Usenet-Downloads', color: '#ffb300' },
  seerr: { label: 'Seerr', role: 'Anfragen', color: '#8b7cf6' },
  jellyfin: { label: 'Jellyfin', role: 'Mediathek', color: '#00a4dc' },
} as const;

export type ServiceId = keyof typeof DEFS;
/** Nach Textschlüssel indizierbar, weil die IDs aus der API als Text kommen. */
export const SERVICES: Record<string, ServiceDef> = DEFS;
export const SERVICE_IDS = Object.keys(DEFS) as ServiceId[];

export function isService(id: string): id is ServiceId {
  return Object.hasOwn(DEFS, id);
}

/** Setzt die Markenfarbe eines Dienstes als CSS-Variable --brand. */
export function brandStyle(id: string): CSSProperties {
  return { '--brand': isService(id) ? SERVICES[id].color : '#8b93b8' } as CSSProperties;
}

export function ServiceIcon({ id, size = 24 }: { id: string; size?: number }) {
  if (!isService(id)) return null;
  return <img className='svc' src={'/icons/' + id + '.svg'} width={size} height={size} alt='' draggable={false} />;
}

const PATHS = {
  grid: 'M4 4h7v9H4z M13 4h7v5h-7z M13 11h7v9h-7z M4 15h7v5H4z',
  grid2: 'M4 4h7v7H4z M13 4h7v7h-7z M4 13h7v7H4z M13 13h7v7h-7z',
  list: 'M8 6h12 M8 12h12 M8 18h12 M4 6h.01 M4 12h.01 M4 18h.01',
  film: 'M4 4h16v16H4z M8 4v16 M16 4v16 M4 8h4 M4 12h4 M4 16h4 M16 8h4 M16 12h4 M16 16h4',
  tv: 'M3 7h18v12H3z M8 3l4 4 4-4',
  sliders: 'M4 7h9 M17 7h3 M4 17h3 M11 17h9 M13 7a2 2 0 1 0 4 0a2 2 0 1 0-4 0 M7 17a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 20c0-4 4-6 8-6s8 2 8 6',
  users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z M2.5 20c0-3.6 2.9-5.5 6.5-5.5s6.5 1.9 6.5 5.5 M16 4.5a3.5 3.5 0 0 1 0 6.6 M18 14.7c2.2.6 3.5 2.3 3.5 5.3',
  plug: 'M9 3v5 M15 3v5 M6 8h12v3a6 6 0 0 1-12 0z M12 17v4',
  key: 'M8 11a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M11 12l9-9 M16 7l3 3 M14 9l2 2',
  server: 'M4 5h16v6H4z M4 13h16v6H4z M8 8h.01 M8 16h.01',
  scroll: 'M7 4h10a2 2 0 0 1 2 2v14H9a2 2 0 0 1-2-2V4z M7 4a2 2 0 0 0-2 2v2h2 M11 9h5 M11 13h5',
  logout: 'M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4 M15 8l4 4-4 4 M19 12H9',
  eye: 'M2.5 12c1-2 4.5-6 9.5-6s8.5 4 9.5 6c-1 2-4.5 6-9.5 6s-8.5-4-9.5-6z M12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  eyeoff: 'M3 3l18 18 M10.6 6.2A9 9 0 0 1 12 6c5 0 8.5 4 9.5 6a14 14 0 0 1-3 3.8 M6.5 7.5C4.5 9 3.3 10.8 2.5 12c1 2 4.5 6 9.5 6 1.3 0 2.5-.3 3.5-.7',
  drive: 'M3 14h18v5H3z M3 14l3-8h12l3 8 M7 16.5h.01',
  download: 'M12 4v11 M7 11l5 5 5-5 M5 20h14',
  inbox: 'M4 13l2-8h12l2 8v6H4z M4 13h5a3 3 0 0 0 6 0h5',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  broom: 'M20 4l-7.5 7.5 M9.5 9.5l5 5 M9.5 9.5C8 11 6 11.5 3.5 11.5c.5 4.5 4.5 8.5 9 9 0-2.5.5-4.5 2-6 M6.5 15l2.5-2.5 M9.5 18l2-2',
  alert: 'M12 4l9 16H3z M12 10v4 M12 17h.01',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 11v5 M12 8h.01',
  refresh: 'M20 11a8 8 0 0 0-14-4L4 9 M4 4v5h5 M4 13a8 8 0 0 0 14 4l2-2 M20 20v-5h-5',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z M20 20l-4-4',
  copy: 'M9 9h10v11H9z M5 15V4h10',
  more: 'M4 12a1 1 0 1 0 2 0a1 1 0 1 0-2 0 M11 12a1 1 0 1 0 2 0a1 1 0 1 0-2 0 M18 12a1 1 0 1 0 2 0a1 1 0 1 0-2 0',
  bolt: 'M13 3L5 14h6l-1 7 8-11h-6z',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg className='ico' width={size} height={size} viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth={1.7} strokeLinecap='round' strokeLinejoin='round' aria-hidden='true'>
      <path d={PATHS[name]} />
    </svg>
  );
}

export const ROLE_LABEL: Record<string, string> = { admin: 'Admin', manager: 'Verwalter', viewer: 'Betrachter' };

/** Runder Avatar mit Initialen; der Ring richtet sich nach der Rolle. */
export function Avatar({ name, role, size = 38 }: { name: string; role?: string; size?: number }) {
  const initials = name
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
  return (
    <span className={'av ' + (role ?? '')} style={{ width: size, height: size, fontSize: size * 0.4 }} aria-hidden='true'>
      {initials || '?'}
    </span>
  );
}

/** Kopfbereich jeder Seite: Zeile in Kapitälchen, Titel in Serifenschrift, Filmperforation darunter. */
export function PageHero({ eyebrow, title, lead, aside }: { eyebrow: string; title: ReactNode; lead?: ReactNode; aside?: ReactNode }) {
  return (
    <header className='hero'>
      <div className='hero-row'>
        <div className='hero-text'>
          <div className='eyebrow'>{eyebrow}</div>
          <h1>{title}</h1>
          {lead && <p>{lead}</p>}
        </div>
        {aside && <div className='hero-aside'>{aside}</div>}
      </div>
      <div className='sprockets' aria-hidden='true' />
    </header>
  );
}
