import { useCallback, useEffect, useState } from 'react';
import { api, type Me } from './api';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Catalog from './pages/Catalog';
import Requests from './pages/Requests';
import Downloads from './pages/Downloads';
import Views from './pages/Views';
import Calendar from './pages/Calendar';
import Hygiene from './pages/Hygiene';
import Settings from './pages/Settings';
import MfaCard from './pages/Mfa';
import { Toasts } from './pages/actions';
import { Avatar, Icon, ROLE_LABEL, type IconName } from './ui';
import { Sheet } from './sheet';
import './shell.css';

const ROUTES: Array<[string, string, IconName]> = [
  ['dashboard', 'Übersicht', 'grid'],
  ['katalog', 'Katalog', 'film'],
  ['anfragen', 'Anfragen', 'inbox'],
  ['downloads', 'Downloads', 'download'],
  ['views', 'Views', 'eye'],
  ['kalender', 'Kalender', 'list'],
  ['hygiene', 'Hygiene', 'broom'],
  ['einstellungen', 'Einstellungen', 'sliders'],
];

// Auf dem Handy stehen nur diese in der Leiste, der Rest unter „Mehr“
const PRIMARY = ['dashboard', 'katalog', 'anfragen', 'downloads'];

/** Der Teil nach dem Fragezeichen trägt Filter (z. B. #/katalog?played=never) und gehört nicht zur Seite. */
function routeOf(hash: string): string {
  return hash.replace(/^#\/?/, '').split('?')[0] || 'dashboard';
}

export default function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [hash, setHash] = useState(location.hash);
  const [version, setVersion] = useState('');
  const route = routeOf(hash);
  const [more, setMore] = useState(false);
  useEffect(() => setMore(false), [hash]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const signedIn = !!me && !me.mustSetupMfa;
  useEffect(() => {
    if (!signedIn) return;
    let alive = true;
    const tick = () => {
      if (document.hidden) return;
      api<{ requests: number | null; downloads: number | null }>('/nav/counts')
        .then((r) => alive && setCounts({ anfragen: Number(r.requests) || 0, downloads: Number(r.downloads) || 0 }))
        .catch(() => {});
    };
    tick();
    const timer = setInterval(tick, 10_000);
    window.addEventListener('managarr:changed', tick);
    document.addEventListener('visibilitychange', tick);
    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener('managarr:changed', tick);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [signedIn, hash]);

  const load = useCallback(() => {
    api<{ user: Me | null }>('/auth/me')
      .then((r) => setMe(r.user))
      .catch(() => setMe(null));
  }, []);

  useEffect(() => {
    load();
    const onUnauth = () => setMe(null);
    const onHash = () => setHash(location.hash);
    window.addEventListener('managarr:unauth', onUnauth);
    window.addEventListener('hashchange', onHash);
    return () => {
      window.removeEventListener('managarr:unauth', onUnauth);
      window.removeEventListener('hashchange', onHash);
    };
  }, [load]);

  useEffect(() => {
    fetch('/healthz')
      .then((r) => r.json())
      .then((j) => setVersion(String(j.version ?? '')))
      .catch(() => {});
  }, []);

  if (me === undefined) return <div className='center muted'>Lade …</div>;
  if (!me) return <Login onLogin={load} />;

  const logout = () => {
    api('/auth/logout', { method: 'POST' }).finally(() => setMe(null));
  };
  const name = me.displayName || me.username;
  if (me.mustSetupMfa) {
    return (
      <div className='center'>
        <div style={{ width: 'min(460px, 100%)', display: 'grid', gap: 12 }}>
          <p className='muted'>Für Admins ist ein zweiter Faktor Pflicht. Richte ihn ein, um weiterzuarbeiten.</p>
          <MfaCard me={me} onDone={load} />
          <button className='ghost' onClick={logout}>
            Abmelden
          </button>
        </div>
        <Toasts />
      </div>
    );
  }

  const page =
    route === 'katalog' ? (
      <Catalog key={hash} me={me} />
    ) : route === 'anfragen' ? (
      <Requests me={me} />
    ) : route === 'downloads' ? (
      <Downloads me={me} />
    ) : route === 'views' ? (
      <Views />
    ) : route === 'kalender' ? (
      <Calendar me={me} />
    ) : route === 'hygiene' ? (
      <Hygiene key={hash} me={me} />
    ) : route === 'aufraeumen' ? (
      // alter Link: Aufräumen ist jetzt ein Reiter der Hygiene
      <Hygiene key={hash} me={me} tab='aufraeumen' />
    ) : route === 'einstellungen' ? (
      <Settings me={me} />
    ) : (
      <Dashboard me={me} />
    );
  const active = route === 'aufraeumen' ? 'hygiene' : route;

  return (
    <div className='shell'>
      <aside className='side'>
        <div className='brand'>
          <img src='/favicon.svg' alt='' />
          <div>
            <b>Managarr</b>
            <small>Medienzentrale</small>
          </div>
        </div>
        <nav className='nav'>
          {ROUTES.map(([key, label, icon]) => (
            <a key={key} href={'#/' + key} className={(active === key ? 'active' : '') + (PRIMARY.includes(key) ? '' : ' sec')}>
              <Icon name={icon} size={20} />
              <span>{label}</span>
              {(counts[key] ?? 0) > 0 && <b className='badge'>{counts[key]! > 99 ? '99+' : counts[key]}</b>}
            </a>
          ))}
          <button type='button' className={'more-btn' + (PRIMARY.includes(active) ? '' : ' active')} aria-expanded={more} onClick={() => setMore((m) => !m)}>
            <Icon name='more' size={20} />
            <span>Mehr</span>
          </button>
        </nav>
        <div className='side-foot'>
          <div className='me'>
            <Avatar name={name} role={me.role} size={34} />
            <div className='who'>
              <b>{name}</b>
              <span>{ROLE_LABEL[me.role] ?? me.role}</span>
            </div>
            <button className='iconbtn' onClick={logout} title='Abmelden' aria-label='Abmelden'>
              <Icon name='logout' size={19} />
            </button>
          </div>
          {version && <div className='ver'>Version {version}</div>}
        </div>
      </aside>
      <main>{page}</main>
      {more && (
        <Sheet title='Mehr' onClose={() => setMore(false)}>
          <nav className='more-list'>
            {ROUTES.filter(([key]) => !PRIMARY.includes(key)).map(([key, label, icon]) => (
              <a key={key} href={'#/' + key} className={active === key ? 'active' : ''} onClick={() => setMore(false)}>
                <Icon name={icon} size={20} />
                <span>{label}</span>
              </a>
            ))}
          </nav>
        </Sheet>
      )}
      <Toasts />
    </div>
  );
}
