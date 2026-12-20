import { useEffect, useState } from 'react';
import { api, type Me } from '../api';
import { fmtBytes } from '../util';

export default function Dashboard({ me }: { me: Me }) {
  const [s, setS] = useState<any>(null);
  const [err, setErr] = useState('');
  const [upd, setUpd] = useState<any>(null);

  useEffect(() => {
    let alive = true;
    const load = () =>
      api('/monitor/summary')
        .then((r) => {
          if (alive) {
            setS(r);
            setErr('');
          }
        })
        .catch((e) => {
          if (alive) setErr(e.message);
        });
    load();
    const t = setInterval(load, 15000);
    api('/system/update')
      .then((r) => {
        if (alive) setUpd(r);
      })
      .catch(() => {});
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  if (err) return <div className='err'>{err}</div>;
  if (!s) return <div className='muted'>Lade …</div>;

  const q = s.queue ?? {};
  const st = s.storage;
  const used = st ? 100 - st.freePercent : 0;

  return (
    <div className='stack'>
      {upd?.available && (
        <div className='banner'>
          <b>Update verfügbar:</b> Version {upd.latest.version} (installiert: {upd.current})
          {me.role === 'admin' && (
            <>
              <span className='spacer' />
              <a href='#/einstellungen' style={{ color: '#fff' }}>
                Zu den Einstellungen
              </a>
            </>
          )}
        </div>
      )}

      <h2>Komponenten</h2>
      <div className='grid'>
        {s.components.map((c: any) => (
          <div className='card' key={c.id}>
            <div className='row'>
              <b>
                <span className={'dot ' + (c.state === 'unconfigured' ? '' : c.state)} />
                {c.label}
              </b>
              <span className='spacer' />
              <span className='muted small'>{c.version ?? ''}</span>
            </div>
            {c.state === 'unconfigured' ? (
              <div className='muted small'>Nicht eingerichtet</div>
            ) : (
              <div className='small muted'>
                {c.ok ? 'Antwort ' + c.responseMs + ' ms' : <span className='err'>{c.error}</span>}
                {c.warnings > 0 && <span> · {c.warnings} Warnung(en)</span>}
                {c.errors > 0 && <span className='err'> · {c.errors} Fehler</span>}
              </div>
            )}
            {c.messages.map((m: string, i: number) => (
              <div className='small' key={i} style={{ marginTop: 6 }}>
                {m}
              </div>
            ))}
          </div>
        ))}
      </div>

      <h2>Betrieb</h2>
      <div className='grid'>
        <div className='card'>
          <h3>Warteschlange</h3>
          <div className='small'>Radarr: {q.radarr ? q.radarr.total + ' (Fehler ' + q.radarr.errors + ')' : '–'}</div>
          <div className='small'>Sonarr: {q.sonarr ? q.sonarr.total + ' (Fehler ' + q.sonarr.errors + ')' : '–'}</div>
          <div className='small'>
            SABnzbd:{' '}
            {q.sabnzbd ? q.sabnzbd.slots + ' Aufträge, ' + Math.round(q.sabnzbd.speedKBs) + ' KB/s' + (q.sabnzbd.paused ? ', pausiert' : '') : '–'}
          </div>
        </div>
        <div className='card'>
          <h3>Indexer und Anfragen</h3>
          <div className='small'>
            Indexer: {s.indexers ? s.indexers.enabled + ' aktiv, ' + s.indexers.blocked + ' gesperrt' : '–'}
          </div>
          <div className='small'>Offene Anfragen: {s.requests ? s.requests.pending : '–'}</div>
        </div>
        <div className='card'>
          <h3>Speicher</h3>
          {st ? (
            <>
              <div className='bar'>
                <div style={{ width: used + '%' }} />
              </div>
              <div className='small'>
                {fmtBytes(st.freeBytes)} frei von {fmtBytes(st.totalBytes)} ({st.freePercent} % frei)
              </div>
            </>
          ) : (
            <div className='muted small'>Nicht lesbar</div>
          )}
        </div>
        <div className='card'>
          <h3>Unstimmigkeiten</h3>
          {s.issues ? (
            <>
              <div className='small'>Nicht in Radarr/Sonarr: {s.issues.unmanaged}</div>
              <div className='small'>Fehlt in Jellyfin: {s.issues.missingInJellyfin}</div>
              <div className='small'>Nur in Seerr: {s.issues.seerrOnly}</div>
              <div className='small'>Seerr "verfügbar" ohne Datei: {s.issues.seerrStale}</div>
            </>
          ) : (
            <div className='muted small'>Noch kein Katalogabgleich</div>
          )}
        </div>
      </div>
    </div>
  );
}
