import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { fmtDate } from '../util';
import { toast } from './actions';
import './library.css';

/** Überwachte Filme und Folgen ohne Datei. */
export default function Missing({ write }: { write: boolean }) {
  const [app, setApp] = useState<'radarr' | 'sonarr'>('radarr');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<any>(null);
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const load = useCallback(() => {
    setData(null);
    setErr('');
    api(`/missing?app=${app}&page=${page}`)
      .then(setData)
      .catch((e: Error) => setErr(e.message));
  }, [app, page]);
  useEffect(load, [load]);

  const pick = (a: 'radarr' | 'sonarr') => {
    setApp(a);
    setPage(1);
    setSel(new Set());
  };
  const search = async (ids: number[]) => {
    setBusy(true);
    try {
      await api('/missing/search', { method: 'POST', body: { app, ids } });
      toast(ids.length === 1 ? 'Suche gestartet' : `Suche für ${ids.length} Titel gestartet`);
      setSel(new Set());
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };
  const toggle = (id: number) =>
    setSel((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className='card'>
      <h3>Fehlend</h3>
      <div className='lib-bar'>
        <span className='viewtoggle' role='group' aria-label='Art'>
          <button className={app === 'radarr' ? 'active' : ''} onClick={() => pick('radarr')}>
            Filme
          </button>
          <button className={app === 'sonarr' ? 'active' : ''} onClick={() => pick('sonarr')}>
            Folgen
          </button>
        </span>
        <span className='muted small'>{data ? `${data.total} überwacht, ohne Datei` : ''}</span>
        <span className='spacer' />
        {write && sel.size > 0 && (
          <button disabled={busy || sel.size > 25} onClick={() => void search([...sel])}>
            {sel.size > 25 ? 'Höchstens 25 wählen' : `${sel.size} suchen`}
          </button>
        )}
      </div>
      {err && <div className='err small'>{err}</div>}
      {!data && !err && <div className='muted small'>Lade …</div>}
      {data?.items.length === 0 && <div className='muted small'>Es fehlt nichts.</div>}
      {data?.items.map((i: any) => (
        <div className='lib-row' key={i.id}>
          {write && <input type='checkbox' checked={sel.has(i.id)} onChange={() => toggle(i.id)} aria-label={i.title + ' auswählen'} />}
          <div className='tx'>
            <b>{i.title}</b>
            <div className='muted small'>{[i.sub, i.date ? fmtDate(i.date) : ''].filter(Boolean).join(' · ')}</div>
          </div>
          {write && (
            <button className='ghost' disabled={busy} onClick={() => void search([i.id])}>
              Suchen
            </button>
          )}
        </div>
      ))}
      {data && data.total > data.pageSize && (
        <div className='lib-bar' style={{ marginTop: 12 }}>
          <button className='ghost' disabled={page <= 1} onClick={() => setPage(page - 1)}>
            Zurück
          </button>
          <span className='muted small'>
            Seite {page} von {pages}
          </span>
          <button className='ghost' disabled={page >= pages} onClick={() => setPage(page + 1)}>
            Weiter
          </button>
        </div>
      )}
    </div>
  );
}
