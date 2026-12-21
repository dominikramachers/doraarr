import { useState } from 'react';
import type { Me } from '../api';
import { PageHero, ServiceIcon } from '../ui';
import { fmtBytes, fmtDateTime } from '../util';
import { Kpi, usePoll } from './shared';
import { QueueRemoveDialog, canWrite } from './actions';
import QueuePanel, { type QueueTarget } from './QueuePanel';

const fmtSpeed = (kb: number) => (kb >= 1024 ? (kb / 1024).toFixed(1).replace('.', ',') + ' MB/s' : Math.round(kb) + ' KB/s');

function History({ l }: { l: any }) {
  const hist: any[] = l.sabnzbd?.history ?? [];
  return (
    <div className='card'>
      <h3>Zuletzt abgeschlossen</h3>
      {hist.length === 0 ? (
        <div className='muted small'>Noch keine Einträge.</div>
      ) : (
        hist.map((h, i) => (
          <div className='dl small' key={i}>
            <div className='t'>
              <span className={h.status === 'Failed' ? 'err' : 'ok'}>{h.status === 'Failed' ? '✗' : '✓'}</span> {h.name}
            </div>
            <div className='muted'>
              {fmtBytes(h.bytes)} · {fmtDateTime(h.completedAt)}
              {h.failMessage && <span className='err'> · {h.failMessage}</span>}
            </div>
          </div>
        ))
      )}
    </div>
  );
}

export default function Downloads({ me }: { me: Me }) {
  const live = usePoll<any>('/dashboard/live', 5000);
  const queue = usePoll<any>('/queue', 5000);
  const [rm, setRm] = useState<QueueTarget | null>(null);
  const l = live.data;
  if (live.err && !l) return <div className='err'>{live.err}</div>;
  if (!l) return <div className='muted'>Lade …</div>;

  const sab = l.sabnzbd;
  const rad = l.radarr;
  const son = l.sonarr;
  const active = (rad?.total ?? 0) + (son?.series.length ?? 0);
  const problems = (rad?.errors ?? 0) + (son?.errors ?? 0);
  const blocked: any[] = l.indexersBlocked ?? [];

  const lead = !sab
    ? 'SABnzbd ist nicht erreichbar.'
    : sab.paused
      ? 'SABnzbd ist pausiert.'
      : active > 0
        ? `${active} Download${active === 1 ? '' : 's'} laufen mit ${fmtSpeed(sab.speedKBs)}.`
        : 'Gerade läuft nichts.';

  const led = (present: unknown) => 'led' + (present ? ' ok' : '');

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
            <QueuePanel q={queue.data} sab={sab} onRemove={canWrite(me.role) ? setRm : null} />
          </div>
          <History l={l} />
        </div>
      </div>

      {rm && <QueueRemoveDialog app={rm.app} ids={rm.ids} label={rm.label} onClose={() => setRm(null)} onDone={() => undefined} />}
    </div>
  );
}
