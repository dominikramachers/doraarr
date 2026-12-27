import { useEffect, useState } from 'react';
import { api } from '../api';
import { Switch, toast } from './actions';
import { Seg } from './ssoui';
import MailChips, { mailsValid } from './Chips';
import './phase5.css';

interface Cfg {
  email: { enabled: boolean; host: string; port: number; security: string; user: string; from: string; to: string; hasPassword: boolean };
  webhook: { enabled: boolean; hasUrl: boolean; host: string };
  events: Array<{ id: string; label: string; enabled: boolean }>;
  storageThreshold: number;
}
interface TestRes {
  ok: boolean;
  error?: string;
}

const SECURITY: Array<[string, string]> = [
  ['starttls', 'STARTTLS (587)'],
  ['tls', 'TLS (465)'],
  ['none', 'Keine'],
];
const PORT: Record<string, number> = { starttls: 587, tls: 465, none: 25 };

const HINT: Record<string, string> = {
  'request.pending': 'Eine Anfrage in Seerr wartet auf Freigabe.',
  'download.failed': 'Ein Download in Radarr oder Sonarr steht auf Fehler.',
  'indexer.blocked': 'Ein Indexer ist gesperrt, zum Beispiel wegen des Abruflimits (429).',
  'storage.low': 'Der freie Platz liegt unter der Grenze unten.',
  'component.down': 'Ein Dienst antwortet bei zwei Prüfungen hintereinander nicht.',
  'sync.failed': 'Der Abgleich des Katalogs ist fehlgeschlagen.',
  'update.available': 'Es gibt eine neuere Managarr-Version.',
};

