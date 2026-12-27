import { useEffect, useState } from 'react';
import { api, type Me } from '../api';
import { Avatar, Icon, ROLE_LABEL, ServiceIcon } from '../ui';
import { MsLogo } from './ssoui';
import MfaCard from './Mfa';
import './account.css';

type Kind = 'local' | 'jellyfin' | 'microsoft';
interface AccountInfo {
  kind: Kind;
  url: string | null;
}

const KIND_LABEL: Record<Kind, string> = { local: 'Lokal', jellyfin: 'Jellyfin', microsoft: 'Microsoft' };

/** Bei Jellyfin und Microsoft liegt das Passwort dort: Managarr kann es nicht ändern und sagt, wo es geht. */
function Elsewhere({ acc }: { acc: AccountInfo }) {
  const jf = acc.kind === 'jellyfin';
  const host = acc.url ? acc.url.replace(/^https?:\/\//, '') : '';
  return (
    <div className='card form' style={{ maxWidth: 'none' }}>
      <h3>Passwort</h3>
      <div className='acc-badge'>
        <span className='ic'>{jf ? <ServiceIcon id='jellyfin' size={30} /> : <MsLogo size={26} />}</span>
        <div>
          <b>{jf ? 'Anmeldung über Jellyfin' : 'Anmeldung über Microsoft'}</b>
          <span>Hier kannst du das Passwort nicht ändern.</span>
        </div>
      </div>
      <div className='acc-note'>
        {jf ? (
          <>
            <p>Du meldest dich mit deinem Jellyfin-Konto an. Das Passwort liegt bei Jellyfin, Managarr kennt es nicht.</p>
            <p>Zum Ändern öffne {host ? <b>{host}</b> : 'Jellyfin'} und gehe zu <b>Benutzermenü → Profil → Passwort</b>. Danach gilt das neue Passwort auch hier.</p>
          </>
        ) : (
          <>
            <p>Du meldest dich mit deinem Microsoft-Konto an. Das Passwort liegt bei Microsoft, Managarr kennt es nicht.</p>
            <p>Zum Ändern öffne <b>myaccount.microsoft.com</b>. Bei einem Firmen- oder Schulkonto können die Vorgaben deiner Organisation gelten oder die Änderung muss durch einen Administrator erfolgen.</p>
          </>
        )}
      </div>
      {acc.url && (
        <div>
          <a className='acc-link' href={acc.url} target='_blank' rel='noreferrer'>
            {jf ? 'Jellyfin öffnen' : 'Microsoft-Konto öffnen'}
          </a>
        </div>
      )}
    </div>
  );
}

function LocalPassword() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [msg, setMsg] = useState('');
  const [bad, setBad] = useState(false);
  const submit = () => {
    api('/auth/password', { method: 'POST', body: { current, next } })
      .then(() => {
        setBad(false);
        setMsg('Passwort geändert. Andere Sitzungen wurden beendet.');
        setCurrent('');
        setNext('');
      })
      .catch((e) => {
        setBad(true);
        setMsg(e.message);
      });
  };
  return (
    <form
      className='card form'
      style={{ maxWidth: 'none' }}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <h3>Passwort ändern</h3>
      <label className='f'>
        Aktuelles Passwort
        <input type='password' value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete='current-password' />
      </label>
      <label className='f'>
        Neues Passwort
        <input type='password' value={next} onChange={(e) => setNext(e.target.value)} autoComplete='new-password' />
        <span className='hint'>Mindestens 12 Zeichen.</span>
      </label>
      {msg && <div className={bad ? 'err' : 'ok'}>{msg}</div>}
      <div>
        <button disabled={!current || next.length < 12}>Ändern</button>
      </div>
    </form>
  );
}

export default function Account({ me }: { me: Me }) {
  const [acc, setAcc] = useState<AccountInfo | null>(null);
  const name = me.displayName || me.username;
  useEffect(() => {
    api<AccountInfo>('/auth/account')
      .then(setAcc)
      .catch(() => setAcc({ kind: 'local', url: null }));
  }, []);
  return (
    <div className='split'>
      <div className='stack'>
        {!acc ? <div className='muted'>Lade …</div> : acc.kind === 'local' ? <LocalPassword /> : <Elsewhere acc={acc} />}
        <MfaCard me={me} />
        <button type='button' className='ghost mobile-only' onClick={() => void api('/auth/logout', { method: 'POST' }).finally(() => window.dispatchEvent(new Event('managarr:unauth')))}>
          <Icon name='logout' size={18} /> Abmelden
        </button>
      </div>
      <div className='card' style={{ textAlign: 'center' }}>
        <div style={{ display: 'grid', placeItems: 'center', margin: '6px 0 14px' }}>
          <Avatar name={name} role={me.role} size={84} />
        </div>
        <div style={{ font: '600 24px var(--serif)', overflowWrap: 'anywhere' }}>{name}</div>
        <div className='muted small mono' style={{ marginTop: 4, overflowWrap: 'anywhere' }}>
          @{me.username}
        </div>
        <div style={{ marginTop: 12 }}>
          <span className='chip on'>{ROLE_LABEL[me.role] ?? me.role}</span>
          {acc && <span className='chip'>Anmeldung: {KIND_LABEL[acc.kind]}</span>}
        </div>
      </div>
    </div>
  );
}

/** Admin: Adresse von Jellyfin, die Jellyfin-Benutzern auf der Konto-Seite als Ziel für die Passwortänderung gezeigt wird. */
export function JellyfinAddress() {
  const [url, setUrl] = useState('');
  const [eff, setEff] = useState('');
  const [msg, setMsg] = useState('');
  const [bad, setBad] = useState(false);
  const apply = (r: { url: string; effective: string }) => {
    setUrl(r.url);
    setEff(r.effective);
  };
  useEffect(() => {
    api('/auth/sso/jellyfin-url')
      .then(apply)
      .catch(() => {});
  }, []);
  const save = () => {
    setMsg('');
    api('/auth/sso/jellyfin-url', { method: 'PUT', body: { url } })
      .then((r) => {
        apply(r);
        setBad(false);
        setMsg('Gespeichert.');
      })
      .catch((e) => {
        setBad(true);
        setMsg(e.message);
      });
  };
  return (
    <form
      className='card form'
      style={{ maxWidth: 'none' }}
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <h3>Passwortänderung bei Jellyfin-Konten</h3>
      <p className='muted small' style={{ margin: 0 }}>
        Wer sich über Jellyfin oder Microsoft anmeldet, ändert sein Passwort nicht in Managarr. Auf der Seite „Konto“ steht dann ein Hinweis, wo es geht. Für Jellyfin-Benutzer ist das diese Adresse.
      </p>
      <label className='f'>
        Adresse von Jellyfin (so öffnen sie die Benutzer)
        <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder='https://watch.example.org' autoComplete='off' />
        <span className='hint'>
          {url
            ? 'Diese Adresse wird gezeigt.'
            : eff
              ? 'Ohne Eintrag wird die Adresse des Konnektors gezeigt: ' + eff
              : 'Ohne Eintrag steht nur „Öffne Jellyfin“, denn die Adresse des Konnektors ist lokal und für Benutzer nicht erreichbar.'}
        </span>
      </label>
      {msg && <div className={bad ? 'err' : 'ok'}>{msg}</div>}
      <div>
        <button>Speichern</button>
      </div>
    </form>
  );
}
