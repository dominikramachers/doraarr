import { useEffect, useState } from 'react';
import { api, type Me } from '../api';
import { PageHero, ServiceIcon } from '../ui';
import { fmtDateTime } from '../util';
import { canWrite, toast } from './actions';
import './phase3.css';

interface Req {
  id: number;
  type: 'movie' | 'series';
  status: string;
  mediaStatus: string;
  title: string;
  poster: string | null;
  requestedBy: string;
  createdAt: string | null;
  seasons: number[];
  is4k: boolean;
}
interface Resp {
  total: number;
  page: number;
  pageSize: number;
  counts: Record<string, number>;
  items: Req[];
}

// Schlüssel, Beschriftung, Zähler aus der Antwort (Seerr zählt „fehlgeschlagen“ nicht)
const TABS: Array<[string, string, string | null]> = [
  ['pending', 'Offen', 'pending'],
  ['approved', 'Genehmigt', 'approved'],
  ['processing', 'In Bearbeitung', 'processing'],
  ['completed', 'Abgeschlossen', 'completed'],
  ['failed', 'Fehlgeschlagen', null],
  ['declined', 'Abgelehnt', 'declined'],
  ['all', 'Alle', 'total'],
];
const STATUS: Record<string, [string, string]> = {
  pending: ['Offen', 'run'],
  approved: ['Genehmigt', 'run'],
  declined: ['Abgelehnt', 'error'],
  failed: ['Fehlgeschlagen', 'error'],
  completed: ['Abgeschlossen', 'ok'],
};
const MEDIA: Record<string, string> = {
  available: 'Verfügbar',
  partial: 'Teilweise verfügbar',
  processing: 'In Bearbeitung',
  pending: 'Ausstehend',
  blocklisted: 'Gesperrt',
  deleted: 'Gelöscht',
};

