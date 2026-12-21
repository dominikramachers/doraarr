import { useState } from 'react';
import type { Me } from '../api';
import { PageHero, ServiceIcon } from '../ui';
import { fmtBytes, fmtDateTime } from '../util';
import { Bar, Kpi, pctOf, usePoll } from './shared';
import { Glyph, QueueRemoveDialog, canWrite } from './actions';

const fmtSpeed = (kb: number) => (kb >= 1024 ? (kb / 1024).toFixed(1).replace('.', ',') + ' MB/s' : Math.round(kb) + ' KB/s');

interface Target {
  app: 'radarr' | 'sonarr';
  ids: number[];
  label: string;
}

function RemoveBtn({ onClick, title }: { onClick: () => void; title: string }) {
  return (
    <button
      className='iconbtn dlx'
      title={title}
      aria-label={title}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onClick();
      }}
    >
      <Glyph n='x' size={16} />
    </button>
  );
}

function Queue({ l, onRemove }: { l: any; onRemove: ((t: Target) => void) | null }) {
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
      <h3>Warteschlange</h3>
      {nothing && <div className='muted small'>Aktuell läuft kein Download.</div>}

      {(rad?.items ?? []).map((it: any) => (
        <div className='dl' key={'r' + it.id}>
          <div className='t'>
            {onRemove && <RemoveBtn title='Aus den Downloads nehmen' onClick={() => onRemove({ app: 'radarr', ids: [it.id], label: it.title })} />}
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
              <b>{g.title}</b> <span className='muted small'>Serie · {g.episodes.length} Folge(n)</span>
              {g.problems > 0 && <span className='err small'> · {g.problems} Problem(e)</span>}
              <Bar pct={pctOf(g.size, g.sizeLeft)} />
            </span>
            <span className='small muted'>{pctOf(g.size, g.sizeLeft)} %</span>
            {onRemove && (
              <RemoveBtn
                title='Alle Folgen dieser Serie aus den Downloads nehmen'
                onClick={() => onRemove({ app: 'sonarr', ids: g.episodes.map((e: any) => e.id), label: g.title })}
              />
            )}
          </summary>
          <div className='sub'>
            {g.episodes.map((e: any) => (
              <div key={e.id}>
                {onRemove && <RemoveBtn title='Diese Folge aus den Downloads nehmen' onClick={() => onRemove({ app: 'sonarr', ids: [e.id], label: g.title + ' ' + e.label })} />}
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
    </div>
  );
}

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
  const [rm, setRm] = useState<Target | null>(null);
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
          <Queue l={l} onRemove={canWrite(me.role) ? setRm : null} />
          <History l={l} />
        </div>
      </div>

      {rm && <QueueRemoveDialog app={rm.app} ids={rm.ids} label={rm.label} onClose={() => setRm(null)} onDone={() => undefined} />}
    </div>
  );
}
