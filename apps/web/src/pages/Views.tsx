import { PageHero } from '../ui';
import { fmtBytes, fmtDate } from '../util';
import { Kpi, MediaList, catalog, pct1, usePoll } from './shared';

/** Nutzung: Was wird gesehen, von wem, und was liegt ungesehen herum. */
export default function Views() {
  const dash = usePoll<any>('/dashboard', 60000);
  const d = dash.data;
  if (dash.err && !d) return <div className='err'>{dash.err}</div>;
  if (!d) return <div className='muted'>Lade …</div>;

  const users: any[] = d.users ?? [];
  const plays = users.reduce((a, u) => a + Number(u.plays ?? 0), 0);
  const unplayed = d.totals.movies.unplayed + d.totals.series.unplayed;
  const unplayedBytes = d.totals.movies.unplayedBytes + d.totals.series.unplayedBytes;
  const libCount = d.totals.movies.count + d.totals.series.count;
  const latest = users.filter((u) => u.lastPlayed).sort((a, b) => String(b.lastPlayed).localeCompare(String(a.lastPlayed)))[0];

  return (
    <div>
      <PageHero
        eyebrow='Nutzung'
        title={
          <>
            Was wird <em>gesehen</em>?
          </>
        }
        lead={`${plays.toLocaleString('de-DE')} Abrufe von ${users.length} Nutzer${users.length === 1 ? '' : 'n'}. Grundlage sind die Jellyfin-Nutzerdaten (Folgen zählen zur Serie).`}
        aside={
          <div className='chips'>
            <a className='chip' href={catalog('played=played&sort=plays&dir=desc')}>
              Alle nach Abrufen
            </a>
            <a className='chip' href={catalog('played=played&sort=last&dir=desc')}>
              Alle nach zuletzt gesehen
            </a>
            <a className='chip' href={catalog('played=never&sort=size&dir=desc')}>
              Nie gesehen nach Größe
            </a>
            <a className='chip' href='#/hygiene?tab=aufraeumen&t=never'>
              Als Aufräum-Regel
            </a>
          </div>
        }
      />

      <div className='stack'>
        <div className='kpis'>
          <Kpi icon='eye' label='Abrufe gesamt' value={plays.toLocaleString('de-DE')} sub='über alle Nutzer' href={catalog('played=played&sort=plays&dir=desc')} />
          <Kpi
            icon='eyeoff'
            label='Nie gesehen'
            value={unplayed.toLocaleString('de-DE')}
            sub={`${pct1(unplayed, libCount)} % der Titel · ${fmtBytes(unplayedBytes)}`}
            href={catalog('played=never&sort=size&dir=desc')}
          />
          <Kpi icon='user' label='Aktive Nutzer' value={users.length} sub={latest ? `zuletzt ${latest.user}, ${fmtDate(latest.lastPlayed)}` : 'noch keine Abrufe'} />
        </div>

        <div className='split'>
          <MediaList
            title='Meist gesehen'
            items={d.mostWatched}
            meta={(it) => it.playCount + '× · ' + it.viewers + ' Zuschauer'}
            more={{ href: catalog('played=played&sort=plays&dir=desc'), label: 'Alle nach Abrufen sortiert' }}
          />
          <div className='card'>
            <h3>Nutzer</h3>
            <div className='muted small' style={{ marginBottom: 6 }}>
              Gesehene Titel und Abrufe je Nutzer
            </div>
            {users.length === 0 ? (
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
                  {users.map((u) => (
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
            title='Zuletzt gesehen'
            items={d.recentlyPlayed}
            meta={(it) => fmtDate(it.lastPlayed)}
            more={{ href: catalog('played=played&sort=last&dir=desc'), label: 'Alle nach zuletzt gesehen' }}
          />
          <MediaList
            title='Größte nie gesehene Titel'
            hint='Jellyfin-Titel ohne Abruf, älter als 30 Tage: die besten Kandidaten zum Aufräumen'
            items={d.biggestUnplayed}
            meta={(it) => fmtBytes(it.sizeBytes)}
            more={{ href: catalog('played=never&sort=size&dir=desc'), label: 'Alle nie gesehenen' }}
          />
        </div>
      </div>
    </div>
  );
}
