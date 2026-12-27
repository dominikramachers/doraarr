import { useEffect, useState } from 'react';
import { api, type Me } from '../api';
import { fmtBytes, fmtDate, seerrLabel } from '../util';
import { Icon, PageHero, SERVICES, ServiceIcon } from '../ui';
import { AddDialog, DeleteDialog, Glyph, canWrite, toast, type SelItem } from './actions';
import { AdoptDialog, ArrPanel3 } from './phase3';
import { FilterSheet } from '../sheet';

interface Filters {
  q: string;
  kind: string;
  genre: string;
  managed: string;
  seerr: string;
  played: string;
  scope: string;
  sort: string;
  dir: string;
  page: number;
}

const INITIAL: Filters = { q: '', kind: '', genre: '', managed: '', seerr: '', played: '', scope: 'library', sort: 'title', dir: 'asc', page: 1 };

/** Startfilter aus der Adresse, z. B. #/katalog?played=never&sort=size&dir=desc (Verweise von der Übersicht). */
function initialFilters(): Filters {
  const p = new URLSearchParams(location.hash.split('?')[1] ?? '');
  const g = (k: string, fallback = '') => p.get(k) ?? fallback;
  return {
    ...INITIAL,
    q: g('q'),
    kind: g('kind'),
    genre: g('genre'),
    managed: g('managed'),
    seerr: g('seerr'),
    played: g('played'),
    scope: g('scope', 'library'),
    sort: g('sort', 'title'),
    dir: g('dir', 'asc') === 'desc' ? 'desc' : 'asc',
  };
}

type View = 'grid' | 'list';
const VIEW_KEY = 'managarr.catalog.view';

function loadView(): View {
  try {
    return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'grid';
  } catch {
    return 'grid';
  }
}

const SYSTEMS = ['jellyfin', 'radarr', 'sonarr', 'seerr'] as const;

/** Zeigt die beteiligten Systeme als Logos; fehlende sind ausgegraut. */
function Systems({ systems }: { systems: any }) {
  return (
    <>
      {SYSTEMS.map((k) => (
        <span key={k} className={'sysc' + (systems?.[k] ? '' : ' off')} title={SERVICES[k].label + (systems?.[k] ? '' : ' (nicht vorhanden)')}>
          <ServiceIcon id={k} size={16} />
        </span>
      ))}
    </>
  );
}

const toSel = (it: any): SelItem => ({
  id: it.id,
  title: it.title,
  kind: it.kind,
  year: it.year ?? null,
  sizeBytes: it.sizeBytes ?? null,
  playCount: it.playCount ?? 0,
  viewers: it.viewers ?? 0,
  managed: !!it.managed,
  systems: it.systems ?? {},
});

