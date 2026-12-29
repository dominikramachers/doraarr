import type { ReactNode } from 'react';
import type { Me } from '../api';
import { fmtBytes, fmtDate, fmtDateTime } from '../util';
import { Icon, PageHero, SERVICES, ServiceIcon, brandStyle, isService } from '../ui';
import { Bar, Kpi, MediaList, catalog, pct1, usePoll } from './shared';
import { INSTALLABLE, UpdateButton } from './ServiceUpdate';
import { canWrite } from './actions';

interface Todo {
  level: 'err' | 'warn' | 'info';
  text: ReactNode;
}

function buildTodos(s: any, d: any, l: any, upd: any, admin: boolean, write: boolean): Todo[] {
  const t: Todo[] = [];
  const toDownloads = <a href='#/downloads'>Zu den Downloads</a>;
  for (const c of s.components) {
    if (c.state === 'error') t.push({ level: 'err', text: `${c.label}: ${c.error ?? c.errors + ' Fehler'}` });
    else if (c.state === 'warning') t.push({ level: 'warn', text: `${c.label}: ${c.messages[0] ?? c.warnings + ' Warnung(en)'}` });
  }
  for (const i of l?.indexersBlocked ?? []) t.push({ level: 'warn', text: `Indexer „${i.name}“ ist gesperrt bis ${fmtDateTime(i.until)}` });
  // Wartende Importe stehen in einer eigenen Zeile und zählen nicht noch einmal als Problem
  const waiting = l?.imports?.downloads ?? 0;
  if (waiting > 0)
    t.push({
      level: 'warn',
      text: (
        <>
          {waiting === 1 ? '1 Download wartet' : `${waiting} Downloads warten`} auf manuellen Import. {write ? <a href='#/downloads?import'>Jetzt importieren</a> : toDownloads}
        </>
      ),
    });
  const qErr = Math.max(0, (l?.radarr?.errors ?? 0) + (l?.sonarr?.errors ?? 0) - (l?.imports?.records ?? 0));
  if (qErr > 0) t.push({ level: 'err', text: <>{qErr} Download(s) mit Problem in der Warteschlange. {toDownloads}</> });
  if (l?.sabnzbd?.paused) t.push({ level: 'warn', text: <>SABnzbd ist pausiert. {toDownloads}</> });
  const failed = (l?.sabnzbd?.history ?? []).filter((h: any) => h.status === 'Failed').length;
  if (failed > 0) t.push({ level: 'warn', text: <>{failed} fehlgeschlagene(r) Download(s) in den letzten SABnzbd-Einträgen. {toDownloads}</> });
  if (s.storage) {
    if (s.storage.freePercent < 5) t.push({ level: 'err', text: `Speicher fast voll: nur noch ${fmtBytes(s.storage.freeBytes)} frei (${s.storage.freePercent} %)` });
    else if (s.storage.freePercent < 10) t.push({ level: 'warn', text: `Speicher wird knapp: ${fmtBytes(s.storage.freeBytes)} frei (${s.storage.freePercent} %)` });
  }
  if (s.hub.sync.ok === false) t.push({ level: 'err', text: `Katalogabgleich fehlgeschlagen: ${s.hub.sync.error ?? ''}` });
  else if (s.hub.sync.ageSec !== null && s.hub.sync.ageSec > 7200) t.push({ level: 'warn', text: 'Der letzte Katalogabgleich ist über 2 Stunden her' });
  const pending = l?.requests?.total ?? s.requests?.pending ?? 0;
  if (pending > 0) t.push({ level: 'info', text: `${pending === 1 ? '1 offene Anfrage wartet' : `${pending} offene Anfragen warten`} auf Genehmigung (siehe Anfragen)` });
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
  if (s.issues?.seerrStale > 0)
    t.push({
      level: 'warn',
      text: (
        <>
          {s.issues.seerrStale === 1 ? 'Ein Seerr-Eintrag steht' : `${s.issues.seerrStale} Seerr-Einträge stehen`} auf „verfügbar“, obwohl keine Datei existiert:{' '}
          <a href={catalog('scope=stale')}>anzeigen</a>
        </>
      ),
    });
  for (const c of s.components) {
    if (!c.update?.available) continue;
    t.push({
      level: 'info',
      text: (
        <>
          {c.label}: Version {c.update.latest} verfügbar {admin && INSTALLABLE.includes(c.id) && <UpdateButton id={c.id} label={c.label} version={c.update.latest} />}
        </>
      ),
    });
  }
  const stopped = s.alerts?.stopped?.length ?? 0;
  if (stopped > 0) t.push({ level: 'warn', text: <>{stopped} Download(s) nach zu vielen Fehlversuchen aufgegeben. {toDownloads}</> });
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
            <a href='#/anfragen'>Zu den Anfragen</a>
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

  const todos = buildTodos(s, d, l, upd.data, me.role === 'admin', canWrite(me.role));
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
        title={<em>{greeting}</em>}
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
            href='#/views'
          />
          <Kpi
            icon='download'
            label='Downloads'
            value={l ? dlCount : '–'}
            sub={l?.sabnzbd ? (l.sabnzbd.paused ? 'pausiert' : Math.round(l.sabnzbd.speedKBs) + ' KB/s') : ''}
            href='#/downloads'
          />
          <Kpi icon='inbox' label='Offene Anfragen' value={l?.requests ? l.requests.total : (s.requests?.pending ?? '–')} sub='warten auf Genehmigung' />
        </div>

        <div className='split'>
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
        </div>

        <div className='cols'>
          <MediaList title='Zuletzt hinzugefügt' items={d?.recentlyAdded} meta={(it) => fmtDate(it.addedAt)} />
          {d && d.waiting.length > 0 && (
            <MediaList
              title='Überwacht, aber noch ohne Datei'
              hint={
                d.waitingCount > d.waiting.length
                  ? `In Radarr/Sonarr überwacht, aber nicht in Jellyfin (${d.waitingCount} insgesamt, hier die neuesten ${d.waiting.length})`
                  : 'In Radarr/Sonarr überwacht, aber nicht in Jellyfin'
              }
              items={d.waiting}
              meta={(it) => fmtDate(it.addedAt)}
            />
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
            {c.update?.available && (
              <div className='small' style={{ marginTop: 6 }}>
                Neue Version {c.update.latest}{' '}
                {me.role === 'admin' && INSTALLABLE.includes(c.id) ? (
                  <UpdateButton id={c.id} label={c.label} version={c.update.latest} />
                ) : (
                  <span className='muted'>(Update von Hand auf dem Server)</span>
                )}
              </div>
            )}
            {c.messages.filter((m: string) => !(c.update?.available && /update.*available/i.test(m))).map((m: string, i: number) => (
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
              <div className='small'>
                Seerr „verfügbar“ ohne Datei: <a href={catalog('scope=stale')}>{s.issues.seerrStale}</a>
              </div>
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
