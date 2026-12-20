import { useCallback, useEffect, useState } from 'react';
import { api, type Me } from './api';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Catalog from './pages/Catalog';
import Settings from './pages/Settings';

const ROUTES: Array<[string, string]> = [
  ['dashboard', 'Übersicht'],
  ['katalog', 'Katalog'],
  ['einstellungen', 'Einstellungen'],
];

/** Der Teil nach dem Fragezeichen trägt Filter (z. B. #/katalog?played=never) und gehört nicht zur Seite. */
function routeOf(hash: string): string {
  return hash.replace(/^#\/?/, '').split('?')[0] || 'dashboard';
}

export default function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [hash, setHash] = useState(location.hash);
  const route = routeOf(hash);

  const load = useCallback(() => {
    api<{ user: Me | null }>('/auth/me')
      .then((r) => setMe(r.user))
      .catch(() => setMe(null));
  }, []);

  useEffect(() => {
    load();
    const onUnauth = () => setMe(null);
    const onHash = () => setHash(location.hash);
    window.addEventListener('doraarr:unauth', onUnauth);
    window.addEventListener('hashchange', onHash);
    return () => {
      window.removeEventListener('doraarr:unauth', onUnauth);
      window.removeEventListener('hashchange', onHash);
    };
  }, [load]);

  if (me === undefined) return <div className='center muted'>Lade …</div>;
  if (!me) return <Login onLogin={load} />;

  const logout = () => {
    api('/auth/logout', { method: 'POST' }).finally(() => setMe(null));
  };

  return (
    <>
      <header className='top'>
        <div className='brand'>
          <img src='/favicon.svg' alt='' />
          DORAarr
        </div>
        <nav>
          {ROUTES.map(([key, label]) => (
            <a key={key} href={'#/' + key} className={route === key ? 'active' : ''}>
              {label}
            </a>
          ))}
        </nav>
        <span className='muted small'>{me.displayName || me.username}</span>
        <button className='ghost' onClick={logout}>
          Abmelden
        </button>
      </header>
      <main>
        {route === 'katalog' ? <Catalog key={hash} /> : route === 'einstellungen' ? <Settings me={me} /> : <Dashboard me={me} />}
      </main>
    </>
  );
}
