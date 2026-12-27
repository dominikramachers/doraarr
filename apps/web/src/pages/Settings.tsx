import { useEffect, useState } from 'react';
import { api, type Me } from '../api';
import { fmtDateTime } from '../util';
import { Avatar, Icon, PageHero, SERVICES, SERVICE_IDS, ServiceIcon, brandStyle, isService, type IconName } from '../ui';
import Account, { JellyfinAddress } from './Account';
import Anmeldung from './SettingsAuth';
import Audit from './Audit';
import Notifications from './Notifications';
import { MfaPolicy } from './Mfa';
import { Seg } from './ssoui';
import { Switch, toast } from './actions';
import './settings.css';

type Tab = 'konto' | 'konnektoren' | 'anmeldung' | 'benutzer' | 'tokens' | 'benachrichtigungen' | 'system' | 'protokoll';

const TAB_INFO: Record<Tab, { label: string; d: string; icon: IconName; lead: string }> = {
  konto: { label: 'Konto', d: 'Passwort und Profil', icon: 'user', lead: 'Dein Zugang zu Managarr. Hier siehst du, wie du angemeldet bist, und änderst dein Passwort, soweit es in Managarr liegt.' },
  konnektoren: { label: 'Konnektoren', d: 'Dienste verbinden', icon: 'plug', lead: 'Die Dienste, mit denen Managarr spricht. Adresse und API-Schlüssel eintragen, speichern und testen.' },
  anmeldung: { label: 'Anmeldung', d: 'Jellyfin und Microsoft', icon: 'logout', lead: 'Wie sich Leute bei Managarr anmelden. Jellyfin und Microsoft richtest du hier Schritt für Schritt ein, testest sie und schaltest sie erst dann ein.' },
  benutzer: { label: 'Benutzer', d: 'Zugang und Rollen', icon: 'users', lead: 'Wer sich anmelden darf und was er dabei sehen und tun kann.' },
  tokens: { label: 'API-Tokens', d: 'Zabbix und Skripte', icon: 'key', lead: 'Zugänge für Maschinen, zum Beispiel für die Überwachung in Zabbix.' },
  benachrichtigungen: { label: 'Benachrichtigungen', d: 'E-Mail und Webhook', icon: 'inbox', lead: 'Wie Managarr dich informiert, wenn etwas passiert: neue Anfragen, fehlgeschlagene Downloads, gesperrte Indexer, wenig Speicher. Per E-Mail oder Webhook.' },
  system: { label: 'System', d: 'Updates und Abgleich', icon: 'server', lead: 'Version, Selbst-Update und der Abgleich des Katalogs mit allen Diensten.' },
  protokoll: { label: 'Protokoll', d: 'Wer hat was getan', icon: 'scroll', lead: 'Alle Aktionen in Managarr mit Person, Ergebnis und Einzelheiten. Durchsuchen, filtern und als CSV sichern.' },
};

const ROLES: Array<[string, string]> = [
  ['admin', 'Admin'],
  ['manager', 'Verwalter'],
  ['viewer', 'Betrachter'],
];

/** Der Reiter kann über die Adresse vorgewählt werden (#/einstellungen?tab=anmeldung), etwa nach der Rückkehr von Microsoft. */
function initialTab(admin: boolean): Tab {
  const t = new URLSearchParams(location.hash.split('?')[1] ?? '').get('tab');
  return admin && t && Object.hasOwn(TAB_INFO, t) ? (t as Tab) : 'konto';
}

