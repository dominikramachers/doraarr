import { useEffect, useState, type ReactNode } from 'react';
import { api } from '../api';
import { Icon, type IconName } from '../ui';
import './dashboard.css';

/** Bausteine, die Übersicht, Downloads und Views gemeinsam nutzen. */

export const catalog = (query: string) => '#/katalog?' + query;
export const titleLink = (title: string) => catalog('q=' + encodeURIComponent(title));
export const pctOf = (size: number, left: number) => (size > 0 ? Math.round(((size - left) / size) * 100) : 0);
export const pct1 = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);

/** Holt eine API-Antwort und aktualisiert sie im Takt (nicht, solange der Tab verborgen ist). */
export function usePoll<T = any>(path: string, ms: number): { data: T | null; err: string } {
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

export function Bar({ pct }: { pct: number }) {
  return (
    <div className='bar'>
      <div style={{ width: Math.min(100, Math.max(0, pct)) + '%' }} />
    </div>
  );
}

export function Kpi({ label, value, sub, href, icon }: { label: string; value: ReactNode; sub?: ReactNode; href?: string; icon: IconName }) {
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

/** Liste von Titeln mit Cover. Das Cover liefert der Server (Jellyfin, sonst Radarr/Sonarr); fehlt es, bleibt der Platzhalter. */
export function MediaList({
  title,
  hint,
  items,
  meta,
  more,
}: {
  title: string;
  hint?: string;
  items: any[] | undefined;
  meta: (it: any) => string;
  more?: { href: string; label: string };
}) {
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
              <span className='ph'>
                <img
                  loading='lazy'
                  src={'/api/v1/media/' + it.id + '/image?w=80'}
                  alt=''
                  onError={(e) => {
                    e.currentTarget.style.visibility = 'hidden';
                  }}
                />
              </span>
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
      {more && (
        <a className='more' href={more.href}>
          {more.label} →
        </a>
      )}
    </div>
  );
}
