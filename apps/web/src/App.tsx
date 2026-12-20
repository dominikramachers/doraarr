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

function currentRoute(): string {
  return location.hash.replace(/^#\/?/, '') || 'dashboard';
}

export default function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [route, setRoute] = useState(currentRoute());

  const load = useCallback(() => {
    api<{ user: Me | null }>('/auth/me')
      .then((r) => setMe(r.user))
      .catch(() => setMe(null));
  }, []);

  useEffect(() => {
    load();
    const onUnauth = () => setMe(null);
    const onHash = () => setRoute(currentRoute());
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
        {route === 'katalog' ? <Catalog /> : route === 'einstellungen' ? <Settings me={me} /> : <Dashboard me={me} />}
      </main>
    </>
  );
}
