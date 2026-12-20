import { useState } from 'react';
import { api } from '../api';

export default function Login({ onLogin }: { onLogin: () => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = () => {
    setBusy(true);
    setError('');
    api('/auth/login', { method: 'POST', body: { username, password } })
      .then(() => onLogin())
      .catch((e) => setError(e.message))
      .finally(() => setBusy(false));
  };

  return (
    <div className='center'>
      <form
        className='card form'
        style={{ width: 360 }}
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className='row'>
          <img src='/favicon.svg' alt='' width={36} height={36} />
          <h2 style={{ margin: 0 }}>DORAarr</h2>
        </div>
        <label className='f'>
          Benutzername
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete='username' autoFocus />
        </label>
        <label className='f'>
          Passwort
          <input type='password' value={password} onChange={(e) => setPassword(e.target.value)} autoComplete='current-password' />
        </label>
        {error && <div className='err'>{error}</div>}
        <button disabled={busy || !username || !password}>Anmelden</button>
      </form>
    </div>
  );
}
