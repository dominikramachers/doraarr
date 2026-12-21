import { useEffect, useState } from 'react';
import { api } from '../api';
import { SERVICE_IDS, SERVICES, ServiceIcon } from '../ui';
import { MsLogo, Seg } from './ssoui';
import './login.css';
import './sso.css';

interface Providers {
  local: boolean;
  jellyfin: boolean;
  microsoft: boolean;
}

export default function Login({ onLogin }: { onLogin: () => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [prov, setProv] = useState<Providers>({ local: true, jellyfin: false, microsoft: false });
  const [via, setVia] = useState<'local' | 'jellyfin'>('local');

  useEffect(() => {
    api<Providers>('/auth/providers')
      .then(setProv)
      .catch(() => {});
    const e = new URLSearchParams(location.search).get('sso_error');
    if (e) {
      setError(e);
      history.replaceState(null, '', location.pathname + location.hash);
    }
  }, []);

  const submit = () => {
    setBusy(true);
    setError('');
    api('/auth/login', { method: 'POST', body: { username, password, provider: prov.jellyfin ? via : 'local' } })
      .then(() => onLogin())
      .catch((e) => setError(e.message))
      .finally(() => setBusy(false));
  };
  const jf = prov.jellyfin && via === 'jellyfin';

  return (
    <div className='login'>
      <section className='login-art'>
        <div className='beam' aria-hidden='true' />
        <div className='login-brand'>
          <img src='/favicon.svg' alt='' />
          <b>DORAarr</b>
        </div>
        <div className='login-copy'>
          <div className='eyebrow'>Medienzentrale</div>
          <h1>
            Ein Pult für alles, was <em>läuft</em>.
          </h1>
          <p>Radarr, Sonarr, Seerr, Jellyfin und die Downloads: Bestand, Anfragen und Zustand an einem Ort.</p>
        </div>
        <div className='reel'>
          {SERVICE_IDS.map((id, i) => (
            <span key={id} className='reel-i' style={{ animationDelay: i * 0.45 + 's' }} title={SERVICES[id].label}>
              <ServiceIcon id={id} size={32} />
            </span>
          ))}
        </div>
      </section>
      <section className='login-form'>
        <div className='login-card'>
          <div>
            <div className='eyebrow'>Anmelden</div>
            <h2 style={{ marginTop: 12 }}>Vorhang auf</h2>
          </div>
          {prov.microsoft && (
            <div className='altlogin'>
              <a className='msbtn' href='/api/v1/auth/microsoft/start'>
                <MsLogo /> Mit Microsoft anmelden
              </a>
              <div className='or'>oder</div>
            </div>
          )}
          <form
            className='form'
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            {prov.jellyfin && (
              <Seg
                value={via}
                options={[
                  ['local', 'DORAarr-Konto'],
                  ['jellyfin', 'Jellyfin-Konto'],
                ]}
                onChange={(v) => setVia(v as 'local' | 'jellyfin')}
              />
            )}
            <label className='f'>
              {jf ? 'Jellyfin-Benutzername' : 'Benutzername'}
              <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete='username' autoFocus />
            </label>
            <label className='f'>
              {jf ? 'Jellyfin-Passwort' : 'Passwort'}
              <input type='password' value={password} onChange={(e) => setPassword(e.target.value)} autoComplete='current-password' />
            </label>
            {error && <div className='err'>{error}</div>}
            <button disabled={busy || !username || !password}>Anmelden</button>
          </form>
        </div>
      </section>
    </div>
  );
}
