import type { ReactNode } from 'react';
import { fmtBytes, fmtDateTime } from '../util';
import { Bar } from './shared';
import { Glyph } from './actions';
import type { ImportTarget } from './ImportDialog';
import './phase3.css';

export interface QueueTarget {
  app: 'radarr' | 'sonarr';
  ids: number[];
  label: string;
}

/** Ein Download, wie SABnzbd ihn führt */
export interface SabJob {
  id: string;
  name: string;
  paused: boolean;
  labels: string[];
  /** Vom Server aus der Reihenfolge abgeleitet */
  live: 'active' | 'waiting' | 'paused';
}

/** Warum SABnzbd selbst angehalten hat */
const REASON: Record<string, string> = {
  ENCRYPTED: 'Passwortschutz erkannt',
  DUPLICATE: 'Duplikat',
  UNWANTED: 'unerwünschte Dateiendung',
  'TOO LARGE': 'zu groß',
  INCOMPLETE: 'unvollständig',
};
const pausedText = (j: SabJob): string => {
  const why = j.labels.map((l) => REASON[l]).filter(Boolean).join(', ');
  return 'pausiert' + (why ? ' (' + why + ')' : '');
};
const jobText = (j: SabJob): string => (j.paused ? pausedText(j) : j.live === 'active' ? 'lädt' : j.live === 'paused' ? 'pausiert' : 'wartet');

const pad = (n: number | null | undefined) => String(n ?? 0).padStart(2, '0');

const STATE: Record<string, string> = {
  downloading: 'lädt',
  importPending: 'wartet auf Import',
  importBlocked: 'Import blockiert',
  importing: 'wird importiert',
  imported: 'importiert',
  failedPending: 'Fehler, neuer Versuch',
  failed: 'fehlgeschlagen',
  ignored: 'ignoriert',
};
const STATUS: Record<string, string> = {
  queued: 'wartet',
  paused: 'pausiert',
  downloading: 'lädt',
  completed: 'fertig geladen',
  delay: 'wartet (Verzögerung)',
  downloadClientUnavailable: 'Downloader nicht erreichbar',
  warning: 'Warnung',
  failed: 'fehlgeschlagen',
};
const stateText = (d: any): string => STATE[d.state] ?? STATUS[d.status] ?? (d.state || d.status || '');

const stuck = (d: any): boolean => d.status === 'completed' && (d.state === 'importBlocked' || d.state === 'importFailed' || (d.state === 'importPending' && d.problem));

function ImportLink({ onClick }: { onClick: () => void }) {
  return (
    <a
      href='#'
      role='button'
      onClick={(e) => {
        e.preventDefault();
        onClick();
      }}
    >
      Importieren
    </a>
  );
}

function RemoveBtn({ onClick, title }: { onClick: () => void; title: string }) {
  return (
    <button
      className='iconbtn dlx'
      title={title}
      aria-label={title}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onClick();
      }}
    >
      <Glyph n='x' size={16} />
    </button>
  );
}

