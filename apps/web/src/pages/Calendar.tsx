import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { Icon, PageHero } from '../ui';
import { titleLink } from './shared';
import './hygiene.css';
import './phase5.css';

interface Entry {
  date: string;
  time: string | null;
  kind: 'movie' | 'series';
  title: string;
  label: string;
  detail: string | null;
  hasFile: boolean;
  monitored: boolean;
  mediaId: number | null;
}
interface Data {
  from: string;
  to: string;
  items: Entry[];
  errors: string[];
}

const RANGES: Array<[number, string]> = [
  [14, 'nächste 2 Wochen'],
  [30, 'nächste 30 Tage'],
  [60, 'nächste 60 Tage'],
  [90, 'nächste 90 Tage'],
];

const plain = (t: string): string => t.replace(/\s\(\d{4}\)$/, '');

function dayName(d: string): string {
  return new Date(d + 'T12:00:00').toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
}

/** Kalender: Kinostart, Digital- und Disc-Termine der Filme aus Radarr, Sendetermine der Folgen aus Sonarr. */
export default function Calendar() {
  const [days, setDays] = useState(30);
  const [all, setAll] = useState(false);
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState('');

  const load = useCallback(() => {
    api<Data>('/calendar?days=' + days + (all ? '&unmonitored=1' : ''))
      .then((d) => {
        setData(d);
        setErr('');
      })
      .catch((e: Error) => setErr(e.message));
  }, [days, all]);

  useEffect(() => {
    setData(null);
    load();
  }, [load]);

  const today = new Date().toLocaleDateString('sv-SE');
  const tomorrow = new Date(Date.now() + 86_400_000).toLocaleDateString('sv-SE');
  const groups: Array<[string, Entry[]]> = [];
  for (const e of data?.items ?? []) {
    const last = groups[groups.length - 1];
    if (last && last[0] === e.date) last[1].push(e);
    else groups.push([e.date, [e]]);
  }

  return (
    <div>
      <PageHero
        eyebrow='Kalender'
        title={
          <>
            Was als <em>Nächstes</em> kommt
          </>
        }
        lead={data ? `${data.items.length} Termine bis ${new Date(data.to + 'T12:00:00').toLocaleDateString('de-DE')}.` : 'Lade …'}
        aside={
          <button className='ghost' onClick={load}>
            <Icon name='refresh' size={16} /> Neu laden
          </button>
        }
      />
      <div className='sg-tools'>
        <select value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label='Zeitraum'>
          {RANGES.map(([d, l]) => (
            <option key={d} value={d}>
              {l}
            </option>
          ))}
        </select>
        <label className='hy-sel small muted' style={{ margin: 0 }}>
          <input type='checkbox' checked={all} onChange={(e) => setAll(e.target.checked)} /> auch nicht überwachte Titel
        </label>
      </div>
      {err && <div className='err'>{err}</div>}
      {data?.errors.map((e) => (
        <div key={e} className='err small'>
          {e}
        </div>
      ))}
      {!data && !err && <div className='muted'>Lade …</div>}
      {data && data.items.length === 0 && <div className='card'>In diesem Zeitraum steht nichts an.</div>}
      {groups.map(([date, list]) => (
        <section key={date} className='cal-day'>
          <h3>
            {dayName(date)}
            {date === today && <span className='chip on'>heute</span>}
            {date === tomorrow && <span className='chip'>morgen</span>}
          </h3>
          <div className='sg-list'>
            {list.map((e, i) => (
              <div key={date + i} className='sg-row'>
                <span className='ph'>
                  {e.mediaId && (
                    <img
                      loading='lazy'
                      src={'/api/v1/media/' + e.mediaId + '/image?w=80'}
                      alt=''
                      onError={(ev) => {
                        ev.currentTarget.style.visibility = 'hidden';
                      }}
                    />
                  )}
                </span>
                <div className='tx'>
                  <a href={titleLink(plain(e.title))}>
                    <b>{e.title}</b>
                  </a>
                  <span className='muted small'>
                    {e.kind === 'movie' ? 'Film' : 'Serie'} · {e.label}
                    {e.time ? ' · ' + e.time + ' Uhr' : ''}
                    {e.detail && e.kind === 'series' ? ' · ' + e.detail : ''}
                  </span>
                </div>
                <span className='r'>
                  {e.hasFile ? (
                    <span className='ax-badge ok'>vorhanden</span>
                  ) : e.monitored ? (
                    <span className='ax-badge run'>überwacht</span>
                  ) : (
                    <span className='ax-badge r'>nicht überwacht</span>
                  )}
                </span>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
