import { useEffect, useState, type ReactNode } from 'react';
import { api, type Me } from '../api';
import { fmtBytes, fmtDate, fmtDateTime } from '../util';
import { Icon, PageHero, SERVICES, ServiceIcon, brandStyle, isService, type IconName } from '../ui';
import './dashboard.css';

const catalog = (query: string) => '#/katalog?' + query;
const titleLink = (title: string) => catalog('q=' + encodeURIComponent(title));
const pctOf = (size: number, left: number) => (size > 0 ? Math.round(((size - left) / size) * 100) : 0);
const pct1 = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);

function usePoll<T = any>(path: string, ms: number): { data: T | null; err: string } {
  const [data, setData] = useState<T | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let alive = true;
    let first = true;
    const load = () => {
      if (!first && document.hidden) return;
      first = false;
      api<T>(path)
        .then((r) => {
          if (alive) {
            setData(r);
            setErr('');
          }
        })
        .catch((e) => {
          if (alive) setErr(e.message);
        });
    };
    load();
    const t = setInterval(load, ms);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [path, ms]);
  return { data, err };
}

function Bar({ pct }: { pct: number }) {
  return (
    <div className='bar'>
      <div style={{ width: Math.min(100, Math.max(0, pct)) + '%' }} />
    </div>
  );
}

interface Todo {
  level: 'err' | 'warn' | 'info';
  text: ReactNode;
}

function buildTodos(s: any, d: any, l: any, upd: any, admin: boolean): Todo[] {
  const t: Todo[] = [];
  for (const c of s.components) {
    if (c.state === 'error') t.push({ level: 'err', text: `${c.label}: ${c.error ?? c.errors + ' Fehler'}` });
    else if (c.state === 'warning') t.push({ level: 'warn', text: `${c.label}: ${c.messages[0] ?? c.warnings + ' Warnung(en)'}` });
  }
  for (const i of l?.indexersBlocked ?? []) t.push({ level: 'warn', text: `Indexer „${i.name}“ ist gesperrt bis ${fmtDateTime(i.until)}` });
  const qErr = (l?.radarr?.errors ?? 0) + (l?.sonarr?.errors ?? 0);
  if (qErr > 0) t.push({ level: 'err', text: `${qErr} Download(s) mit Problem in der Warteschlange` });
  if (l?.sabnzbd?.paused) t.push({ level: 'warn', text: 'SABnzbd ist pausiert' });
  const failed = (l?.sabnzbd?.history ?? []).filter((h: any) => h.status === 'Failed').length;
  if (failed > 0) t.push({ level: 'warn', text: `${failed} fehlgeschlagene(r) Download(s) in den letzten SABnzbd-Einträgen` });
  if (s.storage) {
    if (s.storage.freePercent < 5) t.push({ level: 'err', text: `Speicher fast voll: nur noch ${fmtBytes(s.storage.freeBytes)} frei (${s.storage.freePercent} %)` });
    else if (s.storage.freePercent < 10) t.push({ level: 'warn', text: `Speicher wird knapp: ${fmtBytes(s.storage.freeBytes)} frei (${s.storage.freePercent} %)` });
  }
  if (s.hub.sync.ok === false) t.push({ level: 'err', text: `Katalogabgleich fehlgeschlagen: ${s.hub.sync.error ?? ''}` });
  else if (s.hub.sync.ageSec !== null && s.hub.sync.ageSec > 7200) t.push({ level: 'warn', text: 'Der letzte Katalogabgleich ist über 2 Stunden her' });
  const pending = l?.requests?.total ?? s.requests?.pending ?? 0;
  if (pending > 0) t.push({ level: 'info', text: `${pending} offene Anfrage(n) warten auf Genehmigung (siehe unten)` });
  if (d && d.waitingCount > 0) t.push({ level: 'info', text: `${d.waitingCount} überwachte Titel haben noch keine Datei` });
  if (s.issues?.unmanaged > 0)
    t.push({
      level: 'info',
      text: (
        <>
          {s.issues.unmanaged} Titel in Jellyfin sind nicht in Radarr/Sonarr (Altbestand): <a href={catalog('managed=0')}>anzeigen</a>
        </>
      ),
    });
  if (s.issues?.seerrStale > 0) t.push({ level: 'warn', text: `${s.issues.seerrStale} Seerr-Einträge stehen auf „verfügbar“, obwohl keine Datei existiert` });
  if (upd?.available)
    t.push({
      level: 'info',
      text: (
        <>
          Update verfügbar: Version {upd.latest?.version} (installiert {upd.current}) {admin && <a href='#/einstellungen'>Zu den Einstellungen</a>}
        </>
      ),
    });
  const rank = { err: 0, warn: 1, info: 2 } as const;
  return t.sort((a, b) => rank[a.level] - rank[b.level]);
}

