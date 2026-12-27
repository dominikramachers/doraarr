import { useEffect, useState } from 'react';
import { api } from '../api';
import { fmtBytes } from '../util';
import { ArrPanel, Modal, canWrite } from './actions';
import './phase3.css';

interface Item {
  id: number;
  title: string;
  kind: string;
}
interface AddOpts {
  profiles: Array<{ id: number; name: string }>;
  roots: string[];
}
interface AdoptResult {
  id: number;
  title: string;
  ok: boolean;
  detail: string;
}

// ---- Übernehmen: Titel, die nur in Jellyfin liegen, in Radarr/Sonarr anlegen ----

export function AdoptDialog({ items, onClose, onDone }: { items: Item[]; onClose: () => void; onDone: () => void }) {
  const [opts, setOpts] = useState<{ radarr: AddOpts | null; sonarr: AddOpts | null } | null>(null);
  const [monitored, setMonitored] = useState(false);
  const [rp, setRp] = useState(0);
  const [sp, setSp] = useState(0);
  const [phase, setPhase] = useState<'setup' | 'run' | 'done'>('setup');
  const [results, setResults] = useState<AdoptResult[]>([]);
  const [err, setErr] = useState('');
  const movies = items.filter((i) => i.kind === 'movie').length;
  const shows = items.length - movies;

  useEffect(() => {
    api<{ radarr: AddOpts | null; sonarr: AddOpts | null }>('/add/options')
      .then((o) => {
        setOpts(o);
        setRp(o.radarr?.profiles[0]?.id ?? 0);
        setSp(o.sonarr?.profiles[0]?.id ?? 0);
      })
      .catch((e: Error) => setErr(e.message));
  }, []);

  const start = async () => {
    setPhase('run');
    const out: AdoptResult[] = [];
    for (let i = 0; i < items.length; i += 5) {
      const part = items.slice(i, i + 5);
      try {
        const r = await api<{ results: AdoptResult[] }>('/media/adopt', {
          method: 'POST',
          body: { ids: part.map((x) => x.id), monitored, radarrProfileId: rp || undefined, sonarrProfileId: sp || undefined },
        });
        out.push(...r.results);
      } catch (e) {
        out.push(...part.map((x) => ({ id: x.id, title: x.title, ok: false, detail: (e as Error).message })));
      }
      setResults([...out]);
    }
    setPhase('done');
  };

  const okN = results.filter((r) => r.ok).length;
  const finish = () => {
    if (okN > 0) onDone();
    onClose();
  };

  if (phase !== 'setup') {
    return (
      <Modal
        title={phase === 'run' ? 'Übernehmen läuft … (' + results.length + ' von ' + items.length + ')' : okN === items.length ? 'Alles übernommen' : 'Fertig, mit Hinweisen'}
        onClose={phase === 'run' ? () => undefined : finish}
        wide
        footer={phase === 'done' ? <button onClick={finish}>Fertig</button> : undefined}
      >
        <div className='ax-list' style={{ maxHeight: '56vh' }}>
          {results.map((r) => (
            <div key={r.id} className={'ax-li ' + (r.ok ? 'st-ok' : 'st-error')}>
              <div className='ax-lih'>
                <b>{r.title}</b>
                <span className={'ax-badge ' + (r.ok ? 'ok' : 'error')}>{r.ok ? 'übernommen' : 'Fehler'}</span>
              </div>
              <div className={'small ' + (r.ok ? 'muted' : 'err')}>{r.detail}</div>
            </div>
          ))}
          {phase === 'run' && <div className='muted small'>Bitte warten. Jeder Titel wird einzeln angelegt.</div>}
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      title={items.length === 1 ? 'In Radarr/Sonarr übernehmen' : items.length + ' Titel übernehmen'}
      onClose={onClose}
      footer={
        <>
          <button className='ghost' onClick={onClose}>
            Abbrechen
          </button>
          <button disabled={!opts} onClick={() => void start()}>
            Übernehmen
          </button>
        </>
      }
    >
      <p className='muted' style={{ marginTop: 0 }}>
        {movies > 0 && 'Filme werden in Radarr angelegt'}
        {movies > 0 && shows > 0 && ', '}
        {shows > 0 && 'Serien in Sonarr'}. Der Eintrag zeigt auf den bestehenden Ordner. <b>Dateien werden nicht verschoben, umbenannt oder neu geladen.</b> Danach lässt sich der Titel über Managarr
        vollständig und korrekt löschen.
      </p>
      {items.length <= 6 && (
        <div className='ax-list' style={{ maxHeight: 160 }}>
          {items.map((i) => (
            <div key={i.id} className='ax-li'>
              <b>{i.title}</b> <span className='muted small'>{i.kind === 'movie' ? 'Film' : 'Serie'}</span>
            </div>
          ))}
        </div>
      )}
      {opts && (movies > 0 || shows > 0) && (
        <div className='row' style={{ margin: '12px 0' }}>
          {movies > 0 && opts.radarr && (
            <label className='f'>
              Qualitätsprofil Radarr
              <select value={rp} onChange={(e) => setRp(Number(e.target.value))}>
                {opts.radarr.profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {shows > 0 && opts.sonarr && (
            <label className='f'>
              Qualitätsprofil Sonarr
              <select value={sp} onChange={(e) => setSp(Number(e.target.value))}>
                {opts.sonarr.profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
      <label className='ax-radio'>
        <input type='radio' name='mon' checked={!monitored} onChange={() => setMonitored(false)} />
        <span>
          <b>Nicht überwachen (empfohlen)</b>
          <span className='small muted'> Radarr/Sonarr suchen und laden nichts nach. Der Titel bleibt, wie er ist.</span>
        </span>
      </label>
      <label className='ax-radio'>
        <input type='radio' name='mon' checked={monitored} onChange={() => setMonitored(true)} />
        <span>
          <b>Überwachen</b>
          <span className='small muted'> Sonarr überwacht die vorhandenen Folgen, Radarr kann später bessere Releases suchen.</span>
        </span>
      </label>
      <div className='small muted' style={{ marginTop: 12 }}>
        Bei Filmen prüft Managarr, ob Radarr die Datei erkennt, und macht sonst alles rückgängig. Serien mit vielen Folgen braucht Sonarr etwa eine Viertelminute, die Zahlen im Katalog ziehen danach nach.
      </div>
      {err && <div className='err' style={{ marginTop: 10 }}>{err}</div>}
    </Modal>
  );
}

// ---- Teil-Löschen: einzelne Staffeln oder Folgen ----

const STATE: Record<string, string> = { wait: 'wartet', run: 'läuft …', ok: 'gelöscht', partial: 'teilweise', error: 'Fehler', cancelled: 'abgebrochen' };

export function PartialDeleteDialog({ d, onClose, onDone }: { d: { id: number; title: string }; onClose: () => void; onDone: () => void }) {
  const [a, setA] = useState<any>(null);
  const [err, setErr] = useState('');
  const [seasons, setSeasons] = useState<Set<number>>(new Set());
  const [eps, setEps] = useState<Set<number>>(new Set());
  const [open, setOpen] = useState<Set<number>>(new Set());
  const [unmonitor, setUnmonitor] = useState(true);
  const [resetSeerr, setResetSeerr] = useState(true);
  const [word, setWord] = useState('');
  const [jobId, setJobId] = useState('');
  const [job, setJob] = useState<any>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api('/media/' + d.id + '/arr')
      .then(setA)
      .catch((e: Error) => setErr(e.message));
  }, [d.id]);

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

  const list: any[] = a?.seasons ?? [];
  let epCount = 0;
  let files = 0;
  let bytes = 0;
  for (const z of list) {
    for (const e of z.episodes) {
      if (seasons.has(z.number) || eps.has(e.id)) {
        epCount++;
        if (e.hasFile) {
          files++;
          bytes += e.size ?? 0;
        }
      }
    }
  }
  const needWord = seasons.size > 0 || eps.size >= 5;
  const ready = (seasons.size > 0 || eps.size > 0) && (!needWord || word.trim() === 'LÖSCHEN');
  const running = !!jobId && !(job && job.done);
  const toggle = (set: Set<number>, put: (s: Set<number>) => void, id: number) => {
    const n = new Set(set);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    put(n);
  };

  const start = async () => {
    setBusy(true);
    setErr('');
    try {
      const r = await api<{ jobId: string }>('/media/' + d.id + '/delete-parts', {
        method: 'POST',
        body: {
          seasons: [...seasons],
          episodeIds: [...eps].filter((id) => !list.some((z) => seasons.has(z.number) && z.episodes.some((e: any) => e.id === id))),
          unmonitor,
          resetSeerr,
          confirmWord: word.trim(),
        },
      });
      setJobId(r.jobId);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const item = job?.items?.[0];
  const finish = () => {
    if (item && item.state !== 'error') onDone();
    onClose();
  };

  if (jobId) {
    return (
      <Modal
        title={running ? 'Löschen läuft …' : item?.state === 'ok' ? 'Gelöscht' : 'Fertig, mit Hinweisen'}
        onClose={running ? () => undefined : finish}
        wide
        footer={running ? undefined : <button onClick={finish}>Fertig</button>}
      >
        {err && <div className='err'>{err}</div>}
        {item && (
          <div className={'ax-li st-' + item.state}>
            <div className='ax-lih'>
              <b>{item.title}</b>
              <span className={'ax-badge ' + item.state}>{STATE[item.state] ?? item.state}</span>
            </div>
            {item.steps.map((s: any, k: number) => (
              <div key={k} className={'ax-step ' + (s.ok ? 'ok' : 'bad')}>
                <span>{s.ok ? '✓' : '✗'}</span> <b>{s.name}</b> <span className='muted'>{s.detail}</span>
              </div>
            ))}
          </div>
        )}
        {!running && item && item.state === 'partial' && <div className='ax-warn'>Ein Rest ist übrig. Der Vorgang lässt sich wiederholen, die Schritte sind wiederholbar.</div>}
      </Modal>
    );
  }

  return (
    <Modal
      title={'Staffeln und Folgen löschen · ' + d.title}
      onClose={onClose}
      wide
      footer={
        <>
          <button className='ghost' onClick={onClose}>
            Abbrechen
          </button>
          <button className='danger solid' disabled={!ready || busy} onClick={() => void start()}>
            Endgültig löschen
          </button>
        </>
      }
    >
      {!a && !err && <div className='muted'>Lade …</div>}
      {err && <div className='err'>{err}</div>}
      {a && (
        <>
          <p className='muted' style={{ marginTop: 0 }}>
            Die Serie bleibt in Sonarr, Jellyfin und Seerr bestehen. Gelöscht werden die Dateien der gewählten Staffeln oder Folgen. Das lässt sich nicht rückgängig machen.
          </p>
          <div className='p3-scroll'>
            {list.map((z) => {
              const have = z.episodes.filter((e: any) => e.hasFile);
              const sz = have.reduce((x: number, e: any) => x + (e.size ?? 0), 0);
              const on = seasons.has(z.number);
              return (
                <div className='p3-sea' key={z.number}>
                  <div className='p3-searow'>
                    <input type='checkbox' checked={on} onChange={() => toggle(seasons, setSeasons, z.number)} aria-label={'Staffel ' + z.number + ' wählen'} />
                    <span className='nm'>{z.number === 0 ? 'Specials' : 'Staffel ' + z.number}</span>
                    <span className='grow small muted'>
                      {have.length} von {z.episodes.length} Folgen mit Datei · {fmtBytes(sz)}
                    </span>
                    <button className='xp' onClick={() => toggle(open, setOpen, z.number)}>
                      {open.has(z.number) ? 'Folgen ▴' : 'Folgen ▾'}
                    </button>
                  </div>
                  {open.has(z.number) && (
                    <div className='p3-eplist'>
                      {z.episodes.map((e: any) => (
                        <label key={e.id} className='p3-eprow'>
                          <input type='checkbox' checked={on || eps.has(e.id)} disabled={on} onChange={() => toggle(eps, setEps, e.id)} />
                          <span className='n'>{e.number}</span>
                          <span className='t' title={e.title}>
                            {e.title || 'Folge ' + e.number}
                          </span>
                          <span className={'s small ' + (e.hasFile ? '' : 'muted')}>{e.hasFile ? fmtBytes(e.size) : 'keine Datei'}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div className='p3-sum'>
            {epCount === 0 ? 'Nichts ausgewählt.' : `${epCount} Folge(n) gewählt, ${files} Datei(en), ${fmtBytes(bytes)} werden frei.`}
          </div>
          <label className='ax-chk'>
            <input type='checkbox' checked={unmonitor} onChange={(e) => setUnmonitor(e.target.checked)} />
            <span>
              Nicht mehr überwachen <span className='muted small'>(sonst sucht Sonarr die gelöschten Folgen wieder und lädt sie neu)</span>
            </span>
          </label>
          <label className='ax-chk'>
            <input type='checkbox' checked={resetSeerr} onChange={(e) => setResetSeerr(e.target.checked)} />
            <span>
              Seerr-Eintrag zurücksetzen <span className='muted small'>(Seerr zeigt sonst gelöschte Staffeln weiter als verfügbar; die Anfrage der Serie entfällt dabei, der Titel wird beim nächsten Abgleich neu angelegt)</span>
            </span>
          </label>
          {needWord && (
            <div style={{ marginTop: 14 }}>
              <div className='small muted' style={{ marginBottom: 6 }}>
                Zur Bestätigung <b>LÖSCHEN</b> eintippen:
              </div>
              <input value={word} onChange={(e) => setWord(e.target.value)} placeholder='LÖSCHEN' autoComplete='off' style={{ width: '100%' }} />
            </div>
          )}
        </>
      )}
    </Modal>
  );
}

// ---- Erweiterte Aktionsfläche im Detail eines Titels ----

export function ArrPanel3(props: { d: any; role: string; onDelete: () => void; onChanged: () => void }) {
  const { d, role, onChanged } = props;
  const managed = !!(d.systems.radarr || d.systems.sonarr);
  const [adopt, setAdopt] = useState(false);
  const [parts, setParts] = useState(false);
  const canAdopt = canWrite(role) && !managed && !!d.systems.jellyfin;
  const canParts = role === 'admin' && d.kind === 'series' && !!d.systems.sonarr;

  return (
    <>
      <ArrPanel {...props} />
      {canAdopt && (
        <div className='p3-box'>
          <h3>Übernehmen</h3>
          <div className='small muted' style={{ marginBottom: 10 }}>
            Der Titel liegt nur in Jellyfin. In {d.kind === 'movie' ? 'Radarr' : 'Sonarr'} übernommen lässt er sich suchen, überwachen und korrekt löschen. Dateien bleiben, wo sie sind.
          </div>
          <button onClick={() => setAdopt(true)}>In {d.kind === 'movie' ? 'Radarr' : 'Sonarr'} übernehmen …</button>
        </div>
      )}
      {canParts && (
        <div className='p3-box'>
          <h3>Teilweise löschen</h3>
          <div className='small muted' style={{ marginBottom: 10 }}>
            Einzelne Staffeln oder Folgen löschen. Die Serie bleibt bestehen.
          </div>
          <button className='danger' onClick={() => setParts(true)}>
            Staffeln oder Folgen wählen …
          </button>
        </div>
      )}
      {adopt && <AdoptDialog items={[{ id: d.id, title: d.title, kind: d.kind }]} onClose={() => setAdopt(false)} onDone={onChanged} />}
      {parts && <PartialDeleteDialog d={{ id: d.id, title: d.title }} onClose={() => setParts(false)} onDone={onChanged} />}
    </>
  );
}
