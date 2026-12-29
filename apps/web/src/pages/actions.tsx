import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { api } from '../api';
import { fmtBytes, fmtDate } from '../util';
import { Icon } from '../ui';
import './actions.css';
import TitleTools, { ReplaceDialog } from './TitleTools';

/** Bausteine für Aktionen: Meldungen, Popups, Löschen, interaktive Suche, Hinzufügen, Aus-den-Downloads-nehmen. */

export const canWrite = (role?: string): boolean => role === 'admin' || role === 'manager';

// ---- Meldungen ----

interface ToastMsg {
  id: number;
  text: string;
  err: boolean;
}
let toastId = 0;

export function toast(text: string, err = false): void {
  window.dispatchEvent(new CustomEvent<ToastMsg>('managarr:toast', { detail: { id: ++toastId, text, err } }));
}

export function Toasts() {
  const [list, setList] = useState<ToastMsg[]>([]);
  useEffect(() => {
    const on = (e: Event) => {
      const t = (e as CustomEvent<ToastMsg>).detail;
      setList((l) => [...l.slice(-3), t]);
      setTimeout(() => setList((l) => l.filter((x) => x.id !== t.id)), t.err ? 9000 : 4500);
    };
    window.addEventListener('managarr:toast', on);
    return () => window.removeEventListener('managarr:toast', on);
  }, []);
  if (list.length === 0) return null;
  return (
    <div className='toasts' role='status'>
      {list.map((t) => (
        <div key={t.id} className={'toast' + (t.err ? ' err' : '')}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

// ---- Kleine Symbole ----

const GLYPHS = {
  x: 'M6 6l12 12 M18 6L6 18',
  trash: 'M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13 M10 11v6 M14 11v6',
  plus: 'M12 5v14 M5 12h14',
  target: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M12 12h.01',
} as const;

export function Glyph({ n, size = 16 }: { n: keyof typeof GLYPHS; size?: number }) {
  return (
    <svg className='ico' width={size} height={size} viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth={1.8} strokeLinecap='round' strokeLinejoin='round' aria-hidden='true'>
      <path d={GLYPHS[n]} />
    </svg>
  );
}

// ---- Popup und Schalter ----

export function Modal({
  title,
  onClose,
  children,
  footer,
  wide,
}: {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div
      className='mdl-bg'
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={'mdl' + (wide ? ' wide' : '')} role='dialog' aria-modal='true'>
        <header>
          <h2>{title}</h2>
          <button className='iconbtn' onClick={onClose} aria-label='Schließen'>
            <Glyph n='x' size={18} />
          </button>
        </header>
        <div className='mbody'>{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </div>
  );
}

export function Switch({ on, onChange, disabled, label }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <button
      type='button'
      role='switch'
      aria-checked={on}
      aria-label={label}
      title={label}
      disabled={disabled}
      className={'tg' + (on ? ' on' : '')}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onChange(!on);
      }}
    >
      <i />
    </button>
  );
}

const fmtAge = (h: number): string => {
  if (h < 1) return 'unter 1 Std.';
  if (h < 48) return Math.round(h) + ' Std.';
  const d = h / 24;
  if (d < 400) return Math.round(d) + ' Tage';
  return (d / 365).toFixed(1).replace('.', ',') + ' Jahre';
};

// ---- Löschen ----

export interface SelItem {
  id: number;
  title: string;
  kind: string;
  year: number | null;
  sizeBytes: number | null;
  playCount: number;
  viewers: number;
  managed: boolean;
  systems: Record<string, boolean>;
}

function effects(i: SelItem): string[] {
  const out: string[] = [];
  if (i.systems.radarr) out.push('Radarr: Film und Datei');
  if (i.systems.sonarr) out.push('Sonarr: Serie und alle Dateien');
  if (!i.managed && i.systems.jellyfin) out.push('Jellyfin: Dateien direkt');
  else if (i.systems.jellyfin) out.push('Jellyfin: Bibliothekseintrag');
  if (i.systems.seerr) out.push('Seerr: Eintrag');
  return out;
}

const STATE: Record<string, string> = { wait: 'wartet', run: 'läuft …', ok: 'gelöscht', partial: 'teilweise', error: 'Fehler', cancelled: 'abgebrochen' };

export function DeleteDialog({ items, onClose, onDone }: { items: SelItem[]; onClose: () => void; onDone: () => void }) {
  const [targets, setTargets] = useState<SelItem[]>(items);
  const [exclude, setExclude] = useState(true);
  const [direct, setDirect] = useState(false);
  const [word, setWord] = useState('');
  const [jobId, setJobId] = useState('');
  const [job, setJob] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const total = targets.reduce((a, i) => a + (i.sizeBytes ?? 0), 0);
  const directItems = targets.filter((i) => !i.managed && i.systems.jellyfin);
  const watched = targets.filter((i) => i.playCount > 0);
  const needWord = targets.length >= 5 || targets.some((i) => i.kind === 'series');
  const ready = (!needWord || word.trim() === 'LÖSCHEN') && (directItems.length === 0 || direct);
  const running = !!jobId && !(job && job.done);

  useEffect(() => {
    if (!jobId) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      api<any>('/jobs/' + jobId)
        .then((j) => {
          if (!alive) return;
          setJob(j);
          if (!j.done) timer = setTimeout(tick, 1500);
        })
        .catch((e: Error) => {
          if (alive) setErr(e.message);
        });
    };
    tick();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [jobId]);

  const start = async (list: SelItem[]) => {
    setBusy(true);
    setErr('');
    try {
      const r = await api<{ jobId: string }>('/media/delete', {
        method: 'POST',
        body: { ids: list.map((i) => i.id), exclude, direct, confirmWord: word.trim() },
      });
      setTargets(list);
      setJob(null);
      setJobId(r.jobId);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const cancel = () => {
    api('/jobs/' + jobId + '/cancel', { method: 'POST' }).catch((e: Error) => setErr(e.message));
  };

  const items2: any[] = job?.items ?? [];
  const okN = items2.filter((i) => i.state === 'ok').length;
  const retry = items2.filter((i) => i.state === 'partial' || i.state === 'error').map((i) => i.mediaId);
  const finish = () => {
    if (okN > 0) onDone();
    onClose();
  };

  if (!jobId) {
    return (
      <Modal
        title={targets.length === 1 ? 'Titel löschen' : targets.length + ' Titel löschen'}
        onClose={onClose}
        footer={
          <>
            <button className='ghost' onClick={onClose}>
              Abbrechen
            </button>
            <button className='danger solid' disabled={!ready || busy} onClick={() => void start(targets)}>
              <Glyph n='trash' /> Endgültig löschen
            </button>
          </>
        }
      >
        <p className='muted' style={{ marginTop: 0 }}>
          Das löscht Dateien, Einträge in den Diensten und Anfragen. Es lässt sich nicht rückgängig machen. {fmtBytes(total)} werden frei.
        </p>
        {watched.length > 0 && (
          <div className='ax-warn'>
            {watched.length === 1 ? 'Ein Titel wurde' : watched.length + ' Titel wurden'} schon angesehen ({watched.map((w) => w.title).slice(0, 3).join(', ')}
            {watched.length > 3 ? ' …' : ''}).
          </div>
        )}
        <div className='ax-list'>
          {targets.map((i) => (
            <div key={i.id} className='ax-li'>
              <div>
                <b>{i.title}</b> <span className='muted small'>{i.kind === 'movie' ? 'Film' : 'Serie'}{i.year ? ' · ' + i.year : ''} · {fmtBytes(i.sizeBytes)}</span>
              </div>
              <div className='small muted'>{effects(i).join(' · ') || 'Nur der Seerr-Eintrag'}</div>
            </div>
          ))}
        </div>
        <label className='ax-chk'>
          <input type='checkbox' checked={exclude} onChange={(e) => setExclude(e.target.checked)} />
          <span>
            Auf die Ausschlussliste setzen <span className='muted small'>(Radarr/Sonarr legen den Titel nicht wieder selbst an, z. B. über Listen)</span>
          </span>
        </label>
        {directItems.length > 0 && (
          <label className='ax-chk warn'>
            <input type='checkbox' checked={direct} onChange={(e) => setDirect(e.target.checked)} />
            <span>
              {directItems.length === 1 ? '1 Titel liegt' : directItems.length + ' Titel liegen'} nur in Jellyfin (nicht in Radarr/Sonarr). Direkt über Jellyfin löschen: Die Dateien werden gelöscht, Radarr/Sonarr können
              nichts verhindern.
            </span>
          </label>
        )}
        {needWord && (
          <div style={{ marginTop: 14 }}>
            <div className='small muted' style={{ marginBottom: 6 }}>
              {targets.length >= 5 ? 'Bei fünf oder mehr Titeln' : 'Bei ganzen Serien'} zur Bestätigung <b>LÖSCHEN</b> eintippen:
            </div>
            <input value={word} onChange={(e) => setWord(e.target.value)} placeholder='LÖSCHEN' autoComplete='off' style={{ width: '100%' }} />
          </div>
        )}
        {err && <div className='err' style={{ marginTop: 12 }}>{err}</div>}
      </Modal>
    );
  }

  return (
    <Modal
      title={running ? 'Löschen läuft …' : okN === items2.length ? 'Alles gelöscht' : 'Fertig, mit Hinweisen'}
      onClose={running ? () => undefined : finish}
      wide
      footer={
        running ? (
          <button className='ghost' onClick={cancel}>
            Restliche abbrechen
          </button>
        ) : (
          <>
            {retry.length > 0 && (
              <button className='ghost' disabled={busy} onClick={() => void start(targets.filter((t) => retry.includes(t.id)))}>
                Erneut versuchen ({retry.length})
              </button>
            )}
            <button onClick={finish}>Fertig</button>
          </>
        )
      }
    >
      {err && <div className='err'>{err}</div>}
      <div className='ax-list'>
        {items2.map((it) => (
          <div key={it.mediaId} className={'ax-li st-' + it.state}>
            <div className='ax-lih'>
              <b>{it.title}</b>
              <span className={'ax-badge ' + it.state}>{STATE[it.state] ?? it.state}</span>
            </div>
            {it.steps.map((s: any, k: number) => (
              <div key={k} className={'ax-step ' + (s.ok ? 'ok' : 'bad')}>
                <span>{s.ok ? '✓' : '✗'}</span> <b>{s.name}</b> <span className='muted'>{s.detail}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
      {!running && retry.length > 0 && <div className='ax-warn'>Bei „teilweise“ ist ein Rest übrig. Ein zweiter Lauf räumt auf; die Schritte sind wiederholbar.</div>}
    </Modal>
  );
}

// ---- Interaktive Suche ----

interface Rel {
  guid: string;
  indexerId: number;
  indexer: string;
  title: string;
  size: number;
  ageHours: number;
  quality: string;
  languages: string[];
  protocol: string;
  approved: boolean;
  rejected: boolean;
  rejections: string[];
  score: number;
  downloadAllowed: boolean;
  fullSeason: boolean;
  season: number | null;
  episodes: number[];
}

type RelSort = 'best' | 'size' | 'age' | 'score';

export function ReleasesDialog({
  mediaId,
  title,
  label,
  seasonNumber,
  episodeId,
  onClose,
  onGrabbed,
}: {
  mediaId: number;
  title: string;
  label: string;
  seasonNumber?: number;
  episodeId?: number;
  onClose: () => void;
  onGrabbed: () => void;
}) {
  const [items, setItems] = useState<Rel[] | null>(null);
  const [err, setErr] = useState('');
  const [sort, setSort] = useState<RelSort>('best');
  const [onlyOk, setOnlyOk] = useState(false);
  const [q, setQ] = useState('');
  const [state, setState] = useState<Record<string, 'busy' | 'done'>>({});
  const [blockedNames, setBlockedNames] = useState<string[]>([]);
  // Staffel oder Folge gibt es nur bei Serien
  const arr = seasonNumber !== undefined || episodeId ? 'sonarr' : 'radarr';

  useEffect(() => {
    api<Record<string, { indexers?: Array<{ name: string; blocked: boolean }> } | null>>('/indexers')
      .then((r) => setBlockedNames((r[arr]?.indexers ?? []).filter((i) => i.blocked).map((i) => i.name)))
      .catch(() => undefined);
  }, [arr]);

  useEffect(() => {
    const p = new URLSearchParams();
    if (seasonNumber !== undefined) p.set('seasonNumber', String(seasonNumber));
    if (episodeId) p.set('episodeId', String(episodeId));
    let alive = true;
    api<{ items: Rel[] }>('/media/' + mediaId + '/releases?' + p.toString())
      .then((r) => {
        if (alive) setItems(r.items);
      })
      .catch((e: Error) => {
        if (alive) setErr(e.message);
      });
    return () => {
      alive = false;
    };
  }, [mediaId, seasonNumber, episodeId]);

  const key = (r: Rel) => r.indexerId + ':' + r.guid;
  const grab = async (r: Rel) => {
    if (r.rejected && !window.confirm('Dieses Release wurde von den Regeln abgelehnt:\n\n' + (r.rejections.join('\n') || 'ohne Angabe') + '\n\nTrotzdem laden?')) return;
    setState((s) => ({ ...s, [key(r)]: 'busy' }));
    try {
      await api('/media/' + mediaId + '/grab', { method: 'POST', body: { guid: r.guid, indexerId: r.indexerId } });
      setState((s) => ({ ...s, [key(r)]: 'done' }));
      toast('An den Downloader übergeben: ' + r.title.slice(0, 80));
      onGrabbed();
    } catch (e) {
      setState((s) => {
        const n = { ...s };
        delete n[key(r)];
        return n;
      });
      toast((e as Error).message, true);
    }
  };

  const shown = (items ?? [])
    .filter((r) => (!onlyOk || !r.rejected) && (!q || (r.title + ' ' + r.indexer).toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => {
      if (sort === 'size') return b.size - a.size;
      if (sort === 'age') return a.ageHours - b.ageHours;
      if (sort === 'score') return b.score - a.score;
      return Number(a.rejected) - Number(b.rejected) || b.score - a.score || b.size - a.size;
    });

  return (
    <Modal title={<>Interaktive Suche <span className='muted' style={{ fontWeight: 400 }}>· {title} · {label}</span></>} onClose={onClose} wide>
      {!items && !err && (
        <div className='muted'>
          Die Indexer werden abgefragt. Das kann bis zu einer Minute dauern und zählt gegen die Tageslimits der Indexer …
        </div>
      )}
      {blockedNames.length > 0 && <div className='ax-warn'>Gerade gesperrt: {blockedNames.join(', ')}. Die Ergebnisse können unvollständig sein.</div>}
      {err && <div className='err'>{err}</div>}
      {items && (
        <>
          <div className='filters' style={{ marginBottom: 12 }}>
            <input placeholder='Filtern …' value={q} onChange={(e) => setQ(e.target.value)} />
            <select value={sort} onChange={(e) => setSort(e.target.value as RelSort)}>
              <option value='best'>Beste zuerst</option>
              <option value='score'>Nach Punkten</option>
              <option value='size'>Nach Größe</option>
              <option value='age'>Nach Alter (neu zuerst)</option>
            </select>
            <label className='ax-chk inline'>
              <input type='checkbox' checked={onlyOk} onChange={(e) => setOnlyOk(e.target.checked)} />
              <span>Abgelehnte ausblenden</span>
            </label>
            <span className='muted small'>{shown.length} von {items.length}</span>
          </div>
          {items.length === 0 && <div className='muted'>Keine Releases gefunden.</div>}
          {shown.length > 0 && (
            <div className='listwrap'>
              <table className='reltbl'>
                <thead>
                  <tr>
                    <th>Release</th>
                    <th>Qualität</th>
                    <th>Sprache</th>
                    <th className='num'>Größe</th>
                    <th className='num'>Alter</th>
                    <th className='num'>Punkte</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => (
                    <tr key={key(r)} className={r.rejected ? 'rej' : ''}>
                      <td>
                        <div className='rt' title={r.title}>{r.title}</div>
                        <div className='small muted'>
                          {r.indexer}
                          {r.fullSeason ? ' · ganze Staffel' : ''}
                          {r.rejected && r.rejections.length > 0 && <span className='err' title={r.rejections.join('\n')}> · {r.rejections[0]}</span>}
                        </div>
                      </td>
                      <td>{r.quality || '–'}</td>
                      <td className='small'>{r.languages.join(', ') || '–'}</td>
                      <td className='num'>{fmtBytes(r.size)}</td>
                      <td className='num small'>{fmtAge(r.ageHours)}</td>
                      <td className='num'>{r.score}</td>
                      <td className='num'>
                        {!r.downloadAllowed ? (
                          <span className='muted small'>gesperrt</span>
                        ) : state[key(r)] === 'done' ? (
                          <span className='ok'>✓ geladen</span>
                        ) : (
                          <button className={r.rejected ? 'danger' : ''} disabled={state[key(r)] === 'busy'} onClick={() => void grab(r)}>
                            {r.rejected ? 'Trotzdem' : 'Laden'}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}

// ---- Hinzufügen ----

interface LookupItem {
  kind: 'movie' | 'series';
  title: string;
  year: number | null;
  overview: string | null;
  tmdbId: number | null;
  tvdbId: number | null;
  poster: string | null;
  inLibrary: boolean;
  seasons: number | null;
}
interface AddOpts {
  profiles: Array<{ id: number; name: string }>;
  roots: string[];
}

export function AddDialog({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
  const [kind, setKind] = useState<'movie' | 'series'>('movie');
  const [term, setTerm] = useState('');
  const [res, setRes] = useState<LookupItem[] | null>(null);
  const [opts, setOpts] = useState<{ radarr: AddOpts | null; sonarr: AddOpts | null } | null>(null);
  const [pick, setPick] = useState<LookupItem | null>(null);
  const [profile, setProfile] = useState(0);
  const [root, setRoot] = useState('');
  const [search, setSearch] = useState(true);
  const [monitor, setMonitorMode] = useState('all');
  const [newSeasons, setNewSeasons] = useState(true);
  const [seriesType, setSeriesType] = useState('standard');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [added, setAdded] = useState<Set<string>>(new Set());

  useEffect(() => {
    api<{ radarr: AddOpts | null; sonarr: AddOpts | null }>('/add/options')
      .then(setOpts)
      .catch((e: Error) => setErr(e.message));
  }, []);

  const cur = opts ? (kind === 'movie' ? opts.radarr : opts.sonarr) : null;
  const idOf = (i: LookupItem) => i.kind + ':' + (i.kind === 'movie' ? i.tmdbId : i.tvdbId);

  const doSearch = async () => {
    if (term.trim().length < 2) return;
    setBusy(true);
    setErr('');
    setPick(null);
    try {
      const r = await api<{ items: LookupItem[] }>('/lookup?kind=' + kind + '&term=' + encodeURIComponent(term.trim()));
      setRes(r.items);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const choose = (i: LookupItem) => {
    setPick(i);
    setProfile(cur?.profiles[0]?.id ?? 0);
    setRoot(cur?.roots[0] ?? '');
  };

  const add = async () => {
    if (!pick) return;
    setBusy(true);
    try {
      await api('/add', {
        method: 'POST',
        body: { kind: pick.kind, tmdbId: pick.tmdbId ?? undefined, tvdbId: pick.tvdbId ?? undefined, qualityProfileId: profile, rootFolderPath: root, search, ...(pick.kind === 'series' ? { monitor, monitorNewItems: newSeasons, seriesType } : {}) },
      });
      toast(`„${pick.title}“ hinzugefügt` + (search ? ', die Suche läuft' : ''));
      setAdded((s) => new Set(s).add(idOf(pick)));
      setPick(null);
      onAdded();
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title='Titel hinzufügen' onClose={onClose} wide>
      <div className='filters' style={{ marginBottom: 14 }}>
        <span className='viewtoggle' role='group' aria-label='Art'>
          <button className={kind === 'movie' ? 'active' : ''} onClick={() => { setKind('movie'); setRes(null); setPick(null); }}>
            Film
          </button>
          <button className={kind === 'series' ? 'active' : ''} onClick={() => { setKind('series'); setRes(null); setPick(null); }}>
            Serie
          </button>
        </span>
        <input
          placeholder={kind === 'movie' ? 'Filmtitel oder tmdb:123 …' : 'Serientitel oder tvdb:123 …'}
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void doSearch();
          }}
          autoFocus
        />
        <button disabled={busy || term.trim().length < 2} onClick={() => void doSearch()}>
          <Icon name='search' size={16} /> Suchen
        </button>
      </div>
      {opts && !cur && <div className='err'>{kind === 'movie' ? 'Radarr' : 'Sonarr'} ist nicht erreichbar oder nicht eingerichtet.</div>}
      {err && <div className='err'>{err}</div>}
      {res && res.length === 0 && <div className='muted'>Keine Treffer.</div>}
      <div className='ax-results'>
        {(res ?? []).map((i) => {
          const done = added.has(idOf(i));
          return (
            <div key={idOf(i)} className={'ax-res' + (pick && idOf(pick) === idOf(i) ? ' sel' : '')}>
              <div className='ph'>{i.poster && <img loading='lazy' src={'/api/v1/lookup/image?u=' + encodeURIComponent(i.poster)} alt='' />}</div>
              <div className='tx'>
                <b>{i.title}</b> <span className='muted small'>{i.year ?? ''}{i.seasons ? ' · ' + i.seasons + ' Staffeln' : ''}</span>
                <div className='small muted ov'>{i.overview ?? ''}</div>
                <div style={{ marginTop: 6 }}>
                  {i.inLibrary || done ? (
                    <span className='ok small'>✓ {done ? 'gerade hinzugefügt' : 'schon vorhanden'}</span>
                  ) : (
                    <button className='ghost' disabled={!cur} onClick={() => choose(i)}>
                      <Glyph n='plus' /> Hinzufügen …
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      {pick && cur && (
        <div className='ax-addbox'>
          <h3>„{pick.title}“ hinzufügen</h3>
          <div className='row'>
            <select value={profile} onChange={(e) => setProfile(Number(e.target.value))}>
              {cur.profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <select value={root} onChange={(e) => setRoot(e.target.value)}>
              {cur.roots.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            {pick.kind === 'series' && (
              <>
                <select aria-label='Staffeln' value={monitor} onChange={(e) => setMonitorMode(e.target.value)}>
                  <option value='all'>Alle Staffeln</option>
                  <option value='firstSeason'>Nur erste Staffel</option>
                  <option value='lastSeason'>Nur neueste Staffel</option>
                  <option value='future'>Nur kommende Folgen</option>
                  <option value='none'>Nichts überwachen</option>
                </select>
                <select aria-label='Serientyp' value={seriesType} onChange={(e) => setSeriesType(e.target.value)}>
                  <option value='standard'>Standard</option>
                  <option value='anime'>Anime</option>
                  <option value='daily'>Täglich</option>
                </select>
                <label className='ax-chk inline'>
                  <input type='checkbox' checked={newSeasons} onChange={(e) => setNewSeasons(e.target.checked)} />
                  <span>Neue Staffeln überwachen</span>
                </label>
              </>
            )}
            <label className='ax-chk inline'>
              <input type='checkbox' checked={search} onChange={(e) => setSearch(e.target.checked)} />
              <span>Sofort suchen</span>
            </label>
            <span className='spacer' />
            <button className='ghost' onClick={() => setPick(null)}>
              Abbrechen
            </button>
            <button disabled={busy || !profile || !root} onClick={() => void add()}>
              Hinzufügen
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

// ---- Aus den Downloads nehmen ----

export function QueueRemoveDialog({
  app,
  ids,
  label,
  onClose,
  onDone,
}: {
  app: 'radarr' | 'sonarr';
  ids: number[];
  label: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [mode, setMode] = useState<'unmonitor' | 'remove' | 'blocklist'>('unmonitor');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      const r = await api<{ removed: number; unmonitored: number }>('/queue/remove', { method: 'POST', body: { app, ids, mode } });
      toast(`${r.removed} Download(s) entfernt` + (r.unmonitored ? `, ${r.unmonitored} nicht mehr überwacht` : ''));
      onDone();
      onClose();
    } catch (e) {
      toast((e as Error).message, true);
      setBusy(false);
    }
  };
  const opt = (v: typeof mode, t: string, d: string) => (
    <label className='ax-radio'>
      <input type='radio' name='qm' checked={mode === v} onChange={() => setMode(v)} />
      <span>
        <b>{t}</b>
        <span className='small muted'> {d}</span>
      </span>
    </label>
  );
  return (
    <Modal
      title='Aus den Downloads nehmen'
      onClose={onClose}
      footer={
        <>
          <button className='ghost' onClick={onClose}>
            Abbrechen
          </button>
          <button disabled={busy} onClick={() => void go()}>
            Entfernen
          </button>
        </>
      }
    >
      <p style={{ marginTop: 0 }}>
        <b>{label}</b>
        <span className='muted small'> · {ids.length} Eintrag/Einträge. Der Download wird auch in SABnzbd gestoppt und gelöscht.</span>
      </p>
      {opt('unmonitor', 'Nicht mehr überwachen (empfohlen)', 'Der Titel bleibt erhalten, wird aber nicht automatisch neu gesucht oder geladen.')}
      {opt('remove', 'Nur entfernen', 'Bleibt überwacht. Radarr/Sonarr können dasselbe Release beim nächsten Durchlauf erneut holen.')}
      {opt('blocklist', 'Entfernen und Release sperren', 'Radarr/Sonarr suchen automatisch ein anderes Release.')}
    </Modal>
  );
}

// ---- Aktionen im Detail eines Titels ----

export function ArrPanel({ d, role, onDelete, onChanged }: { d: any; role: string; onDelete: () => void; onChanged: () => void }) {
  const managed = !!(d.systems.radarr || d.systems.sonarr);
  const write = canWrite(role);
  const [a, setA] = useState<any>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [rel, setRel] = useState<{ label: string; seasonNumber?: number; episodeId?: number } | null>(null);
  const [rm, setRm] = useState<{ ids: number[]; label: string } | null>(null);
  const [repl, setRepl] = useState<{ label: string; episodeId: number } | null>(null);
  const base = '/media/' + d.id;

  const load = useCallback(async () => {
    if (!managed) return;
    try {
      setA(await api(base + '/arr'));
      setErr('');
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [base, managed]);
  useEffect(() => {
    void load();
  }, [load]);

  const post = async (path: string, body: unknown, msg: (r: any) => string) => {
    setBusy(true);
    try {
      const r = await api(base + path, { method: 'POST', body });
      toast(msg(r));
      await load();
      onChanged();
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };
  const search = (scope: object, what: string) => post('/search', scope, () => 'Suche gestartet: ' + what);
  const monitor = (v: boolean, scope: object, what: string) =>
    post('/monitor', { monitored: v, ...scope }, (r) => (v ? what + ' wird überwacht' : what + ' wird nicht mehr überwacht' + (r.queueRemoved ? ', ' + r.queueRemoved + ' Download(s) entfernt' : '')));

  return (
    <div>
      <h3>Aktionen</h3>
      {!managed && (
        <div className='small muted'>
          Dieser Titel wird nicht von {d.kind === 'movie' ? 'Radarr' : 'Sonarr'} verwaltet. Suche, interaktive Suche und Überwachung gibt es erst, wenn er dort angelegt ist.
        </div>
      )}
      {managed && err && <div className='err small'>{err}</div>}
      {managed && !a && !err && <div className='muted small'>Lade …</div>}

      {a && a.app === 'radarr' && (
        <div className='ax-box'>
          <div className='ax-line'>
            <Switch on={a.monitored} disabled={!write || busy} label='Überwachung' onChange={(v) => void monitor(v, {}, '„' + d.title + '“')} />
            <span>
              {a.monitored ? 'Überwacht' : 'Nicht überwacht'}
              <span className='muted small'> {a.monitored ? '· Radarr sucht und lädt automatisch' : '· wird nicht automatisch gesucht oder geladen'}</span>
            </span>
          </div>
          <div className='ax-line small'>{a.hasFile ? 'Datei vorhanden: ' + (a.quality ?? '?') + ' · ' + fmtBytes(a.fileSize) : 'Keine Datei'}</div>
          {a.queue.map((q: any) => (
            <div key={q.id} className='ax-line small'>
              <span className={q.problem ? 'err' : ''}>↓ {q.percent} % · {q.state || q.status}{q.timeLeft ? ' · noch ' + q.timeLeft : ''}</span>
              <span className='spacer' />
              {write && (
                <button className='ghost' onClick={() => setRm({ ids: [q.id], label: d.title })}>
                  Aus Downloads nehmen
                </button>
              )}
            </div>
          ))}
          {write && (
            <div className='row' style={{ marginTop: 10 }}>
              <button disabled={busy} onClick={() => void search({}, d.title)}>
                <Icon name='search' size={16} /> Suche starten
              </button>
              <button className='ghost' onClick={() => setRel({ label: 'Film' })}>
                <Glyph n='target' /> Interaktive Suche
              </button>
            </div>
          )}
        </div>
      )}

      {a && a.app === 'sonarr' && (
        <div className='ax-box'>
          <div className='ax-line'>
            <Switch on={a.monitored} disabled={!write || busy} label='Ganze Serie überwachen' onChange={(v) => void monitor(v, {}, 'Die Serie')} />
            <span>
              {a.monitored ? 'Serie überwacht' : 'Serie nicht überwacht'}
              <span className='muted small'> · schaltet alle Staffeln und Folgen (außer Specials)</span>
            </span>
          </div>
          {a.queue.length > 0 && (
            <div className='ax-line small'>
              <span>↓ {a.queue.length} Download(s) laufen</span>
              <span className='spacer' />
              {write && (
                <button className='ghost' onClick={() => setRm({ ids: a.queue.map((q: any) => q.id), label: d.title })}>
                  Alle aus Downloads nehmen
                </button>
              )}
            </div>
          )}
          {write && (
            <div className='row' style={{ margin: '10px 0' }}>
              <button disabled={busy} onClick={() => void search({}, d.title + ' (ganze Serie)')}>
                <Icon name='search' size={16} /> Suche starten
              </button>
              <span className='small muted'>Interaktive Suche gibt es je Staffel oder Folge.</span>
            </div>
          )}
          {a.seasons.map((z: any) => (
            <details key={z.number} className='ax-sea'>
              <summary>
                <span className='ax-sn'>{z.number === 0 ? 'Specials' : 'Staffel ' + z.number}</span>
                <span className='small muted'>{z.have} von {z.total} Folgen</span>
                <span className='spacer' />
                {write && (
                  <>
                    <button className='iconbtn' title='Suche für die Staffel' disabled={busy} onClick={(e) => { e.preventDefault(); void search({ seasonNumber: z.number }, 'Staffel ' + z.number); }}>
                      <Icon name='search' size={16} />
                    </button>
                    <button className='iconbtn' title='Interaktive Suche für die Staffel' onClick={(e) => { e.preventDefault(); setRel({ label: 'Staffel ' + z.number, seasonNumber: z.number }); }}>
                      <Glyph n='target' />
                    </button>
                  </>
                )}
                <Switch on={z.monitored} disabled={!write || busy} label={'Staffel ' + z.number + ' überwachen'} onChange={(v) => void monitor(v, { seasonNumber: z.number }, 'Staffel ' + z.number)} />
              </summary>
              <div className='ax-eps'>
                {z.episodes.length === 0 && <div className='small muted'>Keine Folgen bekannt.</div>}
                {z.episodes.map((e: any) => (
                  <div key={e.id} className='ax-ep'>
                    <span className='n'>{e.number}</span>
                    <span className='t' title={e.title}>{e.title || 'Folge ' + e.number}</span>
                    <span className='small muted dt'>{e.airDate ? fmtDate(e.airDate) : ''}</span>
                    <span className={'small st ' + (e.hasFile ? 'ok' : e.queued ? '' : 'muted')} title={e.quality ?? ''}>
                      {e.hasFile ? '✓ ' + fmtBytes(e.size) : e.queued ? '↓ lädt' : '–'}
                    </span>
                    {write && (
                      <>
                        <button className='iconbtn' title='Suche für die Folge' disabled={busy} onClick={() => void search({ episodeIds: [e.id] }, 'S' + String(z.number).padStart(2, '0') + 'E' + String(e.number).padStart(2, '0'))}>
                          <Icon name='search' size={15} />
                        </button>
                        <button className='iconbtn' title='Interaktive Suche für die Folge' onClick={() => setRel({ label: 'S' + String(z.number).padStart(2, '0') + 'E' + String(e.number).padStart(2, '0'), episodeId: e.id })}>
                          <Glyph n='target' size={15} />
                        </button>
                      </>
                    )}
                    {role === 'admin' && e.hasFile && (
                      <button className='iconbtn' title='Datei ersetzen' aria-label='Datei ersetzen' onClick={() => setRepl({ label: d.title + ' · S' + String(z.number).padStart(2, '0') + 'E' + String(e.number).padStart(2, '0'), episodeId: e.id })}>
                        <Icon name='refresh' size={15} />
                      </button>
                    )}
                    <Switch on={e.monitored} disabled={!write || busy} label='Folge überwachen' onChange={(v) => void monitor(v, { episodeIds: [e.id] }, 'Folge ' + e.number)} />
                  </div>
                ))}
              </div>
            </details>
          ))}
        </div>
      )}

      {a && (
        <TitleTools
          mediaId={d.id}
          title={d.title}
          role={role}
          app={a.app}
          hasFile={!!a.hasFile}
          onChanged={() => {
            void load();
            onChanged();
          }}
        />
      )}

      {role === 'admin' && (
        <div style={{ marginTop: 14 }}>
          <button className='danger' onClick={onDelete}>
            <Glyph n='trash' /> Löschen …
          </button>
        </div>
      )}

      {rel && (
        <ReleasesDialog
          mediaId={d.id}
          title={d.title}
          label={rel.label}
          {...(rel.seasonNumber !== undefined ? { seasonNumber: rel.seasonNumber } : {})}
          {...(rel.episodeId !== undefined ? { episodeId: rel.episodeId } : {})}
          onClose={() => setRel(null)}
          onGrabbed={() => void load()}
        />
      )}
      {repl && <ReplaceDialog mediaId={d.id} label={repl.label} episodeId={repl.episodeId} onClose={() => setRepl(null)} onDone={() => void load()} />}
      {rm && (
        <QueueRemoveDialog
          app={a?.app === 'sonarr' ? 'sonarr' : 'radarr'}
          ids={rm.ids}
          label={rm.label}
          onClose={() => setRm(null)}
          onDone={() => {
            void load();
            onChanged();
          }}
        />
      )}
    </div>
  );
}
