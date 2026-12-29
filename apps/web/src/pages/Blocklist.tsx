import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { fmtDateTime } from '../util';
import { toast } from './actions';
import './library.css';

/** Gesperrte Releases ansehen und wieder freigeben. */
export default function Blocklist({ write }: { write: boolean }) {
  const [app, setApp] = useState<'radarr' | 'sonarr'>('radarr');
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState('');

  const load = useCallback(() => {
    setErr('');
    api('/blocklist?app=' + app)
      .then(setData)
      .catch((e: Error) => setErr(e.message));
  }, [app]);
  useEffect(() => {
    setData(null);
    load();
  }, [load]);

  const free = async (i: any) => {
    if (!window.confirm('Release wieder freigeben? Es kann dann erneut geladen werden.\n\n' + i.release)) return;
    try {
      await api('/blocklist/remove', { method: 'POST', body: { app, ids: [i.id] } });
      toast('Freigegeben');
      load();
    } catch (e) {
      toast((e as Error).message, true);
    }
  };

  return (
    <div className='card'>
      <h3>Sperrliste</h3>
      <div className='lib-bar'>
        <span className='viewtoggle' role='group' aria-label='Art'>
          <button className={app === 'radarr' ? 'active' : ''} onClick={() => setApp('radarr')}>
            Filme
          </button>
          <button className={app === 'sonarr' ? 'active' : ''} onClick={() => setApp('sonarr')}>
            Serien
          </button>
        </span>
        <span className='muted small'>{data ? `${data.total} gesperrte Releases` : ''}</span>
      </div>
      {err && <div className='err small'>{err}</div>}
      {!data && !err && <div className='muted small'>Lade …</div>}
      {data?.items.length === 0 && <div className='muted small'>Nichts gesperrt.</div>}
      {data?.items.map((i: any) => (
        <div className='lib-row' key={i.id}>
          <div className='tx'>
            <b>{i.title || i.release}</b>
            <div className='lib-path muted'>{i.release}</div>
            <div className='muted small'>
              {[fmtDateTime(i.date), i.indexer].filter(Boolean).join(' · ')}
              {i.message && <span className='err'> · {i.message}</span>}
            </div>
          </div>
          {write && (
            <button className='ghost' onClick={() => void free(i)}>
              Freigeben
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
