import { useEffect, useState } from 'react';
import { api, type Me } from '../api';
import { fmtDateTime } from '../util';

type Tab = 'konto' | 'konnektoren' | 'benutzer' | 'tokens' | 'system' | 'protokoll';

export default function Settings({ me }: { me: Me }) {
  const [tab, setTab] = useState<Tab>('konto');
  const admin = me.role === 'admin';
  const tabs: Array<[Tab, string]> = [['konto', 'Konto']];
  if (admin) tabs.push(['konnektoren', 'Konnektoren'], ['benutzer', 'Benutzer'], ['tokens', 'API-Tokens'], ['system', 'System'], ['protokoll', 'Protokoll']);

  return (
    <div>
      <h2>Einstellungen</h2>
      <div className='tabs'>
        {tabs.map(([k, label]) => (
          <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'konto' && <Account />}
      {admin && tab === 'konnektoren' && <Connectors />}
      {admin && tab === 'benutzer' && <Users me={me} />}
      {admin && tab === 'tokens' && <Tokens />}
      {admin && tab === 'system' && <System />}
      {admin && tab === 'protokoll' && <Audit />}
    </div>
  );
}

function Account() {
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
        Neues Passwort (mindestens 12 Zeichen)
        <input type='password' value={next} onChange={(e) => setNext(e.target.value)} autoComplete='new-password' />
      </label>
      {msg && <div className={bad ? 'err' : 'ok'}>{msg}</div>}
      <button disabled={!current || next.length < 12}>Ändern</button>
    </form>
  );
}

function Connectors() {
  const [list, setList] = useState<any[] | null>(null);
  const load = () => {
    api('/connectors').then(setList);
  };
  useEffect(load, []);
  if (!list) return <div className='muted'>Lade …</div>;
  return (
    <div className='grid' style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))' }}>
      {list.map((c) => (
        <ConnectorRow key={c.id} c={c} onSaved={load} />
      ))}
    </div>
  );
}

