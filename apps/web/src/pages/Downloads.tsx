import { useEffect, useState } from 'react';
import { api, type Me } from '../api';
import { PageHero, ServiceIcon } from '../ui';
import { fmtBytes, fmtDateTime } from '../util';
import { Kpi, usePoll } from './shared';
import { QueueRemoveDialog, canWrite, toast } from './actions';
import QueuePanel, { type QueueTarget } from './QueuePanel';
import DlHistory from './DlHistory';
import ImportDialog, { type ImportTarget } from './ImportDialog';
import Missing from './Missing';
import Blocklist from './Blocklist';
import './library.css';

const fmtSpeed = (kb: number) => (kb >= 1024 ? (kb / 1024).toFixed(1).replace('.', ',') + ' MB/s' : Math.round(kb) + ' KB/s');
const SPEEDS = [0, 2, 5, 10, 20, 40];
const TABS = [['', 'Warteschlange'], ['fehlend', 'Fehlend'], ['sperrliste', 'Sperrliste']] as const;
const tabOf = () => new URLSearchParams(location.hash.split('?')[1] ?? '').get('tab') ?? '';

export default function Downloads({ me }: { me: Me }) {
  const live = usePoll<any>('/dashboard/live', 5000);
  const queue = usePoll<any>('/queue', 5000);
  const ctl = usePoll<any>('/downloads/controls', 5000);
  const tries = usePoll<any>('/downloads/attempts', 30000);
  const [tab, setTab] = useState(tabOf);
  useEffect(() => {
    const on = () => setTab(tabOf());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const [rm, setRm] = useState<QueueTarget | null>(null);
  // #/downloads?import öffnet das Popup direkt (Link unter „Handlungsbedarf“)
  const [imp, setImp] = useState<ImportTarget | 'all' | null>(() => (location.hash.includes('?import') && canWrite(me.role) ? 'all' : null));
  const closeImport = () => {
    setImp(null);
    if (location.hash.includes('?import')) location.replace('#/downloads');
  };
  const l = live.data;
  if (live.err && !l) return <div className='err'>{live.err}</div>;
  if (!l) return <div className='muted'>Lade …</div>;

  const write = canWrite(me.role);
  const sab = l.sabnzbd;
  const rad = l.radarr;
  const son = l.sonarr;
  const c = ctl.data;
  const active = (rad?.total ?? 0) + (son?.series.length ?? 0);
  const problems = (rad?.errors ?? 0) + (son?.errors ?? 0);
  const blocked: any[] = l.indexersBlocked ?? [];

  const lead = !sab
    ? 'SABnzbd ist nicht erreichbar.'
    : sab.paused
      ? 'SABnzbd ist pausiert.'
      : active > 0
        ? `${active} Download${active === 1 ? '' : 's'} in der Warteschlange, ${fmtSpeed(sab.speedKBs)}.`
        : 'Gerade läuft nichts.';

  const led = (present: unknown) => 'led' + (present ? ' ok' : '');

  const control = async (body: unknown, done: string) => {
    try {
      await api('/downloads/controls', { method: 'POST', body });
      toast(done);
    } catch (e) {
      toast((e as Error).message, true);
    }
  };

  return (
    <div>
      <PageHero
        eyebrow='Warteschlange'
        title={
          <>
            Was gerade <em>lädt</em>
          </>
        }
        lead={lead}
        aside={
          <div className='sysrow'>
            {(['sabnzbd', 'radarr', 'sonarr'] as const).map((id) => (
              <span className='sys' key={id} title={id}>
                <ServiceIcon id={id} size={26} />
                <i className={led(l[id])} />
              </span>
            ))}
          </div>
        }
      />

      <div className='stack'>
        <div className='lib-bar' style={{ marginBottom: 0 }}>
          <span className='viewtoggle' role='group' aria-label='Bereich'>
            {TABS.map(([k, label]) => (
              <button key={k} className={tab === k ? 'active' : ''} onClick={() => (location.hash = '#/downloads' + (k ? '?tab=' + k : ''))}>
                {label}
              </button>
            ))}
          </span>
          <span className='spacer' />
          {write && c && (
            <>
              <button className='ghost' onClick={() => void control({ paused: !c.paused }, c.paused ? 'Es lädt wieder' : 'Pausiert')}>
                {c.paused ? 'Fortsetzen' : 'Pause'}
              </button>
              <select aria-label='Tempolimit' value={c.speedMbs} onChange={(e) => void control({ speedMbs: Number(e.target.value) }, 'Tempolimit gesetzt')}>
                {[...new Set([...SPEEDS, c.speedMbs as number])]
                  .sort((a, b) => a - b)
                  .map((v) => (
                    <option key={v} value={v}>
                      {v === 0 ? 'Ohne Limit' : String(v).replace('.', ',') + ' MB/s'}
                    </option>
                  ))}
              </select>
            </>
          )}
        </div>

        {tab === 'fehlend' ? (
          <Missing write={write} />
        ) : tab === 'sperrliste' ? (
          <Blocklist write={write} />
        ) : (
          <>
            <div className='kpis'>
              <Kpi icon='download' label='Aktiv' value={active} sub={`${rad?.total ?? 0} Filme · ${son?.series.length ?? 0} Serien`} />
              <Kpi icon='bolt' label='Tempo' value={sab ? (sab.paused ? 'Pause' : fmtSpeed(sab.speedKBs)) : '–'} sub='SABnzbd' />
              <Kpi icon='drive' label='Noch offen' value={sab ? fmtBytes(sab.mbLeft * 1048576) : '–'} sub={sab ? `${sab.total} in der Warteschlange` : ''} />
              <Kpi
                icon='alert'
                label='Probleme'
                value={<span className={problems > 0 ? 'err' : ''}>{problems}</span>}
                sub={problems > 0 ? 'siehe Warteschlange' : 'alles in Ordnung'}
              />
            </div>

            {blocked.length > 0 && (
              <div className='card'>
                <h3>Indexer gesperrt</h3>
                {blocked.map((i) => (
                  <div className='todo warn' key={i.name}>
                    <span className='tag'>Warnung</span>
                    <span>
                      „{i.name}“ ist gesperrt bis {fmtDateTime(i.until)}. Neue Suchen gehen so lange nicht über diesen Indexer.
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className='split'>
              <div>
                {queue.err && !queue.data && <div className='err small'>{queue.err}</div>}
                <QueuePanel
                  q={queue.data}
                  sab={sab}
                  attempts={tries.data ?? {}}
                  order={c?.order ?? []}
                  onTop={write ? (id) => void control({ top: id }, 'Steht jetzt ganz oben') : null}
                  onRemove={write ? setRm : null}
                  onImport={write ? (t) => setImp(t ?? 'all') : null}
                  jobs={c?.jobs ?? []}
                  onPause={write ? (id, paused) => void control({ job: { id, paused } }, paused ? 'Pausiert' : c?.paused ? 'Fortgesetzt, SABnzbd ist aber insgesamt pausiert' : 'Lädt wieder') : null}
                />
              </div>
              <DlHistory write={write} />
            </div>
          </>
        )}
      </div>

      {imp && <ImportDialog only={imp === 'all' ? undefined : imp} onClose={closeImport} />}
      {rm && <QueueRemoveDialog app={rm.app} ids={rm.ids} label={rm.label} onClose={() => setRm(null)} onDone={() => undefined} />}
    </div>
  );
}