export default function Settings({ me }: { me: Me }) {
  const admin = me.role === 'admin';
  const [tab, setTab] = useState<Tab>(() => initialTab(admin));
  const order: Tab[] = admin ? ['konto', 'konnektoren', 'anmeldung', 'benutzer', 'tokens', 'benachrichtigungen', 'system', 'protokoll'] : ['konto'];
  const info = TAB_INFO[tab];

  return (
    <div>
      <PageHero
        eyebrow='Einstellungen'
        title={info.label}
        lead={info.lead}
        aside={
          tab === 'konnektoren' ? (
            <div className='sysrow'>
              {SERVICE_IDS.map((id) => (
                <span className='sys' key={id} title={SERVICES[id].label}>
                  <ServiceIcon id={id} size={26} />
                </span>
              ))}
            </div>
          ) : undefined
        }
      />
      <div className='set'>
        <nav className='setnav' aria-label='Einstellungen'>
          {order.map((k) => (
            <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>
              <span className='ic'>
                <Icon name={TAB_INFO[k].icon} size={19} />
              </span>
              <b>{TAB_INFO[k].label}</b>
              <span className='d'>{TAB_INFO[k].d}</span>
            </button>
          ))}
        </nav>
        <div className='setbody'>
          {tab === 'konto' && <Account me={me} />}
          {admin && tab === 'konnektoren' && <Connectors />}
          {admin && tab === 'anmeldung' && (
            <div className='stack'>
              <Anmeldung goto={(t) => setTab(t as Tab)} />
              <JellyfinAddress />
              <MfaPolicy />
            </div>
          )}
          {admin && tab === 'benutzer' && <Users me={me} />}
          {admin && tab === 'tokens' && <Tokens />}
          {admin && tab === 'benachrichtigungen' && <Notifications />}
          {admin && tab === 'system' && <System />}
          {admin && tab === 'protokoll' && <Audit />}
        </div>
      </div>
    </div>
  );
}

function Connectors() {
  const [list, setList] = useState<any[] | null>(null);
  const [live, setLive] = useState<Record<string, any>>({});
  const load = () => {
    api('/connectors').then(setList);
    api('/monitor/summary')
      .then((s) => {
        const m: Record<string, any> = {};
        for (const c of s?.components ?? []) m[c.id] = c;
        setLive(m);
      })
      .catch(() => {});
  };
  useEffect(load, []);
  if (!list) return <div className='muted'>Lade …</div>;
  return (
    <div className='cxgrid'>
      {list.map((c) => (
        <ConnectorCard key={c.id} c={c} live={live[c.id]} onSaved={load} />
      ))}
    </div>
  );
}

