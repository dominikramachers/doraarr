import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { api } from '../api';
import { fmtDateTime } from '../util';
import { Avatar, Icon, ROLE_LABEL, ServiceIcon } from '../ui';
import { MsLogo, Seg } from './ssoui';
import './sso.css';

const ROLES: Array<[string, string]> = [
  ['viewer', 'Betrachter'],
  ['manager', 'Verwalter'],
  ['admin', 'Admin'],
];
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Nach der Rückkehr von Microsoft steht das Ergebnis der Probe-Anmeldung in der Adresse. */
function takeNotice(): { ok?: boolean; error?: string } | null {
  const q = new URLSearchParams(location.hash.split('?')[1] ?? '');
  const error = q.get('sso_error');
  if (!error && !q.get('sso_ok')) return null;
  history.replaceState(null, '', '#/einstellungen?tab=anmeldung');
  return error ? { error } : { ok: true };
}

function Step({ n, title, done, children }: { n: number; title: string; done?: boolean; children: ReactNode }) {
  return (
    <section className={'step' + (done ? ' done' : '')}>
      <div className='num'>{done ? <Icon name='check' size={16} /> : n}</div>
      <div>
        <h4>{title}</h4>
        {children}
      </div>
    </section>
  );
}

function CopyField({ value }: { value: string }) {
  const [ok, setOk] = useState(false);
  return (
    <div className='copyrow'>
      <code>{value}</code>
      <button
        type='button'
        className='ghost'
        onClick={() =>
          navigator.clipboard
            ?.writeText(value)
            .then(() => setOk(true))
            .catch(() => {})
        }
      >
        <Icon name={ok ? 'check' : 'copy'} size={15} /> {ok ? 'Kopiert' : 'Kopieren'}
      </button>
    </div>
  );
}

function Provider(p: {
  icon: ReactNode;
  title: string;
  sub: string;
  tested: boolean;
  enabled: boolean;
  open: boolean;
  onOpen: () => void;
  onToggle: () => void;
  children: ReactNode;
}) {
  const status = p.enabled ? 'Aktiv' : p.tested ? 'Getestet, ausgeschaltet' : 'Nicht eingerichtet';
  return (
    <div className='prov'>
      <div className='prov-head'>
        <span className='prov-ic'>{p.icon}</span>
        <div className='prov-name'>
          <b>{p.title}</b>
          <span>{p.sub}</span>
        </div>
        <span className='pill'>
          <span className={'dot ' + (p.enabled ? 'ok' : p.tested ? 'warning' : '')} />
          {status}
        </span>
        <div className='prov-act'>
          <button className='ghost' onClick={p.onOpen}>
            {p.open ? 'Schließen' : p.tested ? 'Einstellungen' : 'Einrichten'}
          </button>
          <button className={p.enabled ? 'ghost' : ''} disabled={!p.enabled && !p.tested} title={!p.enabled && !p.tested ? 'Erst einrichten und testen' : ''} onClick={p.onToggle}>
            {p.enabled ? 'Ausschalten' : 'Einschalten'}
          </button>
        </div>
      </div>
      {p.open && <div className='prov-body'>{p.children}</div>}
    </div>
  );
}

