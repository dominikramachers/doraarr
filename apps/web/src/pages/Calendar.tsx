import { useCallback, useEffect, useState } from 'react';
import { api, type Me } from '../api';
import { Icon, PageHero } from '../ui';
import { Modal, toast } from './actions';
import { titleLink } from './shared';
import './hygiene.css';
import './phase5.css';
import { FilterSheet } from '../sheet';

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
  source: 'library' | 'seerr';
  tmdbId: number | null;
  seerrStatus: number | null;
  poster: string | null;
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

/** Kalender: Termine aus Radarr und Sonarr, auf Wunsch auch nicht überwachte Titel und kommende Titel aus Seerr (TMDB), die es bei uns noch nicht gibt. */
export default function Calendar({ me }: { me: Me }) {
  const [days, setDays] = useState(30);
  const [all, setAll] = useState(false);
  const [soon, setSoon] = useState(false);
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState('');
  const [ask, setAsk] = useState<Entry | null>(null);
  const [busy, setBusy] = useState(false);
  const admin = me.role === 'admin';

  const load = useCallback(() => {
    api<Data>('/calendar?days=' + days + (all ? '&unmonitored=1' : '') + (soon ? '&upcoming=1' : ''))
      .then((d) => {
        setData(d);
        setErr('');
      })
      .catch((e: Error) => setErr(e.message));
  }, [days, all, soon]);

  useEffect(() => {
    setData(null);
    load();
  }, [load]);

  const request = async () => {
    if (!ask || !ask.tmdbId) return;
    setBusy(true);
    try {
      await api('/calendar/request', { method: 'POST', body: { kind: ask.kind, tmdbId: ask.tmdbId } });
      toast(`„${plain(ask.title)}“ wurde angefragt`);
      setAsk(null);
      load();
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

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
        <FilterSheet count={Number(days !== 30) + Number(all) + Number(soon)}>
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
        <label className='hy-sel small muted' style={{ margin: 0 }}>
          <input type='checkbox' checked={soon} onChange={(e) => setSoon(e.target.checked)} /> kommende Titel aus Seerr (TMDB)
        </label>
        </FilterSheet>
      </div>
      {soon && <p className='muted small sg-note'>Kommende Titel stammen aus Seerr und sind noch nicht in Radarr, Sonarr oder Jellyfin. Admins können sie direkt anfragen.</p>}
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
                  {(e.mediaId || e.poster) && (
                    <img
                      loading='lazy'
                      src={e.mediaId ? '/api/v1/media/' + e.mediaId + '/image?w=80' : '/api/v1/lookup/image?u=' + encodeURIComponent(e.poster ?? '')}
                      alt=''
                      onError={(ev) => {
                        ev.currentTarget.style.visibility = 'hidden';
                      }}
                    />
                  )}
                </span>
                <div className='tx'>
                  {e.source === 'seerr' ? (
                    <b>{e.title}</b>
                  ) : (
                    <a href={titleLink(plain(e.title))}>
                      <b>{e.title}</b>
                    </a>
                  )}
                  <span className='muted small'>
                    {e.kind === 'movie' ? 'Film' : 'Serie'} · {e.label}
                    {e.time ? ' · ' + e.time + ' Uhr' : ''}
                    {e.detail && e.kind === 'series' ? ' · ' + e.detail : ''}
                  </span>
                </div>
                <span className='r'>
                  {e.source === 'seerr' ? (
                    e.seerrStatus === 2 || e.seerrStatus === 3 ? (
                      <span className='ax-badge run'>angefragt</span>
                    ) : (
                      <span style={{ display: 'inline-flex', gap: 10, alignItems: 'center' }}>
                        <span className='ax-badge r'>nicht bei uns</span>
                        {admin && (
                          <button className='ghost' onClick={() => setAsk(e)}>
                            Anfragen
                          </button>
                        )}
                      </span>
                    )
                  ) : e.hasFile ? (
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

      {ask && (
        <Modal
          title={`„${plain(ask.title)}“ anfragen`}
          onClose={() => !busy && setAsk(null)}
          footer={
            <>
              <button className='ghost' onClick={() => setAsk(null)} disabled={busy}>
                Abbrechen
              </button>
              <button onClick={() => void request()} disabled={busy}>
                {busy ? 'Läuft …' : 'Anfragen'}
              </button>
            </>
          }
        >
          <p className='muted' style={{ marginTop: 0 }}>
            Der Titel wird über Seerr angefragt. Weil du Admin bist, genehmigt Seerr die Anfrage sofort und Radarr bzw. Sonarr beginnen zu suchen, sobald der Titel erscheint.{ask.kind === 'series' ? ' Bei Serien werden alle Staffeln angefragt.' : ''} Die Anfrage erscheint im Protokoll.
          </p>
        </Modal>
      )}
    </div>
  );
}