const TAG: Record<Todo['level'], string> = { err: 'Fehler', warn: 'Warnung', info: 'Hinweis' };

function Kpi({ label, value, sub, href, icon }: { label: string; value: ReactNode; sub?: ReactNode; href?: string; icon: IconName }) {
  const body = (
    <>
      <div className='k-top'>
        <span className='l'>{label}</span>
        <Icon name={icon} size={18} />
      </div>
      <div className='k-body'>
        <div className='v'>{value}</div>
        <div className='sub'>{sub}</div>
      </div>
    </>
  );
  return <div className='card kpi'>{href ? <a href={href}>{body}</a> : body}</div>;
}

function MediaList({ title, hint, items, meta }: { title: string; hint?: string; items: any[] | undefined; meta: (it: any) => string }) {
  return (
    <div className='card'>
      <h3>{title}</h3>
      {hint && (
        <div className='muted small' style={{ marginBottom: 6 }}>
          {hint}
        </div>
      )}
      {!items ? (
        <div className='muted small'>Lade …</div>
      ) : items.length === 0 ? (
        <div className='muted small'>Keine Einträge</div>
      ) : (
        <div className='mlist'>
          {items.map((it) => (
            <a key={it.id} href={titleLink(it.title)}>
              <span className='ph'>{it.poster && <img loading='lazy' src={'/api/v1/media/' + it.id + '/image?w=80'} alt='' />}</span>
              <span className='tt'>
                <b>{it.title}</b>
                <span className='muted small'>
                  {it.kind === 'movie' ? 'Film' : 'Serie'}
                  {it.year ? ' · ' + it.year : ''}
                </span>
              </span>
              <span className='small muted r'>{meta(it)}</span>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

function Downloads({ l }: { l: any }) {
  if (!l)
    return (
      <div className='card'>
        <h3>Downloads</h3>
        <div className='muted small'>Lade …</div>
      </div>
    );
  const sab = l.sabnzbd;
  const rad = l.radarr;
  const son = l.sonarr;
  // Downloads, die Radarr/Sonarr kennen, stehen schon dort; hier bleiben nur die, die nur SABnzbd hat
  const known = new Set<string>();
  for (const it of rad?.items ?? []) known.add(String(it.release).toLowerCase());
  for (const g of son?.series ?? []) for (const e of g.episodes) known.add(String(e.release).toLowerCase());
  const only = (sab?.slots ?? []).filter((x: any) => !known.has(String(x.name).toLowerCase()));
  const nothing = !rad?.items.length && !son?.series.length && !only.length;

  return (
    <div className='card'>
      <div className='row'>
        <h3 style={{ margin: 0 }}>Downloads</h3>
        <span className='spacer' />
        <span className='small muted mono'>
          {sab ? (sab.paused ? 'pausiert' : Math.round(sab.speedKBs) + ' KB/s') + ' · ' + fmtBytes(sab.mbLeft * 1048576) + ' offen' : 'SABnzbd nicht erreichbar'}
        </span>
      </div>
      {nothing && (
        <div className='muted small' style={{ marginTop: 8 }}>
          Aktuell läuft kein Download.
        </div>
      )}

      {(rad?.items ?? []).map((it: any) => (
        <div className='dl' key={'r' + it.id}>
          <div className='t'>
            <b>{it.title}</b> <span className='muted small'>Film</span>
          </div>
          <Bar pct={pctOf(it.size, it.sizeLeft)} />
          <div className='small muted'>
            {pctOf(it.size, it.sizeLeft)} % von {fmtBytes(it.size)}
            {it.timeLeft ? ' · noch ' + it.timeLeft : ''}
            {it.state ? ' · ' + it.state : ''}
            {it.problem && <span className='err'> · {it.message ?? 'Problem'}</span>}
          </div>
        </div>
      ))}

      {(son?.series ?? []).map((g: any) => (
        <details className='grp' key={'s' + (g.seriesId ?? g.title)}>
          <summary>
            <span style={{ flex: 1, minWidth: 0 }}>
              <b>{g.title}</b>{' '}
              <span className='muted small'>
                Serie · {g.episodes.length} Folge(n)
              </span>
              {g.problems > 0 && <span className='err small'> · {g.problems} Problem(e)</span>}
              <Bar pct={pctOf(g.size, g.sizeLeft)} />
            </span>
            <span className='small muted'>{pctOf(g.size, g.sizeLeft)} %</span>
          </summary>
          <div className='sub'>
            {g.episodes.map((e: any) => (
              <div key={e.id}>
                <b>{e.label}</b> {e.title}
                <span className='muted'>
                  {' '}
                  · {pctOf(e.size, e.sizeLeft)} %{e.timeLeft ? ' · noch ' + e.timeLeft : ''}
                  {e.state ? ' · ' + e.state : ''}
                </span>
                {e.problem && <span className='err'> · {e.message ?? 'Problem'}</span>}
              </div>
            ))}
          </div>
        </details>
      ))}

      {only.length > 0 && (
        <>
          <div className='muted small' style={{ margin: '10px 0 2px' }}>
            Nur in SABnzbd
          </div>
          {only.map((x: any, i: number) => (
            <div className='dl' key={'o' + i}>
              <div className='t'>{x.name}</div>
              <Bar pct={x.percent} />
              <div className='small muted'>
                {Math.round(x.percent)} % · {x.status}
                {x.timeLeft ? ' · noch ' + x.timeLeft : ''}
              </div>
            </div>
          ))}
        </>
      )}

      {(sab?.history ?? []).length > 0 && (
        <>
          <div className='muted small' style={{ margin: '12px 0 2px' }}>
            Zuletzt abgeschlossen
          </div>
          {sab.history.map((h: any, i: number) => (
            <div className='dl small' key={'h' + i}>
              <div className='t'>
                <span className={h.status === 'Failed' ? 'err' : 'ok'}>{h.status === 'Failed' ? '✗' : '✓'}</span> {h.name}
              </div>
              <div className='muted'>
                {fmtBytes(h.bytes)} · {fmtDateTime(h.completedAt)}
                {h.failMessage && <span className='err'> · {h.failMessage}</span>}
              </div>
            </div>
          ))}
        </>
      )}
    </div>
  );
}

function Requests({ l }: { l: any }) {
  const r = l?.requests;
  return (
    <div className='card'>
      <div className='row'>
        <h3 style={{ margin: 0 }}>Offene Anfragen</h3>
        <span className='spacer' />
        {r && <span className='small muted mono'>{r.total} insgesamt</span>}
      </div>
      {!l ? (
        <div className='muted small'>Lade …</div>
      ) : !r ? (
        <div className='muted small'>Seerr nicht erreichbar</div>
      ) : r.items.length === 0 ? (
        <div className='muted small' style={{ marginTop: 8 }}>
          Keine offenen Anfragen.
        </div>
      ) : (
        <div style={{ marginTop: 8 }}>
          {r.items.map((x: any) => (
            <div className='dl' key={x.id}>
              <div className='t'>
                <b>{x.title}</b> <span className='muted small'>{x.type === 'movie' ? 'Film' : 'Serie'}</span>
              </div>
              <div className='small muted'>
                von {x.requestedBy} · {fmtDate(x.createdAt)}
              </div>
            </div>
          ))}
          <div className='muted small' style={{ marginTop: 8 }}>
            Genehmigen und Ablehnen kommt in Phase 3; bis dahin in Seerr.
          </div>
        </div>
      )}
    </div>
  );
}

export default function Dashboard({ me }: { me: Me }) {
  const sum = usePoll<any>('/monitor/summary', 15000);
  const dash = usePoll<any>('/dashboard', 60000);
  const live = usePoll<any>('/dashboard/live', 10000);
  const upd = usePoll<any>('/system/update', 600000);

  const s = sum.data;
  const d = dash.data;
  const l = live.data;

  if (sum.err && !s) return <div className='err'>{sum.err}</div>;
  if (!s) return <div className='muted'>Lade …</div>;

  const st = s.storage;
  const used = st ? 100 - st.freePercent : 0;
  const todos = buildTodos(s, d, l, upd.data, me.role === 'admin');
  const mv = d?.totals.movies;
  const se = d?.totals.series;
  const unplayed = d ? d.totals.movies.unplayed + d.totals.series.unplayed : 0;
  const unplayedBytes = d ? d.totals.movies.unplayedBytes + d.totals.series.unplayedBytes : 0;
  const libCount = d ? d.totals.movies.count + d.totals.series.count : 0;
  const maxGrowth = d ? Math.max(1, ...d.growth.map((g: any) => g.bytes)) : 1;
  const maxGenre = d ? Math.max(1, ...d.genres.map((g: any) => g.count)) : 1;
  const dlCount = (l?.radarr?.total ?? 0) + (l?.sonarr?.series.length ?? 0);

  const hour = new Date().getHours();
  const greeting = hour < 5 ? 'Gute Nacht' : hour < 11 ? 'Guten Morgen' : hour < 18 ? 'Guten Tag' : 'Guten Abend';
  const name = me.displayName || me.username;
  const today = new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
  const problems = todos.filter((t) => t.level !== 'info').length;
  const lead =
    problems > 0
      ? `${problems} ${problems === 1 ? 'Punkt braucht' : 'Punkte brauchen'} Aufmerksamkeit.`
      : dlCount > 0
        ? `Alles läuft, ${dlCount} Download${dlCount === 1 ? '' : 's'} aktiv.`
        : 'Alles läuft. Gerade ist nichts zu tun.';

  return (
    <div>
      <PageHero
        eyebrow={today}
        title={
          <>
            {greeting}, <em>{name}</em>
          </>
        }
        lead={lead}
        aside={
          <div className='sysrow'>
            {s.components.map((c: any) => (
              <span className='sys' key={c.id} title={`${c.label}: ${c.state === 'ok' ? 'in Ordnung' : c.state === 'unconfigured' ? 'nicht eingerichtet' : c.state}`}>
                <ServiceIcon id={c.id} size={26} />
                <i className={'led ' + c.state} />
              </span>
            ))}
          </div>
        }
      />

      <div className='stack'>
        <div className='kpis'>
          <Kpi icon='film' label='Filme' value={mv ? mv.count.toLocaleString('de-DE') : '–'} sub={mv ? fmtBytes(mv.bytes) : ''} href={catalog('kind=movie&sort=size&dir=desc')} />
          <Kpi
            icon='tv'
            label='Serien'
            value={se ? se.count.toLocaleString('de-DE') : '–'}
            sub={se ? fmtBytes(se.bytes) + (se.withoutSize > 0 ? ` (${se.withoutSize} ohne Größe)` : '') : ''}
            href={catalog('kind=series&sort=size&dir=desc')}
          />
          <Kpi
            icon='eyeoff'
            label='Nie gesehen'
            value={d ? unplayed.toLocaleString('de-DE') : '–'}
            sub={d ? `${pct1(unplayed, libCount)} % der Titel · ${fmtBytes(unplayedBytes)}` : ''}
            href={catalog('played=never&sort=size&dir=desc')}
          />
          <Kpi
            icon='drive'
            label='Speicher frei'
            value={st ? fmtBytes(st.freeBytes) : '–'}
            sub={
              st ? (
                <>
                  <Bar pct={used} />
                  {st.freePercent} % von {fmtBytes(st.totalBytes)}
                </>
              ) : (
                'nicht lesbar'
              )
            }
          />
          <Kpi icon='download' label='Downloads' value={l ? dlCount : '–'} sub={l?.sabnzbd ? (l.sabnzbd.paused ? 'pausiert' : Math.round(l.sabnzbd.speedKBs) + ' KB/s') : ''} />
          <Kpi icon='inbox' label='Offene Anfragen' value={l?.requests ? l.requests.total : (s.requests?.pending ?? '–')} sub='warten auf Genehmigung' />
        </div>

        <div className='card'>
          <h3>Handlungsbedarf</h3>
          {todos.length === 0 ? (
            <div className='allgood'>
              <Icon name='check' size={26} />
              <div>
                <b>Alles in Ordnung.</b>
                <span>Es gibt nichts zu tun.</span>
              </div>
            </div>
          ) : (
            todos.map((t, i) => (
              <div className={'todo ' + t.level} key={i}>
                <span className='tag'>{TAG[t.level]}</span>
                <span>{t.text}</span>
              </div>
            ))
          )}
        </div>

        <div className='cols'>
          <Downloads l={l} />
          <Requests l={l} />
        </div>
      </div>

      <h2 className='sec'>Bibliothek</h2>
      <div className='stack'>
        <div className='cols'>
          <div className='card'>
            <h3>Zuwachs je Monat</h3>
            <div className='muted small' style={{ marginBottom: 8 }}>
              Größe der hinzugefügten Titel, letzte 12 Monate
            </div>
            {!d ? (
              <div className='muted small'>Lade …</div>
            ) : (
              <div className='chart'>
                {d.growth.map((g: any) => (
                  <div className='col' key={g.month} title={`${g.month}: ${g.count} Titel, ${fmtBytes(g.bytes)}`}>
                    <div style={{ height: Math.max(2, (g.bytes / maxGrowth) * 100) + '%' }} />
                    <span>{g.month.slice(5)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className='card'>
            <h3>Genres</h3>
            {!d ? (
              <div className='muted small'>Lade …</div>
            ) : (
              d.genres.map((g: any) => (
                <div className='hbar' key={g.genre}>
                  <a href={catalog('genre=' + encodeURIComponent(g.genre))} style={{ color: 'inherit', textDecoration: 'none' }}>
                    {g.genre}
                  </a>
                  <Bar pct={(g.count / maxGenre) * 100} />
                  <span className='n'>
                    {g.count} · {fmtBytes(g.bytes)}
                  </span>
                </div>
              ))
            )}
          </div>
          <div className='card'>
            <h3>Nutzer</h3>
            <div className='muted small' style={{ marginBottom: 6 }}>
              Gesehene Titel und Abrufe (Folgen zählen zur Serie)
            </div>
            {!d ? (
              <div className='muted small'>Lade …</div>
            ) : d.users.length === 0 ? (
              <div className='muted small'>Noch keine Abrufe erfasst</div>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Nutzer</th>
                    <th>Titel</th>
                    <th>Abrufe</th>
                    <th>Zuletzt</th>
                  </tr>
                </thead>
                <tbody>
                  {d.users.map((u: any) => (
                    <tr key={u.user}>
                      <td>{u.user}</td>
                      <td>{u.titles}</td>
                      <td>{u.plays}</td>
                      <td>{fmtDate(u.lastPlayed)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        <div className='cols'>
          <MediaList
            title='Größte nie gesehene Titel'
            hint='Jellyfin-Titel ohne Abruf, älter als 30 Tage: die besten Kandidaten zum Aufräumen'
            items={d?.biggestUnplayed}
            meta={(it) => fmtBytes(it.sizeBytes)}
          />
          <MediaList title='Meist gesehen' items={d?.mostWatched} meta={(it) => it.playCount + '× · ' + it.viewers + ' Zuschauer'} />
          <MediaList title='Zuletzt gesehen' items={d?.recentlyPlayed} meta={(it) => fmtDate(it.lastPlayed)} />
          <MediaList title='Zuletzt hinzugefügt' items={d?.recentlyAdded} meta={(it) => fmtDate(it.addedAt)} />
          {d && d.waiting.length > 0 && (
            <MediaList title='Überwacht, aber noch ohne Datei' hint='In Radarr/Sonarr überwacht, aber nicht in Jellyfin' items={d.waiting} meta={(it) => fmtDate(it.addedAt)} />
          )}
        </div>
      </div>

      <h2 className='sec'>Komponenten</h2>
      <div className='comps'>
        {s.components.map((c: any) => (
          <div className={'card comp ' + c.state} key={c.id} style={brandStyle(c.id)}>
            <div className='glow' />
            <div className='comp-head'>
              <span className='tile sm'>
                <ServiceIcon id={c.id} size={26} />
              </span>
              <div className='comp-name'>
                <b>{c.label}</b>
                <span>{isService(c.id) ? SERVICES[c.id].role : ''}</span>
              </div>
              <span className='muted small mono'>{c.version ?? ''}</span>
              <span className={'dot ' + (c.state === 'unconfigured' ? '' : c.state)} style={{ marginRight: 0 }} />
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
        <div className='card'>
          <h3>Unstimmigkeiten</h3>
          {s.issues ? (
            <>
              <div className='small'>
                Nicht in Radarr/Sonarr: <a href={catalog('managed=0')}>{s.issues.unmanaged}</a>
              </div>
              <div className='small'>Fehlt in Jellyfin: {s.issues.missingInJellyfin}</div>
              <div className='small'>
                Nur in Seerr: <a href={catalog('scope=orphans')}>{s.issues.seerrOnly}</a>
              </div>
              <div className='small'>Seerr „verügbar“ ohne Datei: {s.issues.seerrStale}</div>
            </>
          ) : (
            <div className='muted small'>Noch kein Katalogabgleich</div>
          )}
          {d?.lastSync && (
            <div className='muted small' style={{ marginTop: 8 }}>
              Katalog zuletzt abgeglichen: {fmtDateTime(d.lastSync)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