function Released({ list, reload, setMsg }: { list: any[]; reload: () => void; setMsg: (m: string) => void }) {
  if (list.length === 0) return <div className='muted small'>Noch niemand freigegeben.</div>;
  return (
    <div className='crew'>
      {list.map((u) => (
        <div className={'person' + (u.disabled ? ' dis' : '')} key={u.id}>
          <Avatar name={u.username} role={u.role} size={38} />
          <div className='pinfo'>
            <b>
              {u.displayName || u.username}
              <span className='chip on'>{ROLE_LABEL[u.role] ?? u.role}</span>
              {u.pending && <span className='chip'>wartet auf die erste Anmeldung</span>}
            </b>
            <span>Zuletzt angemeldet: {fmtDateTime(u.lastLogin)}</span>
          </div>
          <div className='pact'>
            <button
              className='danger'
              onClick={() => {
                if (!confirm('Freigabe für ' + (u.displayName || u.username) + ' entfernen? Das Konto in Managarr wird gelöscht.')) return;
                api('/auth/sso/release/' + u.id, { method: 'DELETE' })
                  .then(reload)
                  .catch((e) => setMsg(e.message));
              }}
            >
              Entfernen
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

export default function Anmeldung({ goto }: { goto: (tab: string) => void }) {
  const [data, setData] = useState<any>(null);
  const [notice] = useState(takeNotice);
  const [open, setOpen] = useState(notice ? 'microsoft' : '');
  const [msg, setMsg] = useState('');
  const load = useCallback(() => {
    api('/auth/sso')
      .then(setData)
      .catch((e) => setMsg(e.message));
  }, []);
  useEffect(load, [load]);

  if (!data) return <div className='muted'>{msg || 'Lade …'}</div>;
  const toggle = (provider: string, enabled: boolean) => {
    setMsg('');
    api('/auth/sso/' + provider, { method: 'PUT', body: { enabled } })
      .then(load)
      .catch((e) => setMsg(e.message));
  };
  const jf = data.jellyfin;
  const ms = data.microsoft;
  const jfList = data.released.filter((u: any) => u.provider === 'jellyfin');
  const msList = data.released.filter((u: any) => u.provider === 'microsoft');

  return (
    <div className='sso'>
      <div className='note'>
        Jellyfin und Microsoft sind ab Werk <b>aus</b>. Du richtest einen Weg Schritt für Schritt ein, testest ihn und schaltest ihn erst danach ein. Die Anmeldung mit Benutzername und Passwort bleibt immer als Notzugang bestehen.
      </div>
      {msg && <div className='err'>{msg}</div>}

      <Provider
        icon={<ServiceIcon id='jellyfin' size={28} />}
        title='Jellyfin'
        sub='Mit dem Jellyfin-Konto anmelden, nur für freigegebene Benutzer'
        tested={jf.tested}
        enabled={jf.enabled}
        open={open === 'jellyfin'}
        onOpen={() => setOpen(open === 'jellyfin' ? '' : 'jellyfin')}
        onToggle={() => toggle('jellyfin', !jf.enabled)}
      >
        <JellyfinSetup st={jf} released={jfList} reload={load} goto={goto} />
      </Provider>

      <Provider
        icon={<MsLogo size={26} />}
        title='Microsoft Entra'
        sub='Einmalanmeldung (SSO) mit dem Microsoft-Konto deines Verzeichnisses'
        tested={ms.tested}
        enabled={ms.enabled}
        open={open === 'microsoft'}
        onOpen={() => setOpen(open === 'microsoft' ? '' : 'microsoft')}
        onToggle={() => toggle('microsoft', !ms.enabled)}
      >
        <MicrosoftSetup st={ms} released={msList} reload={load} notice={notice} />
      </Provider>
    </div>
  );
}

function JellyfinSetup({ st, released, reload, goto }: { st: any; released: any[]; reload: () => void; goto: (tab: string) => void }) {
  const [list, setList] = useState<any>(null);
  const [role, setRole] = useState('viewer');
  const [f, setF] = useState({ username: '', password: '' });
  const [res, setRes] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const loadUsers = useCallback(() => {
    api('/auth/sso/jellyfin/users')
      .then(setList)
      .catch((e) => setList({ ok: false, error: e.message }));
  }, []);
  useEffect(loadUsers, [loadUsers]);
  const refresh = () => {
    loadUsers();
    reload();
  };

  const test = () => {
    setBusy(true);
    setRes(null);
    api('/auth/sso/jellyfin/test', { method: 'POST', body: f })
      .then((r) => {
        setF({ username: '', password: '' });
        const who = r.role ? 'Freigegeben als ' + (ROLE_LABEL[r.role] ?? r.role) + '.' : r.viaAutoAdmin ? 'Als Jellyfin-Admin automatisch zugelassen.' : 'Dieses Konto ist noch nicht freigegeben (siehe Schritt 2).';
        setRes({ ok: true, text: 'Die Zugangsdaten stimmen (' + r.name + '). ' + who });
        reload();
      })
      .catch((e) => setRes({ ok: false, text: e.message }))
      .finally(() => setBusy(false));
  };

  return (
    <>
      <Step n={1} title='Jellyfin verbinden' done={!!list?.ok}>
        {list?.ok ? (
          <p>Die Verbindung zu Jellyfin steht. Managarr nutzt dieselbe Verbindung wie im Reiter „Konnektoren“.</p>
        ) : (
          <>
            <p>Managarr braucht eine funktionierende Jellyfin-Verbindung. Trage sie im Reiter „Konnektoren“ ein und teste sie dort.</p>
            {list && <div className='note bad'>{list.error}</div>}
            <button className='ghost' onClick={() => goto('konnektoren')}>
              Zu den Konnektoren
            </button>{' '}
            <button className='ghost' onClick={loadUsers}>
              Erneut prüfen
            </button>
          </>
        )}
      </Step>

      <Step n={2} title='Festlegen, wer sich anmelden darf' done={released.length > 0 || st.autoAdmins}>
        <p>Nur Jellyfin-Benutzer, die du hier <b>freigibst</b>, kommen in Managarr hinein. Das Passwort prüft immer Jellyfin selbst, Managarr speichert keines.</p>
        <div className='checkrow'>
          <span className='muted small'>Rolle für neue Freigaben:</span>
          <Seg value={role} options={ROLES} onChange={setRole} />
        </div>
        {list?.ok ? (
          <div className='ulist'>
            {list.users.map((u: any) => (
              <div className='urow' key={u.id}>
                <span className='nm'>{u.name}</span>
                {u.admin && <span className='chip'>Jellyfin-Admin</span>}
                {u.disabled && <span className='chip'>in Jellyfin gesperrt</span>}
                {u.released ? (
                  <>
                    <span className='chip on'>freigegeben als {ROLE_LABEL[u.released] ?? u.released}</span>
                    <button
                      className='danger'
                      onClick={() => {
                        if (confirm('Freigabe für ' + u.name + ' entfernen? Das Konto in Managarr wird gelöscht.'))
                          api('/auth/sso/release/' + u.userId, { method: 'DELETE' })
                            .then(refresh)
                            .catch((e) => setMsg(e.message));
                      }}
                    >
                      Entfernen
                    </button>
                  </>
                ) : (
                  <button
                    className='ghost'
                    onClick={() =>
                      api('/auth/sso/release', { method: 'POST', body: { provider: 'jellyfin', jellyfinId: u.id, role } })
                        .then(refresh)
                        .catch((e) => setMsg(e.message))
                    }
                  >
                    Freigeben
                  </button>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className='muted small'>Die Benutzerliste erscheint, sobald Schritt 1 erledigt ist.</div>
        )}
        {msg && <div className='err small'>{msg}</div>}
        <label className='checkrow'>
          <input type='checkbox' checked={st.autoAdmins} onChange={(e) => api('/auth/sso/jellyfin', { method: 'PUT', body: { autoAdmins: e.target.checked } }).then(reload)} />
          <span>Jellyfin-Administratoren automatisch als Admin zulassen</span>
        </label>
        <div className='hint small muted'>Die Rolle änderst du später im Reiter „Benutzer“.</div>
      </Step>

      <Step n={3} title='Anmeldung testen' done={st.tested}>
        <p>Gib einmal die Jellyfin-Zugangsdaten eines Benutzers ein. Es wird nichts gespeichert und niemand angemeldet.</p>
        <form
          className='form'
          onSubmit={(e) => {
            e.preventDefault();
            test();
          }}
        >
          <label className='f'>
            Jellyfin-Benutzername
            <input value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} autoComplete='off' />
          </label>
          <label className='f'>
            Jellyfin-Passwort
            <input type='password' value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete='off' />
          </label>
          <div>
            <button disabled={busy || !f.username || !f.password || !list?.ok}>Testen</button>
          </div>
        </form>
        {res && <div className={'note ' + (res.ok ? 'good' : 'bad')}>{res.text}</div>}
        {st.tested && !res && <div className='note good'>Der Test war erfolgreich.</div>}
      </Step>

      <Step n={4} title='Einschalten' done={st.enabled}>
        {st.enabled ? (
          <p>Die Anmeldung über Jellyfin ist <b>aktiv</b>. Auf der Anmeldeseite erscheint die Auswahl „Jellyfin“.</p>
        ) : (
          <p>Mit „Einschalten“ oben rechts schaltest du die Anmeldung frei{st.tested ? '.' : ', sobald der Test gelungen ist.'}</p>
        )}
        <h4 style={{ margin: '14px 0 8px' }}>Freigegebene Jellyfin-Benutzer</h4>
        <Released list={released} reload={refresh} setMsg={setMsg} />
      </Step>
    </>
  );
}

function MicrosoftSetup({ st, released, reload, notice }: { st: any; released: any[]; reload: () => void; notice: { ok?: boolean; error?: string } | null }) {
  const [f, setF] = useState({ tenantId: st.tenantId, clientId: st.clientId, clientSecret: '', publicUrl: st.publicUrl || location.origin });
  const [rel, setRel] = useState({ upn: '', role: 'viewer' });
  const [msg, setMsg] = useState('');
  const [saved, setSaved] = useState('');
  const redirect = f.publicUrl.replace(/\/+$/, '') + '/api/v1/auth/microsoft/callback';
  const insecure = !/^https:\/\//i.test(f.publicUrl) && !/^http:\/\/(localhost|127\.0\.0\.1)/i.test(f.publicUrl);
  const valid = GUID.test(f.tenantId.trim()) && GUID.test(f.clientId.trim()) && (f.clientSecret.trim() !== '' || st.hasSecret) && !insecure;

  const save = () => {
    setMsg('');
    setSaved('');
    const body: any = { tenantId: f.tenantId.trim(), clientId: f.clientId.trim(), publicUrl: f.publicUrl.trim() };
    if (f.clientSecret.trim() !== '') body.clientSecret = f.clientSecret.trim();
    api('/auth/sso/microsoft', { method: 'PUT', body })
      .then(() => {
        setF({ ...f, clientSecret: '' });
        setSaved('Gespeichert. Bitte jetzt die Probe-Anmeldung (Schritt 4) machen.');
        reload();
      })
      .catch((e) => setMsg(e.message));
  };
  const put = (body: any) =>
    api('/auth/sso/microsoft', { method: 'PUT', body })
      .then(reload)
      .catch((e) => setMsg(e.message));
  const info = st.testInfo;

  return (
    <>
      {notice?.ok && <div className='note good'>Die Probe-Anmeldung hat geklappt.</div>}
      {notice?.error && <div className='note bad'>Die Probe-Anmeldung ist fehlgeschlagen: {notice.error}</div>}

      <Step n={1} title='App in Microsoft Entra anlegen' done={st.complete}>
        <ol>
          <li>
            Öffne das{' '}
            <a href='https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade' target='_blank' rel='noreferrer'>
              Entra-Admin-Center
            </a>{' '}
            und gehe zu <b>App-Registrierungen → Neue Registrierung</b>.
          </li>
          <li>
            Name: <b>Managarr</b>. Unterstützte Kontotypen: <b>„Nur Konten in diesem Organisationsverzeichnis“</b> (einzelner Mandant).
          </li>
          <li>
            Umleitungs-URI: Plattform <b>Web</b> und genau diese Adresse eintragen:
          </li>
        </ol>
        <CopyField value={redirect} />
        <ol start={4}>
          <li>
            Auf <b>Registrieren</b> klicken.
          </li>
        </ol>
        <label className='f' style={{ maxWidth: 560 }}>
          Adresse, unter der du Managarr öffnest
          <input value={f.publicUrl} onChange={(e) => setF({ ...f, publicUrl: e.target.value })} />
          <span className='hint'>Normalerweise stimmt der Vorschlag. Daraus entsteht die Umleitungs-URI oben.</span>
        </label>
        {insecure && <div className='note warn'>Entra erlaubt nur https:// (außer für localhost). Öffne Managarr über die https-Adresse und richte es dort ein.</div>}
      </Step>

      <Step n={2} title='Drei Werte aus Entra eintragen' done={st.complete}>
        <p>
          Auf der Übersichtsseite der neuen App stehen die <b>Anwendungs-ID (Client)</b> und die <b>Verzeichnis-ID (Mandant)</b>. Das Geheimnis legst du unter <b>Zertifikate &amp; Geheimnisse → Neuer geheimer Clientschlüssel</b> an. Kopiere danach sofort die Spalte <b>Wert</b> (nicht die „Geheimnis-ID“), sie wird nur einmal angezeigt.
        </p>
        <form
          className='form'
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <label className='f'>
            Verzeichnis-ID (Mandant)
            <input value={f.tenantId} onChange={(e) => setF({ ...f, tenantId: e.target.value })} placeholder='xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx' autoComplete='off' />
          </label>
          <label className='f'>
            Anwendungs-ID (Client)
            <input value={f.clientId} onChange={(e) => setF({ ...f, clientId: e.target.value })} placeholder='xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx' autoComplete='off' />
          </label>
          <label className='f'>
            Client-Geheimnis (Wert)
            <input type='password' value={f.clientSecret} onChange={(e) => setF({ ...f, clientSecret: e.target.value })} placeholder={st.hasSecret ? '•••••• (unverändert)' : 'Wert des Geheimnisses'} autoComplete='off' />
            <span className='hint'>Geheimnisse laufen in Entra ab (höchstens nach 24 Monaten). Merk dir das Datum und trage dann ein neues ein.</span>
          </label>
          <div>
            <button disabled={!valid}>Speichern</button>
          </div>
        </form>
        {saved && <div className='note good'>{saved}</div>}
        {msg && <div className='note bad'>{msg}</div>}
      </Step>

      <Step n={3} title='Festlegen, wer sich anmelden darf' done={st.mode === 'tenant' || released.length > 0}>
        <Seg
          value={st.mode}
          options={[
            ['released', 'Nur freigegebene Konten'],
            ['tenant', 'Alle Konten meines Verzeichnisses'],
          ]}
          onChange={(mode) => put({ mode })}
        />
        {st.mode === 'tenant' ? (
          <>
            <p style={{ marginTop: 10 }}>Jeder aus deinem Verzeichnis kommt hinein; neue Konten werden beim ersten Login automatisch angelegt. Wer hinein darf, regelst du dann in Entra: Unter <b>Unternehmensanwendungen → Managarr → Eigenschaften</b> „Zuweisung erforderlich“ auf <b>Ja</b> stellen und Benutzer zuweisen.</p>
            <div className='checkrow'>
              <span className='muted small'>Rolle für neue Konten:</span>
              <Seg value={st.defaultRole} options={ROLES.filter((r) => r[0] !== 'admin')} onChange={(defaultRole) => put({ defaultRole })} />
            </div>
          </>
        ) : (
          <>
            <p style={{ marginTop: 10 }}>Trage die Anmeldeadresse (UPN) jeder Person ein, die hinein darf. Beim ersten Login wird sie mit ihrem Microsoft-Konto verknüpft.</p>
            <form
              className='inline'
              onSubmit={(e) => {
                e.preventDefault();
                api('/auth/sso/release', { method: 'POST', body: { provider: 'microsoft', upn: rel.upn, role: rel.role } })
                  .then(() => {
                    setRel({ ...rel, upn: '' });
                    setMsg('');
                    reload();
                  })
                  .catch((er) => setMsg(er.message));
              }}
            >
              <label className='f'>
                Anmeldeadresse
                <input value={rel.upn} onChange={(e) => setRel({ ...rel, upn: e.target.value })} placeholder='name@firma.de' autoComplete='off' />
              </label>
              <Seg value={rel.role} options={ROLES} onChange={(role) => setRel({ ...rel, role })} />
              <button disabled={!rel.upn.includes('@')}>Freigeben</button>
            </form>
          </>
        )}
        <h4 style={{ margin: '16px 0 8px' }}>Freigegebene Microsoft-Konten</h4>
        <Released list={released} reload={reload} setMsg={setMsg} />
        <div className='hint small muted' style={{ marginTop: 6 }}>Die Rolle änderst du später im Reiter „Benutzer“.</div>
      </Step>

      <Step n={4} title='Probe-Anmeldung' done={st.tested}>
        <p>Du wirst kurz zu Microsoft geschickt und meldest dich dort an. Danach kommst du hierher zurück. Dabei wird alles geprüft: Geheimnis, Umleitungs-URI und Verzeichnis. Es wird kein Konto angelegt und niemand abgemeldet.</p>
        <button disabled={!st.complete} onClick={() => (location.href = '/api/v1/auth/microsoft/start?mode=test')}>
          <MsLogo size={16} /> Probe-Anmeldung starten
        </button>
        {!st.complete && <div className='hint small muted'>Erst Schritt 2 speichern.</div>}
        {info && (
          <div className='note good' style={{ marginTop: 12 }}>
            Letzte Probe: {info.name} ({info.upn}), {fmtDateTime(info.at)}.{' '}
            {info.released ? 'Dieses Konto ist freigegeben' + (info.role ? ' als ' + (ROLE_LABEL[info.role] ?? info.role) : '') + '.' : 'Dieses Konto ist noch nicht freigegeben (Schritt 3).'}
          </div>
        )}
        <div className='hint small muted' style={{ marginTop: 6 }}>Ändern sich Verzeichnis-ID, Client-ID, Geheimnis oder Adresse, muss die Probe wiederholt werden.</div>
      </Step>

      <Step n={5} title='Einschalten' done={st.enabled}>
        {st.enabled ? (
          <p>Die Anmeldung über Microsoft ist <b>aktiv</b>. Auf der Anmeldeseite erscheint die Schaltfläche „Mit Microsoft anmelden“.</p>
        ) : (
          <p>Mit „Einschalten“ oben rechts schaltest du die Anmeldung frei{st.tested ? '.' : ', sobald die Probe-Anmeldung gelungen ist.'}</p>
        )}
      </Step>
    </>
  );
}