/** Alle Einzelheiten eines Downloads: Indexer, Downloader, Qualität, Zeiten. */
function Facts({ d, status }: { d: any; status: string }) {
  const rows: Array<[string, ReactNode]> = [
    ['Release', <span className='mono'>{d.release}</span>],
    ['Status', status || '–'],
    ['Indexer', d.indexer ?? '–'],
    ['Downloader', (d.client ?? '–') + (d.protocol ? ' · ' + d.protocol : '')],
    ['Qualität', d.quality ?? '–'],
    ['Sprache', d.languages.length > 0 ? d.languages.join(', ') : '–'],
    ['Punkte', d.score],
    ['Größe', fmtBytes(d.size) + (d.sizeLeft > 0 ? ' (noch ' + fmtBytes(d.sizeLeft) + ')' : '')],
    ['Hinzugefügt', d.added ? fmtDateTime(d.added) : '–'],
    ['Fertig ca.', d.eta ? fmtDateTime(d.eta) : '–'],
  ];
  return (
    <dl className='p3-facts'>
      {rows.map(([k, v]) => (
        <div key={k} style={{ display: 'contents' }}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Messages({ d }: { d: any }) {
  if (!d.messages || d.messages.length === 0) return null;
  return (
    <>
      {d.messages.map((m: string, i: number) => (
        <div key={i} className={'p3-msg' + (d.problem ? ' bad' : '')}>
          {m}
        </div>
      ))}
    </>
  );
}

function EpisodeChips({ d }: { d: any }) {
  const eps: any[] = d.episodes ?? [];
  const shown = eps.slice(0, 14);
  return (
    <div className='p3-eps'>
      {shown.map((e) => (
        <span key={e.queueId} className={'p3-ep' + (d.problem ? ' bad' : '')} title={e.title}>
          S{pad(e.season)}E{pad(e.number)}
        </span>
      ))}
      {eps.length > shown.length && <span className='p3-ep'>+ {eps.length - shown.length}</span>}
    </div>
  );
}

export default function QueuePanel({
  q,
  sab,
  attempts,
  order,
  onTop,
  onRemove,
  onImport,
  jobs,
  onPause,
}: {
  q: any;
  sab: any;
  /** Je Download: der wievielte Versuch */
  attempts: Record<string, { attempt: number; max: number }>;
  /** Reihenfolge in SABnzbd */
  order: string[];
  onTop: ((downloadId: string) => void) | null;
  onRemove: ((t: QueueTarget) => void) | null;
  onImport: ((t: ImportTarget | null) => void) | null;
  jobs: SabJob[];
  onPause: ((id: string, paused: boolean) => void) | null;
}) {
  if (!q) return <div className='card'><h3>Warteschlange</h3><div className='muted small'>Lade …</div></div>;
  const rad = q.radarr;
  const son = q.sonarr;
  const pos = (id: string) => {
    const n = order.indexOf(id);
    return n < 0 ? order.length : n;
  };
  const films: any[] = [...(rad?.items ?? [])].sort((a, b) => pos(a.downloadId) - pos(b.downloadId));
  const jobById = new Map(jobs.map((j) => [j.id, j]));
  const jobByName = new Map(jobs.map((j) => [j.name.toLowerCase(), j]));
  const paused = (d: any): boolean => jobById.get(d.downloadId)?.live === 'paused';
  const status = (d: any): string => {
    const j = jobById.get(d.downloadId);
    return j ? jobText(j) : stateText(d);
  };
  const toggle = (j: SabJob | undefined) =>
    onPause && j ? (
      <>
        {' · '}
        <a
          href='#'
          role='button'
          onClick={(e) => {
            e.preventDefault();
            onPause(j.id, !j.paused);
          }}
        >
          {j.paused ? 'Fortsetzen' : 'Pausieren'}
        </a>
      </>
    ) : null;
  const extra = (id: string) => {
    const a = attempts[id];
    return (
      <>
        {a ? ` · Versuch ${a.attempt} von ${a.max || '∞'}` : ''}
        {toggle(jobById.get(id))}
        {onTop && order.indexOf(id) > 0 && (
          <>
            {' · '}
            <a
              href='#'
              role='button'
              onClick={(e) => {
                e.preventDefault();
                onTop(id);
              }}
            >
              Nach oben
            </a>
          </>
        )}
      </>
    );
  };
  const shows: any[] = son?.series ?? [];

  // Downloads, die Radarr/Sonarr kennen, stehen schon dort; hier bleiben nur die, die nur SABnzbd hat
  const known = new Set<string>();
  for (const it of films) known.add(String(it.release).toLowerCase());
  for (const s of shows) for (const z of s.seasons) for (const d of z.downloads) known.add(String(d.release).toLowerCase());
  const only = (sab?.slots ?? []).filter((x: any) => !known.has(String(x.name).toLowerCase()));
  const nothing = films.length === 0 && shows.length === 0 && only.length === 0;
  const waiting = new Set<string>();
  for (const it of films) if (stuck(it)) waiting.add(it.downloadId);
  for (const s of shows) for (const z of s.seasons) for (const d of z.downloads) if (stuck(d)) waiting.add(d.downloadId);

  return (
    <div className='card'>
      <h3>Warteschlange</h3>
      {nothing && <div className='muted small'>Aktuell läuft kein Download.</div>}
      {onImport && waiting.size > 0 && (
        <div className='small imp-note' style={{ marginBottom: 8 }}>
          {waiting.size === 1 ? '1 Download wartet' : `${waiting.size} Downloads warten`} auf manuellen Import. <ImportLink onClick={() => onImport(null)} />
        </div>
      )}

      {films.map((it) => (
        <div className='dl' key={'r' + it.queueIds[0]}>
          <div className='t'>
            {onRemove && <RemoveBtn title='Aus den Downloads nehmen' onClick={() => onRemove({ app: 'radarr', ids: it.queueIds, label: it.title })} />}
            <b>{it.title}</b> <span className='muted small'>Film</span>
          </div>
          <Bar pct={it.percent} />
          <div className='small muted'>
            {it.percent} % von {fmtBytes(it.size)}
            {it.timeLeft && !paused(it) ? ' · noch ' + it.timeLeft : ''}
            {status(it) ? ' · ' + status(it) : ''}
            {extra(it.downloadId)}
          </div>
          <Messages d={it} />
          {onImport && stuck(it) && (
            <div className='small'>
              <ImportLink onClick={() => onImport({ app: 'radarr', downloadId: it.downloadId })} />
            </div>
          )}
          <details className='p3-info'>
            <summary>Details</summary>
            <Facts d={it} status={status(it)} />
          </details>
        </div>
      ))}

      {shows.map((s) => (
        <details className='grp' key={'s' + (s.seriesId ?? s.title)}>
          <summary>
            <span style={{ flex: 1, minWidth: 0 }}>
              <b>{s.title}</b>{' '}
              <span className='muted small'>
                Serie · {s.seasons.length} Staffel{s.seasons.length === 1 ? '' : 'n'}
              </span>
              {s.problems > 0 && <span className='err small'> · {s.problems} Problem(e)</span>}
              <Bar pct={s.percent} />
            </span>
            <span className='small muted'>{s.percent} %</span>
            {onRemove && (
              <RemoveBtn
                title='Alle Downloads dieser Serie aus den Downloads nehmen'
                onClick={() => onRemove({ app: 'sonarr', ids: s.seasons.flatMap((z: any) => z.downloads.flatMap((d: any) => d.queueIds)), label: s.title })}
              />
            )}
          </summary>
          <div className='sub'>
            {s.seasons.map((z: any) => (
              <details className='p3-season' key={z.number}>
                <summary>
                  <b>{z.number === 0 ? 'Specials' : 'Staffel ' + z.number}</b>
                  <span className='muted small'>
                    {z.downloads.length} Download{z.downloads.length === 1 ? '' : 's'}
                  </span>
                  {z.problems > 0 && <span className='err small'>{z.problems} Problem(e)</span>}
                  <span className='p3-sbar'>
                    <Bar pct={z.percent} />
                  </span>
                  <span className='small muted'>{z.percent} %</span>
                  {onRemove && (
                    <RemoveBtn
                      title='Diese Staffel aus den Downloads nehmen'
                      onClick={() => onRemove({ app: 'sonarr', ids: z.downloads.flatMap((d: any) => d.queueIds), label: s.title + ' ' + (z.number === 0 ? 'Specials' : 'Staffel ' + z.number) })}
                    />
                  )}
                </summary>
                {z.downloads.map((d: any) => (
                  <div className='p3-dl' key={d.downloadId}>
                    <div className='rel'>
                      {onRemove && (
                        <RemoveBtn
                          title={d.episodes.length > 1 ? 'Dieses Paket aus den Downloads nehmen' : 'Diese Folge aus den Downloads nehmen'}
                          onClick={() => onRemove({ app: 'sonarr', ids: d.queueIds, label: s.title + ' · ' + d.release })}
                        />
                      )}
                      {d.release}
                    </div>
                    <EpisodeChips d={d} />
                    <Bar pct={d.percent} />
                    <div className='small muted'>
                      {d.percent} % von {fmtBytes(d.size)}
                      {d.timeLeft && !paused(d) ? ' · noch ' + d.timeLeft : ''}
                      {' · '}
                      <span className={'p3-state' + (d.problem ? ' bad' : '')}>{status(d)}</span>
                      {d.episodes.length > 1 ? ' · Paket mit ' + d.episodes.length + ' Folgen' : ''}
                      {extra(d.downloadId)}
                    </div>
                    <Messages d={d} />
                    {onImport && stuck(d) && (
                      <div className='small'>
                        <ImportLink onClick={() => onImport({ app: 'sonarr', downloadId: d.downloadId })} />
                      </div>
                    )}
                    <details className='p3-info'>
                      <summary>Details</summary>
                      <Facts d={d} status={status(d)} />
                    </details>
                  </div>
                ))}
              </details>
            ))}
          </div>
        </details>
      ))}

      {only.length > 0 && (
        <>
          <div className='muted small' style={{ margin: '10px 0 2px' }}>
            Nur in SABnzbd
          </div>
          {only.map((x: any, i: number) => {
            const j = jobByName.get(String(x.name).toLowerCase());
            return (
              <div className='dl' key={'o' + i}>
                <div className='t'>{x.name}</div>
                <Bar pct={x.percent} />
                <div className='small muted'>
                  {Math.round(x.percent)} % · {j ? jobText(j) : x.status}
                  {x.timeLeft && j?.live !== 'paused' ? ' · noch ' + x.timeLeft : ''}
                  {toggle(j)}
                </div>
              </div>
            );
          })}
        </>
      )}
    </div>
  );
}