function ConnectorCard({ c, live, onSaved }: { c: any; live: any; onSaved: () => void }) {
  const [url, setUrl] = useState<string>(c.baseUrl || c.defaultUrl);
  const [key, setKey] = useState('');
  const [enabled, setEnabled] = useState<boolean>(c.configured ? c.enabled : true);
  const [res, setRes] = useState<any>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const save = () => {
    setBusy(true);
    setMsg('');
    const body: any = { baseUrl: url, enabled };
    if (key !== '') body.apiKey = key;
    return api('/connectors/' + c.id, { method: 'PUT', body })
      .then(() => {
        setKey('');
        onSaved();
        setMsg('Gespeichert');
      })
      .catch((e) => setMsg(e.message))
      .finally(() => setBusy(false));
  };
  const test = () => {
    setBusy(true);
    save()
      .then(() => api('/connectors/' + c.id + '/test', { method: 'POST' }))
      .then(setRes)
      .catch((e) => setMsg(e.message))
      .finally(() => setBusy(false));
  };

  const role = isService(c.id) ? SERVICES[c.id].role : '';
  const liveState = live?.state === 'ok' || live?.state === 'warning' || live?.state === 'error' ? (live.state as string) : '';
  const state = res ? (res.ok ? 'ok' : 'error') : liveState;
  const stateText =
    state === 'ok' ? 'Verbunden' : state === 'warning' ? 'Warnung' : state === 'error' ? 'Fehler' : !c.configured ? 'Nicht eingerichtet' : !enabled ? 'Deaktiviert' : 'Unbekannt';
  const version = res?.version ?? live?.version;
  const ms = res?.responseMs ?? live?.responseMs;

  return (
    <div className={'cx' + (c.configured && !enabled ? ' off' : '')} style={brandStyle(c.id)}>
      <div className='glow' />
      <div className='cx-head'>
        <span className='tile'>
          <ServiceIcon id={c.id} size={38} />
        </span>
        <div className='cx-name'>
          <b>{c.label}</b>
          <span>{role}</span>
        </div>
        <label className='sw' title={enabled ? 'aktiv' : 'inaktiv'}>
          <input type='checkbox' checked={enabled} onChange={(e) => setEnabled(e.target.checked)} aria-label={c.label + ' aktiv'} />
          <i />
        </label>
      </div>
      <div className='cx-meta'>
        <span className='pill'>
          <span className={'dot ' + state} />
          {stateText}
        </span>
        {version && (
          <span className='kv'>
            Version <b>{version}</b>
          </span>
        )}
        {ms !== undefined && ms !== null && (
          <span className='kv'>
            <b>{ms}</b> ms
          </span>
        )}
      </div>
      <div className='cx-body'>
        <label className='f'>
          Adresse
          <input value={url} onChange={(e) => setUrl(e.target.value)} />
        </label>
        <label className='f'>
          API-Schlüssel
          <input type='password' value={key} onChange={(e) => setKey(e.target.value)} placeholder={c.hasKey ? '•••••• (unverändert)' : 'Schlüssel eintragen'} autoComplete='off' />
          <span className='hint'>{c.keyHelp}</span>
        </label>
        <div className='row'>
          <button disabled={busy} onClick={save}>
            Speichern
          </button>
          <button className='ghost' disabled={busy} onClick={test}>
            Speichern und testen
          </button>
        </div>
        {msg && <div className='small muted'>{msg}</div>}
        {res && (
          <div className={'testres ' + (res.ok ? 'good' : 'bad')}>
            {res.ok ? (
              <span className='ok'>
                Verbunden · Version {res.version ?? '?'} · {res.responseMs} ms
              </span>
            ) : (
              <span className='err'>{res.error ?? 'Nicht erreichbar'}</span>
            )}
            {res.messages?.map((m: string, i: number) => (
              <div key={i}>{m}</div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Users({ me }: { me: Me }) {
  const [list, setList] = useState<any[]>([]);
  const [f, setF] = useState({ username: '', password: '', role: 'viewer' });
  const [msg, setMsg] = useState('');
  const load = () => {
    api('/users').then(setList);
  };
  useEffect(load, []);

  const add = () => {
    api('/users', { method: 'POST', body: f })
      .then(() => {
        setF({ username: '', password: '', role: 'viewer' });
        setMsg('');
        load();
      })
      .catch((e) => setMsg(e.message));
  };
  const patch = (id: number, body: any) => {
    api('/users/' + id, { method: 'PATCH', body })
      .then(load)
      .catch((e) => setMsg(e.message));
  };
  const remove = (u: any) => {
    if (!confirm('Benutzer ' + u.username + ' löschen?')) return;
    api('/users/' + u.id, { method: 'DELETE' })
      .then(load)
      .catch((e) => setMsg(e.message));
  };

  return (
    <div className='split'>
      <div className='crew'>
        {list.map((u) => (
          <div className={'person' + (u.disabled ? ' dis' : '')} key={u.id}>
            <Avatar name={u.username} role={u.role} size={46} />
            <div className='pinfo'>
              <b>
                {u.username}
                {u.id === me.id && <span className='chip on'>du</span>}
                {u.disabled ? <span className='chip'>gesperrt</span> : null}
                {u.mfa ? <span className='chip on'>MFA</span> : null}
              </b>
              <span>Zuletzt angemeldet: {fmtDateTime(u.lastLogin)}</span>
            </div>
            <div className='pact'>
              <Seg value={u.role} options={ROLES} onChange={(role) => patch(u.id, { role })} />
              <button className='ghost' onClick={() => patch(u.id, { disabled: !u.disabled })}>
                {u.disabled ? 'Entsperren' : 'Sperren'}
              </button>
              {u.id !== me.id && u.mfa ? (
                <button
                  className='ghost'
                  onClick={() => {
                    if (confirm('MFA von ' + u.username + ' zurücksetzen? Die Person wird abgemeldet.'))
                      api('/users/' + u.id + '/mfa', { method: 'DELETE' })
                        .then(load)
                        .catch((e) => setMsg(e.message));
                  }}
                >
                  MFA zurücksetzen
                </button>
              ) : null}
              {u.id !== me.id && (
                <button className='danger' onClick={() => remove(u)}>
                  Löschen
                </button>
              )}
            </div>
          </div>
        ))}
        {msg && <div className='err'>{msg}</div>}
      </div>
      <form
        className='card form'
        style={{ maxWidth: 'none' }}
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <h3>Benutzer anlegen</h3>
        <label className='f'>
          Benutzername
          <input value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} autoComplete='off' />
        </label>
        <label className='f'>
          Passwort
          <input type='password' value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete='new-password' />
          <span className='hint'>Mindestens 12 Zeichen.</span>
        </label>
        <div>
          <div className='muted small' style={{ marginBottom: 6 }}>
            Rolle
          </div>
          <Seg value={f.role} options={ROLES} onChange={(role) => setF({ ...f, role })} />
        </div>
        <div>
          <button disabled={!f.username || f.password.length < 12}>Anlegen</button>
        </div>
      </form>
    </div>
  );
}

function Tokens() {
  const [list, setList] = useState<any[]>([]);
  const [name, setName] = useState('');
  const [scope, setScope] = useState('monitor');
  const [created, setCreated] = useState('');
  const [copied, setCopied] = useState(false);
  const load = () => {
    api('/tokens').then(setList);
  };
  useEffect(load, []);

  const copy = () => {
    navigator.clipboard
      ?.writeText(created)
      .then(() => setCopied(true))
      .catch(() => {});
  };

  return (
    <div className='split'>
      <div className='crew'>
        {list.length === 0 && <div className='muted'>Noch keine Tokens angelegt.</div>}
        {list.map((t) => (
          <div className='person' key={t.id}>
            <span className='keyic'>
              <Icon name='key' size={20} />
            </span>
            <div className='pinfo'>
              <b>
                {t.name}
                <span className='chip on'>{t.scope === 'monitor' ? 'Monitoring' : 'Lesen'}</span>
              </b>
              <span>Zuletzt genutzt: {fmtDateTime(t.lastUsed)}</span>
            </div>
            <div className='pact'>
              <button
                className='danger'
                onClick={() => {
                  if (confirm('Token ' + t.name + ' widerrufen?')) api('/tokens/' + t.id, { method: 'DELETE' }).then(load);
                }}
              >
                Widerrufen
              </button>
            </div>
          </div>
        ))}
      </div>
      <form
        className='card form'
        style={{ maxWidth: 'none' }}
        onSubmit={(e) => {
          e.preventDefault();
          api('/tokens', { method: 'POST', body: { name, scope } }).then((r) => {
            setCreated(r.token);
            setCopied(false);
            setName('');
            load();
          });
        }}
      >
        <h3>Token anlegen</h3>
        <label className='f'>
          Name
          <input placeholder='z. B. zabbix' value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <div>
          <div className='muted small' style={{ marginBottom: 6 }}>
            Bereich
          </div>
          <Seg
            value={scope}
            options={[
              ['monitor', 'Monitoring'],
              ['read', 'Lesen'],
            ]}
            onChange={setScope}
          />
          <div className='hint' style={{ marginTop: 6 }}>
            {scope === 'monitor' ? 'Nur /monitor und /metrics.' : 'Alle Lese-Endpunkte.'}
          </div>
        </div>
        <div>
          <button disabled={!name}>Anlegen</button>
        </div>
        {created && (
          <div className='tickbox'>
            <div className='small muted'>Wird nur jetzt angezeigt:</div>
            <code>{created}</code>
            <button type='button' className='ghost' onClick={copy}>
              <Icon name={copied ? 'check' : 'copy'} size={15} /> {copied ? 'Kopiert' : 'Kopieren'}
            </button>
          </div>
        )}
      </form>
    </div>
  );
}

const SYNC_SYSTEMS = ['jellyfin', 'radarr', 'sonarr', 'seerr'] as const;
const UPDATE_MODES: Array<[string, string, string]> = [
  ['off', 'Aus', 'Nicht prüfen, nichts anzeigen.'],
  ['notify', 'Hinweisen', 'Update von Hand installieren.'],
  ['auto', 'Automatisch', 'Nachts zwischen 3 und 5 Uhr.'],
];

function AutoImport() {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    api<{ auto: boolean }>('/downloads/imports')
      .then((r) => setOn(r.auto))
      .catch(() => {});
  }, []);
  return (
    <div className='card'>
      <h3>Automatischer Import</h3>
      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
        <Switch
          on={on === true}
          disabled={on === null}
          label='Automatisch importieren'
          onChange={(v) =>
            api<{ auto: boolean }>('/downloads/imports/auto', { method: 'PUT', body: { auto: v } })
              .then((r) => setOn(r.auto))
              .catch((e: Error) => toast(e.message, true))
          }
        />
        <div className='small'>
          Importiert Downloads selbst, die Sonarr oder Radarr nur deshalb liegen lassen, weil das Release über die ID zugeordnet wurde. Nur wenn Folge bzw. Film zum Download passen, nichts abgelehnt wird und noch keine Datei
          vorhanden ist. Jeder Import steht im Protokoll.
        </div>
      </div>
    </div>
  );
}

function System() {
  const [info, setInfo] = useState<any>(null);
  const [upd, setUpd] = useState<any>(null);
  const [sync, setSync] = useState<any>(null);
  const [updater, setUpdater] = useState<any>(null);
  const [msg, setMsg] = useState('');
  const [waiting, setWaiting] = useState('');

  const loadAll = () => {
    api('/system/info').then(setInfo);
    api('/system/update').then(setUpd);
    api('/sync').then(setSync);
    api('/system/update/status').then(setUpdater).catch(() => {});
  };
  useEffect(loadAll, []);

  useEffect(() => {
    if (!sync?.running) return;
    const t = setInterval(() => api('/sync').then(setSync), 3000);
    return () => clearInterval(t);
  }, [sync?.running]);

  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => {
      fetch('/healthz')
        .then((r) => r.json())
        .then((j) => {
          if (j.version === waiting) location.reload();
        })
        .catch(() => {});
      api('/system/update/status').then(setUpdater).catch(() => {});
    }, 3000);
    return () => clearInterval(t);
  }, [waiting]);

  // Nach einem Update wird der Updater kurz nach Managarr erneuert: so lange nachfragen
  const behind = !!info && !!updater && (!updater.reachable || updater.version !== info.version);
  useEffect(() => {
    if (!behind) return;
    const t = setInterval(() => api('/system/update/status').then(setUpdater).catch(() => {}), 5000);
    return () => clearInterval(t);
  }, [behind]);

  if (!info) return <div className='muted'>Lade …</div>;

  const install = () => {
    if (!upd?.latest) return;
    if (!confirm('Version ' + upd.latest.version + ' installieren? Managarr ist dabei kurz nicht erreichbar. Vorher wird die Datenbank gesichert.')) return;
    setMsg('');
    api('/system/update', { method: 'POST' })
      .then((r) => setWaiting(r.to))
      .catch((e) => setMsg(e.message));
  };

  return (
    <div className='stack'>
      <div className='card verpanel'>
        <div className='bigver'>
          <div className='l'>Installiert</div>
          <div className='n'>{info.version}</div>
          {info.isDev && <span className='chip'>Entwicklungsstand</span>}
        </div>
        <div>
          {upd?.latest ? (
            <div>
              Neueste Version: <b>{upd.latest.version}</b> <span className='muted small'>({fmtDateTime(upd.latest.publishedAt)})</span>{' '}
              {upd.available ? <span className='chip on'>Update verfügbar</span> : <span className='chip'>aktuell</span>}
            </div>
          ) : (
            <div className='muted'>{upd?.error ?? 'Noch nicht geprüft'}</div>
          )}
          {upd?.available && upd.latest.notes && <pre style={{ marginTop: 12 }}>{upd.latest.notes}</pre>}
          <div className='row' style={{ marginTop: 14 }}>
            <button className='ghost' onClick={() => api('/system/update/check', { method: 'POST' }).then(setUpd)}>
              <Icon name='refresh' size={15} /> Jetzt prüfen
            </button>
            {upd?.available && (
              <button onClick={install} disabled={!!waiting}>
                <Icon name='bolt' size={15} /> Update installieren
              </button>
            )}
          </div>
          {msg && <div className='err small' style={{ marginTop: 8 }}>{msg}</div>}
          {waiting && <div className='small' style={{ marginTop: 8 }}>Update läuft, die Seite lädt sich bei Erfolg neu … {updater?.message}</div>}
        </div>
      </div>

      <div className='card'>
        <h3>Update-Modus</h3>
        <div className='modes'>
          {UPDATE_MODES.map(([m, label, d]) => (
            <button key={m} type='button' className={'mode' + (info.updateMode === m ? ' on' : '')} onClick={() => api('/system/settings', { method: 'PUT', body: { updateMode: m } }).then(loadAll)} aria-pressed={info.updateMode === m}>
              <b>{label}</b>
              <span>{d}</span>
            </button>
          ))}
        </div>
      </div>

      <div className='card'>
        <h3>Updater</h3>
        {updater?.reachable ? (
          <div className='small'>
            <span className='pill'>
              <span className='dot ok' />
              Erreichbar
            </span>{' '}
            Version {updater.version} · Zustand: {updater.phase}
            {updater.version !== info.version && <span className='err'> (weicht von Managarr ab. Bleibt das länger als ein paar Minuten so, den Updater-Container neu erstellen)</span>}
          </div>
        ) : (
          <div className='small muted'>
            <span className='pill'>
              <span className='dot error' />
              Nicht erreichbar
            </span>{' '}
            {updater?.error ?? '–'}. Ohne Updater gibt es kein Selbst-Update (siehe docs/UPDATE.md).
          </div>
        )}
        {updater?.log?.length > 0 && <pre style={{ marginTop: 12 }}>{updater.log.join('\n')}</pre>}
      </div>

      <AutoImport />

      <div className='card'>
        <h3>Katalogabgleich</h3>
        <div className='small'>
          {sync?.finishedAt ? 'Letzter Lauf: ' + fmtDateTime(sync.finishedAt) + (sync.ok ? '' : ' (Fehler)') : 'Noch nicht gelaufen'}
        </div>
        {sync?.counts && (
          <div className='syncstats'>
            {SYNC_SYSTEMS.map((k) => (
              <div className='syncstat' key={k}>
                <ServiceIcon id={k} size={30} />
                <div>
                  <b>{(sync.counts[k] ?? 0).toLocaleString('de-DE')}</b>
                  <span>{SERVICES[k].label}</span>
                </div>
              </div>
            ))}
          </div>
        )}
        {sync?.error && <div className='err small'>{sync.error}</div>}
        <div className='row' style={{ marginTop: 12 }}>
          <button
            disabled={sync?.running}
            onClick={() =>
              api('/sync', { method: 'POST' })
                .then(() => api('/sync').then(setSync))
                .catch((e) => setMsg(e.message))
            }
          >
            <Icon name='refresh' size={15} /> {sync?.running ? 'Läuft …' : 'Jetzt abgleichen'}
          </button>
        </div>
      </div>
    </div>
  );
}