/** Benachrichtigungen: Kanäle (E-Mail, Webhook) und die Ereignisse, über die sie informieren. */
export default function Notifications() {
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const [pass, setPass] = useState('');
  const [url, setUrl] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [res, setRes] = useState<Record<string, TestRes>>({});

  const apply = (c: Cfg) => {
    setCfg(c);
    setPass('');
    setUrl('');
  };
  useEffect(() => {
    api<Cfg>('/notify/settings')
      .then(apply)
      .catch((e: Error) => setErr(e.message));
  }, []);

  if (!cfg) return err ? <div className='err'>{err}</div> : <div className='muted'>Lade …</div>;

  const mail = (p: Partial<Cfg['email']>) => setCfg((c) => (c ? { ...c, email: { ...c.email, ...p } } : c));
  const hook = (p: Partial<Cfg['webhook']>) => setCfg((c) => (c ? { ...c, webhook: { ...c.webhook, ...p } } : c));
  const event = (id: string, enabled: boolean) => setCfg((c) => (c ? { ...c, events: c.events.map((e) => (e.id === id ? { ...e, enabled } : e)) } : c));

  const save = async (): Promise<boolean> => {
    const e = cfg.email;
    const body = {
      email: { enabled: e.enabled, host: e.host, port: Number(e.port), security: e.security, user: e.user, from: e.from, to: e.to, ...(pass !== '' ? { password: pass } : {}) },
      webhook: { enabled: cfg.webhook.enabled, ...(url !== '' ? { url } : {}) },
      events: Object.fromEntries(cfg.events.map((x) => [x.id, x.enabled])),
      storageThreshold: Number(cfg.storageThreshold),
    };
    try {
      apply(await api<Cfg>('/notify/settings', { method: 'PUT', body }));
      return true;
    } catch (x) {
      toast((x as Error).message, true);
      return false;
    }
  };

  const saveClick = async () => {
    setBusy('save');
    if (await save()) toast('Gespeichert');
    setBusy('');
  };

  const test = async (channel: 'email' | 'webhook') => {
    setBusy(channel);
    try {
      if (await save()) {
        const r = await api<TestRes>('/notify/test', { method: 'POST', body: { channel } });
        setRes((x) => ({ ...x, [channel]: r }));
      }
    } catch (x) {
      setRes((r) => ({ ...r, [channel]: { ok: false, error: (x as Error).message } }));
    } finally {
      setBusy('');
    }
  };

  const verdict = (ch: string) => {
    const r = res[ch];
    if (!r) return null;
    return <div className={'nt-res small ' + (r.ok ? 'ok' : 'err')}>{r.ok ? 'Testnachricht gesendet. Sieh nach, ob sie angekommen ist.' : r.error}</div>;
  };

  return (
    <div className='stack'>
      <div className='card'>
        <h3>Worüber informiert wird</h3>
        <p className='muted small' style={{ marginTop: 0 }}>
          Alle fünf Minuten prüft Managarr den Stand und meldet nur, was seit der letzten Prüfung neu ist. Mehrere Meldungen kommen gebündelt in einer Nachricht. Beim ersten Start wird der Bestand nur gemerkt, es gibt keine Flut alter Meldungen.
        </p>
        {cfg.events.map((ev) => (
          <div key={ev.id} className='nt-ev'>
            <div>
              <b>{ev.label}</b>
              <div className='muted small'>{HINT[ev.id] ?? ''}</div>
            </div>
            <Switch on={ev.enabled} onChange={(v) => event(ev.id, v)} label={ev.label} />
          </div>
        ))}
        <label className='f' style={{ marginTop: 12, maxWidth: 260 }}>
          Speicher knapp unter (% frei)
          <input type='number' min={1} max={50} value={cfg.storageThreshold} onChange={(e) => setCfg({ ...cfg, storageThreshold: Number(e.target.value) })} />
        </label>
      </div>

      <div className='card form' style={{ maxWidth: 'none' }}>
        <div className='nt-ev' style={{ borderBottom: 0, paddingTop: 0 }}>
          <h3 style={{ margin: 0 }}>E-Mail</h3>
          <Switch on={cfg.email.enabled} onChange={(v) => mail({ enabled: v })} label='E-Mail ein' />
        </div>
        <div className='nt-grid'>
          <label className='f'>
            SMTP-Server
            <input value={cfg.email.host} onChange={(e) => mail({ host: e.target.value })} placeholder='smtp.example.org' autoComplete='off' />
          </label>
          <label className='f'>
            Port
            <input type='number' value={cfg.email.port} onChange={(e) => mail({ port: Number(e.target.value) })} />
          </label>
        </div>
        <div>
          <div className='muted small' style={{ marginBottom: 6 }}>
            Verschlüsselung
          </div>
          <Seg value={cfg.email.security} options={SECURITY} onChange={(v) => mail({ security: v, port: PORT[v] ?? cfg.email.port })} />
          {cfg.email.security === 'none' && <div className='hint err'>Ohne Verschlüsselung gehen Zugangsdaten im Klartext über das Netz. Nur im eigenen Netz verwenden.</div>}
        </div>
        <div className='nt-grid'>
          <label className='f'>
            Benutzername
            <input value={cfg.email.user} onChange={(e) => mail({ user: e.target.value })} autoComplete='off' placeholder='leer = ohne Anmeldung' />
          </label>
          <label className='f'>
            Passwort
            <input type='password' value={pass} onChange={(e) => setPass(e.target.value)} autoComplete='new-password' placeholder={cfg.email.hasPassword ? '•••••• (unverändert)' : 'Passwort eintragen'} />
          </label>
        </div>
        <div className='nt-grid'>
          <label className='f'>
            Absender
            <input value={cfg.email.from} onChange={(e) => mail({ from: e.target.value })} placeholder='Managarr <managarr@example.org>' autoComplete='off' />
          </label>
          <div className='f'>
            Empfänger
            <MailChips value={cfg.email.to} onChange={(to) => mail({ to })} />
          </div>
        </div>
        <div className='row'>
          <button className='ghost' disabled={busy !== '' || !mailsValid(cfg.email.to)} onClick={() => void test('email')}>
            {busy === 'email' ? 'Sendet …' : 'Speichern und Testmail senden'}
          </button>
        </div>
        {verdict('email')}
      </div>

      <div className='card form' style={{ maxWidth: 'none' }}>
        <div className='nt-ev' style={{ borderBottom: 0, paddingTop: 0 }}>
          <h3 style={{ margin: 0 }}>Webhook</h3>
          <Switch on={cfg.webhook.enabled} onChange={(v) => hook({ enabled: v })} label='Webhook ein' />
        </div>
        <label className='f'>
          Adresse
          <input
            type='password'
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            autoComplete='off'
            placeholder={cfg.webhook.hasUrl ? `gespeichert (${cfg.webhook.host}), zum Ändern neu eintragen` : 'https://…'}
          />
          <span className='hint'>
            Managarr sendet einen POST mit JSON (Felder title, message, text, content, events). Das passt zu Slack, Mattermost, Google Chat und Discord; die Adresse enthält meist ein Geheimnis und wird verschlüsselt gespeichert und nie wieder angezeigt.
          </span>
        </label>
        <div className='row'>
          <button className='ghost' disabled={busy !== ''} onClick={() => void test('webhook')}>
            {busy === 'webhook' ? 'Sendet …' : 'Speichern und Test senden'}
          </button>
        </div>
        {verdict('webhook')}
      </div>

      <div>
        <button disabled={busy !== '' || !mailsValid(cfg.email.to)} onClick={() => void saveClick()}>
          {busy === 'save' ? 'Speichert …' : 'Speichern'}
        </button>
      </div>
    </div>
  );
}