export default function Catalog({ me }: { me: Me }) {
  const [f, setF] = useState<Filters>(initialFilters);
  const [view, setViewState] = useState<View>(loadView);
  const [data, setData] = useState<{ items: any[]; total: number; pageSize: number } | null>(null);
  const [genres, setGenres] = useState<any[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  const [err, setErr] = useState('');
  const [tick, setTick] = useState(0);
  const [sel, setSel] = useState<Map<number, SelItem>>(new Map());
  const [delItems, setDelItems] = useState<SelItem[] | null>(null);
  const [adoptItems, setAdoptItems] = useState<SelItem[] | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const write = canWrite(me.role);
  const admin = me.role === 'admin';

  const setView = (v: View) => {
    setViewState(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* Speicher gesperrt: Auswahl gilt nur bis zum Neuladen */
    }
  };

  useEffect(() => {
    api('/genres')
      .then(setGenres)
      .catch(() => {});
  }, [tick]);

  useEffect(() => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) if (v !== '' && v !== 1) p.set(k, String(v));
    if (f.page > 1) p.set('page', String(f.page));
    const t = setTimeout(
      () => {
        api('/media?' + p.toString())
          .then((r) => {
            setData(r);
            setErr('');
          })
          .catch((e) => setErr(e.message));
      },
      f.q ? 250 : 0,
    );
    return () => clearTimeout(t);
  }, [f, tick]);

  const set = (patch: Partial<Filters>) => setF((cur) => ({ ...cur, page: 1, ...patch }));
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  const toggle = (it: any) =>
    setSel((m) => {
      const n = new Map(m);
      if (n.has(it.id)) n.delete(it.id);
      else n.set(it.id, toSel(it));
      return n;
    });
  const pageAll = !!data && data.items.length > 0 && data.items.every((it) => sel.has(it.id));
  const togglePage = () =>
    setSel((m) => {
      const n = new Map(m);
      for (const it of data?.items ?? []) {
        if (pageAll) n.delete(it.id);
        else n.set(it.id, toSel(it));
      }
      return n;
    });
  const selTotal = [...sel.values()].reduce((a, i) => a + (i.sizeBytes ?? 0), 0);
  // Nur in Jellyfin: lassen sich in Radarr/Sonarr übernehmen
  const adoptable = [...sel.values()].filter((i) => !i.managed && i.systems.jellyfin);

  const bulk = async (action: 'search' | 'monitor' | 'unmonitor') => {
    const ids = [...sel.keys()];
    if (action === 'search') {
      if (ids.length > 25) return toast('Die Suche ist auf 25 Titel auf einmal begrenzt.', true);
      if (!window.confirm('Suche für ' + ids.length + ' Titel starten? Jede Suche fragt alle Indexer ab und zählt gegen deren Tageslimits.')) return;
    }
    try {
      const r = await api<{ results: Array<{ title: string; ok: boolean; error?: string }> }>('/media/bulk', { method: 'POST', body: { action, ids } });
      const bad = r.results.filter((x) => !x.ok);
      toast(
        `${r.results.length - bad.length} von ${r.results.length} erledigt` + (bad.length > 0 ? '. Fehler: ' + bad.slice(0, 2).map((b) => `${b.title}: ${b.error ?? ''}`).join('; ') : ''),
        bad.length > 0,
      );
      setTick((t) => t + 1);
    } catch (e) {
      toast((e as Error).message, true);
    }
  };

  const Check = ({ it }: { it: any }) => (
    <input type='checkbox' checked={sel.has(it.id)} onChange={() => toggle(it)} aria-label={it.title + ' auswählen'} />
  );

  return (
    <div>
      <PageHero
        eyebrow='Katalog'
        title={
          <>
            Der ganze <em>Bestand</em>
          </>
        }
        lead={data ? data.total.toLocaleString('de-DE') + ' Titel passen zu den Filtern.' : 'Lade …'}
        aside={
          write ? (
            <button onClick={() => setAddOpen(true)}>
              <Glyph n='plus' /> Titel hinzufügen
            </button>
          ) : undefined
        }
      />
      <div className='filters'>
        <input placeholder='Suchen …' value={f.q} onChange={(e) => set({ q: e.target.value })} />
        <FilterSheet count={(['kind', 'genre', 'managed', 'seerr', 'played', 'scope', 'sort', 'dir'] as const).filter((k) => f[k] !== INITIAL[k]).length}>
        <select value={f.kind} onChange={(e) => set({ kind: e.target.value })}>
          <option value=''>Filme und Serien</option>
          <option value='movie'>Filme</option>
          <option value='series'>Serien</option>
        </select>
        <select value={f.genre} onChange={(e) => set({ genre: e.target.value })}>
          <option value=''>Alle Genres</option>
          {genres.map((g) => (
            <option key={g.genre} value={g.genre}>
              {g.genre} ({g.count})
            </option>
          ))}
        </select>
        <select value={f.managed} onChange={(e) => set({ managed: e.target.value })}>
          <option value=''>Verwaltung egal</option>
          <option value='1'>In Radarr/Sonarr</option>
          <option value='0'>Nicht in Radarr/Sonarr</option>
        </select>
        <select value={f.seerr} onChange={(e) => set({ seerr: e.target.value })}>
          <option value=''>Seerr egal</option>
          <option value='5'>Verfügbar</option>
          <option value='3'>In Bearbeitung</option>
          <option value='2'>Ausstehend</option>
          <option value='none'>Nicht angefragt</option>
        </select>
        <select value={f.played} onChange={(e) => set({ played: e.target.value })}>
          <option value=''>Abrufe egal</option>
          <option value='played'>Schon gesehen</option>
          <option value='never'>Nie gesehen</option>
        </select>
        <select value={f.scope} onChange={(e) => set({ scope: e.target.value })}>
          <option value='library'>Bibliothek</option>
          <option value='orphans'>Nur in Seerr</option>
          <option value='stale'>Seerr „verfügbar“ ohne Datei</option>
        </select>
        <select value={f.sort} onChange={(e) => set({ sort: e.target.value })}>
          <option value='title'>Titel</option>
          <option value='year'>Jahr</option>
          <option value='added'>Hinzugefügt</option>
          <option value='rating'>Bewertung</option>
          <option value='size'>Größe</option>
          <option value='plays'>Abrufe</option>
          <option value='viewers'>Zuschauer</option>
          <option value='last'>Zuletzt gesehen</option>
        </select>
        <button className='ghost' onClick={() => set({ dir: f.dir === 'asc' ? 'desc' : 'asc' })}>
          {f.dir === 'asc' ? '↑ aufsteigend' : '↓ absteigend'}
        </button>
        </FilterSheet>
        <span className='viewtoggle' role='group' aria-label='Ansicht'>
          <button className={view === 'grid' ? 'active' : ''} onClick={() => setView('grid')} title='Rasteransicht' aria-pressed={view === 'grid'}>
            <Icon name='grid2' size={16} /> Raster
          </button>
          <button className={view === 'list' ? 'active' : ''} onClick={() => setView('list')} title='Listenansicht' aria-pressed={view === 'list'}>
            <Icon name='list' size={16} /> Liste
          </button>
        </span>
        {write && data && data.items.length > 0 && (
          <button className='ghost' onClick={togglePage}>
            {pageAll ? 'Seite abwählen' : 'Seite auswählen'}
          </button>
        )}
      </div>

      {f.scope === 'stale' && (
        <div className='muted small' style={{ marginBottom: 12 }}>
          Seerr führt diese Titel als verfügbar, aber weder Jellyfin noch Radarr/Sonarr haben eine Datei dazu. Meist wurde die Datei gelöscht oder Seerr zeigt auf eine falsche TMDB-Nummer. Ein Klick auf den Titel zeigt TMDB- und
          Seerr-Nummer. Zurücksetzen: in Seerr den Titel öffnen und „Daten löschen“ wählen.
        </div>
      )}

      {err && <div className='err'>{err}</div>}
      {data && data.total === 0 && <div className='muted'>Keine Treffer. Falls der Katalog leer ist: unter Einstellungen → System den Abgleich starten.</div>}

      {view === 'grid' ? (
        <div className={'posters' + (sel.size > 0 ? ' picking' : '')}>
          {data?.items.map((it) => (
            <div className={'poster' + (sel.has(it.id) ? ' picked' : '')} key={it.id} onClick={() => setOpen(it.id)}>
              <div className='img'>
                <span className='kind'>{it.kind === 'movie' ? 'Film' : 'Serie'}</span>
                {write && (
                  <label className='selbox' onClick={(e) => e.stopPropagation()}>
                    <Check it={it} />
                  </label>
                )}
                {it.poster ? <img loading='lazy' src={'/api/v1/media/' + it.id + '/image?w=300'} alt='' /> : <span>Kein Bild</span>}
              </div>
              <div className='meta'>
                <div className='t' title={it.title}>
                  {it.title}
                </div>
                <div className='muted small'>
                  {it.year ? it.year : '–'}
                  {it.playCount > 0 ? ' · ' + it.playCount + '× gesehen' : ''}
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        data &&
        data.items.length > 0 && (
          <div className='listwrap'>
            <table className='list'>
              <thead>
                <tr>
                  {write && (
                    <th className='sel'>
                      <input type='checkbox' checked={pageAll} onChange={togglePage} aria-label='Seite auswählen' />
                    </th>
                  )}
                  <th className='thumb' />
                  <th>Titel</th>
                  <th>Art</th>
                  <th>Jahr</th>
                  <th>Genres</th>
                  <th className='num'>Größe</th>
                  <th className='num'>Abrufe</th>
                  <th>Zuletzt gesehen</th>
                  <th>Seerr</th>
                  <th>Systeme</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((it) => (
                  <tr key={it.id} className={sel.has(it.id) ? 'picked' : ''} onClick={() => setOpen(it.id)}>
                    {write && (
                      <td className='sel' onClick={(e) => e.stopPropagation()}>
                        <Check it={it} />
                      </td>
                    )}
                    <td className='thumb'>
                      <div className='ph'>{it.poster && <img loading='lazy' src={'/api/v1/media/' + it.id + '/image?w=80'} alt='' />}</div>
                    </td>
                    <td className='tt'>{it.title}</td>
                    <td>{it.kind === 'movie' ? 'Film' : 'Serie'}</td>
                    <td>{it.year ?? '–'}</td>
                    <td className='muted small'>{it.genres.slice(0, 3).join(', ') || '–'}</td>
                    <td className='num'>{fmtBytes(it.sizeBytes)}</td>
                    <td className='num'>{it.playCount > 0 ? it.playCount + '× (' + it.viewers + ')' : '–'}</td>
                    <td className='small'>{fmtDate(it.lastPlayed)}</td>
                    <td className='small'>{seerrLabel(it.seerrStatus)}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <Systems systems={it.systems} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}

      {data && data.total > data.pageSize && (
        <div className='row' style={{ marginTop: 20 }}>
          <button className='ghost' disabled={f.page <= 1} onClick={() => setF({ ...f, page: f.page - 1 })}>
            Zurück
          </button>
          <span className='muted'>
            Seite {f.page} von {pages} ({data.total} Titel)
          </span>
          <button className='ghost' disabled={f.page >= pages} onClick={() => setF({ ...f, page: f.page + 1 })}>
            Weiter
          </button>
        </div>
      )}

      {write && sel.size > 0 && open === null && (
        <div className='selbar'>
          <b>{sel.size} ausgewählt</b>
          <span className='muted small'>{fmtBytes(selTotal)}</span>
          <button className='ghost' onClick={() => setSel(new Map())}>
            Aufheben
          </button>
          <span className='sp' />
          <button className='ghost' onClick={() => void bulk('search')}>
            Suche starten
          </button>
          <button className='ghost' onClick={() => void bulk('monitor')}>
            Überwachen
          </button>
          <button className='ghost' onClick={() => void bulk('unmonitor')}>
            Nicht überwachen
          </button>
          {adoptable.length > 0 && (
            <button className='ghost' onClick={() => setAdoptItems(adoptable)} title='Nur in Jellyfin: in Radarr/Sonarr anlegen, Dateien bleiben unberührt'>
              Übernehmen ({adoptable.length})
            </button>
          )}
          {admin && (
            <button className='danger' onClick={() => setDelItems([...sel.values()])}>
              <Glyph n='trash' /> Löschen …
            </button>
          )}
        </div>
      )}

      {open !== null && <Detail id={open} me={me} onClose={() => setOpen(null)} onChanged={() => setTick((t) => t + 1)} onDelete={(it) => setDelItems([it])} />}
      {addOpen && <AddDialog onClose={() => setAddOpen(false)} onAdded={() => setTimeout(() => setTick((t) => t + 1), 8000)} />}
      {adoptItems && (
        <AdoptDialog
          items={adoptItems}
          onClose={() => setAdoptItems(null)}
          onDone={() => {
            setSel(new Map());
            setTick((t) => t + 1);
          }}
        />
      )}
      {delItems && (
        <DeleteDialog
          items={delItems}
          onClose={() => setDelItems(null)}
          onDone={() => {
            setSel(new Map());
            setOpen(null);
            setTick((t) => t + 1);
          }}
        />
      )}
    </div>
  );
}

function Detail({ id, me, onClose, onChanged, onDelete }: { id: number; me: Me; onClose: () => void; onChanged: () => void; onDelete: (it: SelItem) => void }) {
  const [d, setD] = useState<any>(null);
  const [rev, setRev] = useState(0);
  useEffect(() => {
    api('/media/' + id)
      .then(setD)
      .catch(() => setD(null));
  }, [id, rev]);

  return (
    <div className='drawer-bg' onClick={onClose}>
      <div className='drawer' onClick={(e) => e.stopPropagation()}>
        <div className='row'>
          <span className='spacer' />
          <button className='ghost' onClick={onClose}>
            Schließen
          </button>
        </div>
        {!d ? (
          <div className='muted'>Lade …</div>
        ) : (
          <div className='stack'>
            <div className='head'>
              {d.poster && <img src={'/api/v1/media/' + d.id + '/image?w=400'} alt='' />}
              <div>
                <h2>{d.title}</h2>
                <div className='muted'>
                  {d.kind === 'movie' ? 'Film' : 'Serie'}
                  {d.year ? ' · ' + d.year : ''}
                  {d.runtimeMin ? ' · ' + d.runtimeMin + ' Min.' : ''}
                  {d.rating ? ' · ★ ' + d.rating.toFixed(1) : ''}
                </div>
                <div style={{ marginTop: 8 }}>
                  {d.genres.map((g: string) => (
                    <span className='chip' key={g}>
                      {g}
                    </span>
                  ))}
                </div>
              </div>
            </div>
            {d.overview && <div className='small'>{d.overview}</div>}
            <div>
              <h3>Vorhanden in</h3>
              {SYSTEMS.map((k) => (
                <span key={k} className={'chip' + (d.systems[k] ? ' on' : '')} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <ServiceIcon id={k} size={14} />
                  {SERVICES[k].label}
                </span>
              ))}
              <div className='small muted' style={{ marginTop: 6 }}>
                Seerr: {seerrLabel(d.seerrStatus)}
                {d.monitored !== null && ' · ' + (d.monitored ? 'überwacht' : 'nicht überwacht')}
              </div>
              {d.ids && (d.ids.tmdb || d.ids.seerr) && (
                <div className='small muted mono' style={{ marginTop: 4 }}>
                  TMDB {d.ids.tmdb ?? '–'} · Seerr-Nr. {d.ids.seerr ?? '–'}
                </div>
              )}
            </div>
            <div className='small'>
              <div>Größe: {fmtBytes(d.sizeBytes)}</div>
              <div>Hinzugefügt: {fmtDate(d.addedAt)}</div>
              {d.path && <div className='muted mono'>{d.path}</div>}
            </div>
            {(canWrite(me.role) || me.role === 'admin') && (
              <ArrPanel3
                d={d}
                role={me.role}
                onChanged={() => {
                  onChanged();
                  setRev((r) => r + 1);
                }}
                onDelete={() =>
                  onDelete({
                    id: d.id,
                    title: d.title,
                    kind: d.kind,
                    year: d.year ?? null,
                    sizeBytes: d.sizeBytes ?? null,
                    playCount: d.playCount ?? 0,
                    viewers: d.viewers ?? 0,
                    managed: !!d.managed,
                    systems: d.systems ?? {},
                  })
                }
              />
            )}
            <div>
              <h3>
                Abrufe ({d.playCount} insgesamt, {d.viewers} Zuschauer)
              </h3>
              {d.plays.length === 0 ? (
                <div className='muted small'>Noch nie gesehen</div>
              ) : (
                <table>
                  <thead>
                    <tr>
                      <th>Nutzer</th>
                      <th>Abrufe</th>
                      <th>Zuletzt</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.plays.map((p: any) => (
                      <tr key={p.user}>
                        <td>{p.user}</td>
                        <td>{p.plays}</td>
                        <td>{fmtDate(p.lastPlayed)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