function ConnectorRow({ c, onSaved }: { c: any; onSaved: () => void }) {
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

  return (
    <div className='card form' style={{ maxWidth: 'none' }}>
      <h3>{c.label}</h3>
      <label className='f'>
        Adresse
        <input value={url} onChange={(e) => setUrl(e.target.value)} />
      </label>
      <label className='f'>
        API-Schlüssel ({c.keyHelp})
        <input type='password' value={key} onChange={(e) => setKey(e.target.value)} placeholder={c.hasKey ? '•••••• (unverändert)' : 'Schlüssel eintragen'} autoComplete='off' />
      </label>
      <label className='row small'>
        <input type='checkbox' checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> aktiv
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
        <div className='small'>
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
    <div className='stack'>
      <div className='card'>
        <table>
          <thead>
            <tr>
              <th>Benutzer</th>
              <th>Rolle</th>
              <th>Letzte Anmeldung</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.map((u) => (
              <tr key={u.id}>
                <td>
                  {u.username} {u.disabled ? <span className='chip'>gesperrt</span> : null}
                </td>
                <td>
                  <select value={u.role} onChange={(e) => patch(u.id, { role: e.target.value })}>
                    <option value='admin'>Admin</option>
                    <option value='manager'>Verwalter</option>
                    <option value='viewer'>Betrachter</option>
                  </select>
                </td>
                <td>{fmtDateTime(u.lastLogin)}</td>
                <td className='row'>
                  <button className='ghost' onClick={() => patch(u.id, { disabled: !u.disabled })}>
                    {u.disabled ? 'Entsperren' : 'Sperren'}
                  </button>
                  {u.id !== me.id && (
                    <button className='danger' onClick={() => remove(u)}>
                      Löschen
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <form
        className='card form'
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <h3>Benutzer anlegen</h3>
        <input placeholder='Benutzername' value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} />
        <input type='password' placeholder='Passwort (mindestens 12 Zeichen)' value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete='new-password' />
        <select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>
          <option value='viewer'>Betrachter</option>
          <option value='manager'>Verwalter</option>
          <option value='admin'>Admin</option>
        </select>
        {msg && <div className='err'>{msg}</div>}
        <button disabled={!f.username || f.password.length < 12}>Anlegen</button>
      </form>
    </div>
  );
}

function Tokens() {
  const [list, setList] = useState<any[]>([]);
  const [name, setName] = useState('');
  const [scope, setScope] = useState('monitor');
  const [created, setCreated] = useState('');
  const load = () => {
    api('/tokens').then(setList);
  };
  useEffect(load, []);

  return (
    <div className='stack'>
      <div className='card'>
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Bereich</th>
              <th>Zuletzt genutzt</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.map((t) => (
              <tr key={t.id}>
                <td>{t.name}</td>
                <td>{t.scope === 'monitor' ? 'Monitoring' : 'Lesen'}</td>
                <td>{fmtDateTime(t.lastUsed)}</td>
                <td>
                  <button
                    className='danger'
                    onClick={() => {
                      if (confirm('Token ' + t.name + ' widerrufen?')) api('/tokens/' + t.id, { method: 'DELETE' }).then(load);
                    }}
                  >
                    Widerrufen
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <form
        className='card form'
        onSubmit={(e) => {
          e.preventDefault();
          api('/tokens', { method: 'POST', body: { name, scope } }).then((r) => {
            setCreated(r.token);
            setName('');
            load();
          });
        }}
      >
        <h3>Token anlegen (z. B. für Zabbix)</h3>
        <input placeholder='Name, z. B. zabbix' value={name} onChange={(e) => setName(e.target.value)} />
        <select value={scope} onChange={(e) => setScope(e.target.value)}>
          <option value='monitor'>Monitoring (nur /monitor und /metrics)</option>
          <option value='read'>Lesen (alle Lese-Endpunkte)</option>
        </select>
        <button disabled={!name}>Anlegen</button>
        {created && (
          <div>
            <div className='small muted'>Wird nur jetzt angezeigt:</div>
            <pre>{created}</pre>
          </div>
        )}
      </form>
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

  if (!info) return <div className='muted'>Lade …</div>;

  const install = () => {
    if (!upd?.latest) return;
    if (!confirm('Version ' + upd.latest.version + ' installieren? DORAarr ist dabei kurz nicht erreichbar. Vorher wird die Datenbank gesichert.')) return;
    setMsg('');
    api('/system/update', { method: 'POST' })
      .then((r) => setWaiting(r.to))
      .catch((e) => setMsg(e.message));
  };

  return (
    <div className='stack'>
      <div className='card'>
        <h3>Version</h3>
        <div>Installiert: <b>{info.version}</b> {info.isDev && <span className='chip'>Entwicklungsstand</span>}</div>
        {upd?.latest ? (
          <div>
            Neueste Version: <b>{upd.latest.version}</b> ({fmtDateTime(upd.latest.publishedAt)}){' '}
            {upd.available ? <span className='chip on'>Update verfügbar</span> : <span className='chip'>aktuell</span>}
          </div>
        ) : (
          <div className='muted'>{upd?.error ?? 'Noch nicht geprüft'}</div>
        )}
        {upd?.available && upd.latest.notes && <pre>{upd.latest.notes}</pre>}
        <div className='row' style={{ marginTop: 10 }}>
          <button className='ghost' onClick={() => api('/system/update/check', { method: 'POST' }).then(setUpd)}>
            Jetzt prüfen
          </button>
          {upd?.available && (
            <button onClick={install} disabled={!!waiting}>
              Update installieren
            </button>
          )}
        </div>
        {msg && <div className='err small'>{msg}</div>}
        {waiting && <div className='small'>Update läuft, die Seite lädt sich bei Erfolg neu … {updater?.message}</div>}
        <label className='f' style={{ marginTop: 14, maxWidth: 360 }}>
          Update-Modus
          <select
            value={info.updateMode}
            onChange={(e) => api('/system/settings', { method: 'PUT', body: { updateMode: e.target.value } }).then(loadAll)}
          >
            <option value='off'>Aus (nicht prüfen, nichts anzeigen)</option>
            <option value='notify'>Hinweisen (Update von Hand installieren)</option>
            <option value='auto'>Automatisch (nachts zwischen 3 und 5 Uhr)</option>
          </select>
        </label>
      </div>

      <div className='card'>
        <h3>Updater</h3>
        {updater?.reachable ? (
          <div className='small'>
            Erreichbar · Version {updater.version} · Zustand: {updater.phase}
            {updater.version !== info.version && <span className='err'> (weicht von DORAarr ab: Updater-Container neu laden)</span>}
          </div>
        ) : (
          <div className='small muted'>Nicht erreichbar: {updater?.error ?? '–'}. Ohne Updater gibt es kein Selbst-Update (siehe docs/UPDATE.md).</div>
        )}
        {updater?.log?.length > 0 && <pre>{updater.log.join('\n')}</pre>}
      </div>

      <div className='card'>
        <h3>Katalogabgleich</h3>
        <div className='small'>
          {sync?.finishedAt ? 'Letzter Lauf: ' + fmtDateTime(sync.finishedAt) + (sync.ok ? '' : ' (Fehler)') : 'Noch nicht gelaufen'}
          {sync?.counts && <span className='muted'> · Jellyfin {sync.counts.jellyfin}, Radarr {sync.counts.radarr}, Sonarr {sync.counts.sonarr}, Seerr {sync.counts.seerr}</span>}
        </div>
        {sync?.error && <div className='err small'>{sync.error}</div>}
        <div className='row' style={{ marginTop: 10 }}>
          <button
            disabled={sync?.running}
            onClick={() =>
              api('/sync', { method: 'POST' })
                .then(() => api('/sync').then(setSync))
                .catch((e) => setMsg(e.message))
            }
          >
            {sync?.running ? 'Läuft …' : 'Jetzt abgleichen'}
          </button>
        </div>
      </div>
    </div>
  );
}

function Audit() {
  const [rows, setRows] = useState<any[]>([]);
  useEffect(() => {
    api('/audit?limit=200').then(setRows);
  }, []);
  return (
    <div className='card'>
      <table>
        <thead>
          <tr>
            <th>Zeit</th>
            <th>Wer</th>
            <th>Aktion</th>
            <th>Ziel</th>
            <th>Ergebnis</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{fmtDateTime(r.ts)}</td>
              <td>{r.actor ?? ''}</td>
              <td>{r.action}</td>
              <td>{r.target ?? ''}</td>
              <td className={r.result === 'ok' ? 'ok' : 'err'}>{r.result}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