export default function Requests({ me }: { me: Me }) {
  const write = canWrite(me.role);
  const [filter, setFilter] = useState('pending');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Resp | null>(null);
  const [err, setErr] = useState('');
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [working, setWorking] = useState<Set<number>>(new Set());
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    api<Resp>('/requests?filter=' + filter + '&page=' + page)
      .then((r) => {
        if (!alive) return;
        setData(r);
        setErr('');
      })
      .catch((e: Error) => {
        if (alive) setErr(e.message);
      });
    return () => {
      alive = false;
    };
  }, [filter, page, tick]);

  useEffect(() => {
    const t = setInterval(() => {
      if (!document.hidden) setTick((x) => x + 1);
    }, 30000);
    return () => clearInterval(t);
  }, []);

  const change = (f: string) => {
    setFilter(f);
    setPage(1);
    setSel(new Set());
    setData(null);
  };
  const mark = (id: number, on: boolean) =>
    setWorking((s) => {
      const n = new Set(s);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });

  const act = async (r: Req, action: 'approve' | 'decline' | 'retry') => {
    if (action === 'decline' && !window.confirm('Anfrage „' + r.title + '“ von ' + r.requestedBy + ' ablehnen?')) return;
    mark(r.id, true);
    try {
      await api('/requests/' + r.id + '/' + action, { method: 'POST' });
      toast(action === 'approve' ? '„' + r.title + '“ genehmigt' : action === 'decline' ? '„' + r.title + '“ abgelehnt' : '„' + r.title + '“ erneut gesendet');
      setSel((s) => {
        const n = new Set(s);
        n.delete(r.id);
        return n;
      });
      setTick((x) => x + 1);
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      mark(r.id, false);
    }
  };

  const bulk = async (action: 'approve' | 'decline') => {
    const ids = [...sel];
    const text = action === 'approve' ? ids.length + ' Anfrage(n) genehmigen? Radarr/Sonarr beginnen danach mit der Suche.' : ids.length + ' Anfrage(n) ablehnen?';
    if (!window.confirm(text)) return;
    try {
      const r = await api<{ results: Array<{ id: number; ok: boolean; error?: string }> }>('/requests/bulk', { method: 'POST', body: { ids, action } });
      const bad = r.results.filter((x) => !x.ok);
      toast(`${r.results.length - bad.length} von ${r.results.length} erledigt` + (bad.length > 0 ? '. Fehler: ' + (bad[0]?.error ?? '') : ''), bad.length > 0);
      setSel(new Set());
      setTick((x) => x + 1);
    } catch (e) {
      toast((e as Error).message, true);
    }
  };

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const pendingN = data?.counts.pending ?? 0;
  const items = data?.items ?? [];
  const selectable = write && filter === 'pending';
  const allOn = items.length > 0 && items.every((r) => sel.has(r.id));

  return (
    <div>
      <PageHero
        eyebrow='Anfragen'
        title={
          <>
            Wer was <em>möchte</em>
          </>
        }
        lead={data ? (pendingN > 0 ? (pendingN === 1 ? '1 Anfrage wartet' : pendingN + ' Anfragen warten') + ' auf eine Entscheidung.' : 'Keine offenen Anfragen.') : 'Lade …'}
        aside={
          <span className='sys' title='Seerr'>
            <ServiceIcon id='seerr' size={30} />
          </span>
        }
      />

      <div className='rq-tabs' role='tablist'>
        {TABS.map(([key, label, countKey]) => (
          <button key={key} role='tab' aria-selected={filter === key} className={filter === key ? 'active' : ''} onClick={() => change(key)}>
            {label}
            {countKey && data ? <b>{data.counts[countKey] ?? 0}</b> : null}
          </button>
        ))}
      </div>

      {err && <div className='err'>{err}</div>}
      {!data && !err && <div className='muted'>Lade …</div>}
      {data && items.length === 0 && <div className='muted'>Keine Anfragen in dieser Ansicht.</div>}

      {selectable && items.length > 0 && (
        <div className='row' style={{ marginBottom: 12 }}>
          <button className='ghost' onClick={() => setSel(allOn ? new Set() : new Set(items.map((r) => r.id)))}>
            {allOn ? 'Seite abwählen' : 'Seite auswählen'}
          </button>
          {sel.size > 0 && (
            <>
              <span className='muted small'>{sel.size} ausgewählt</span>
              <button onClick={() => void bulk('approve')}>Genehmigen</button>
              <button className='danger' onClick={() => void bulk('decline')}>
                Ablehnen
              </button>
            </>
          )}
        </div>
      )}

      <div className='rq-grid'>
        {items.map((r) => {
          const [label, tone] = STATUS[r.status] ?? [r.status, ''];
          const busy = working.has(r.id);
          return (
            <div key={r.id} className={'rq' + (sel.has(r.id) ? ' picked' : '')}>
              <div className='ph'>{r.poster && <img loading='lazy' src={'/api/v1/lookup/image?u=' + encodeURIComponent(r.poster)} alt='' />}</div>
              <div className='tx'>
                {selectable && (
                  <input
                    className='sel'
                    type='checkbox'
                    checked={sel.has(r.id)}
                    aria-label={r.title + ' auswählen'}
                    onChange={() =>
                      setSel((s) => {
                        const n = new Set(s);
                        if (n.has(r.id)) n.delete(r.id);
                        else n.add(r.id);
                        return n;
                      })
                    }
                  />
                )}
                <div className='tt'>{r.title}</div>
                <div className='muted small'>
                  {r.type === 'movie' ? 'Film' : 'Serie'}
                  {r.seasons.length > 0 ? ' · Staffel ' + r.seasons.join(', ') : ''}
                  {r.is4k ? ' · 4K' : ''}
                </div>
                <div className='muted small'>
                  von {r.requestedBy} · {fmtDateTime(r.createdAt)}
                </div>
                <div className='rq-line' style={{ marginTop: 4 }}>
                  <span className={'ax-badge ' + tone}>{label}</span>
                  <span className='small muted'>{MEDIA[r.mediaStatus] ?? ''}</span>
                </div>
                {write && (r.status === 'pending' || r.status === 'declined' || r.status === 'failed') && (
                  <div className='acts'>
                    {(r.status === 'pending' || r.status === 'declined') && (
                      <button disabled={busy} onClick={() => void act(r, 'approve')}>
                        Genehmigen
                      </button>
                    )}
                    {r.status === 'pending' && (
                      <button className='danger' disabled={busy} onClick={() => void act(r, 'decline')}>
                        Ablehnen
                      </button>
                    )}
                    {r.status === 'failed' && (
                      <button className='ghost' disabled={busy} onClick={() => void act(r, 'retry')}>
                        Erneut senden
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {data && data.total > data.pageSize && (
        <div className='rq-more'>
          <button className='ghost' disabled={page <= 1} onClick={() => setPage(page - 1)}>
            Zurück
          </button>
          <span className='muted'>
            Seite {page} von {pages} ({data.total} Anfragen)
          </span>
          <button className='ghost' disabled={page >= pages} onClick={() => setPage(page + 1)}>
            Weiter
          </button>
        </div>
      )}
    </div>
  );
}
