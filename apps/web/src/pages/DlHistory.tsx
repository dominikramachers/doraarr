import { useState } from 'react';
import { api } from '../api';
import { fmtDateTime } from '../util';
import { usePoll } from './shared';
import { toast } from './actions';

/** „Zuletzt abgeschlossen“ aus der Historie von Radarr/Sonarr und die aufgegebenen Downloads. */
export default function DlHistory({ write }: { write: boolean }) {
  const h = usePoll<any>('/downloads/history', 15000);
  const [busy, setBusy] = useState('');
  const recent: any[] = h.data?.recent ?? [];
  const stopped: any[] = h.data?.stopped ?? [];

  const act = async (what: 'retry' | 'dismiss', c: any) => {
    const text = what === 'retry' ? `„${c.title}“ wieder überwachen und erneut suchen?` : `„${c.title}“ aus der Liste nehmen? Der Titel bleibt nicht überwacht.`;
    if (!window.confirm(text)) return;
    setBusy(c.id);
    try {
      await api('/downloads/cases/' + what, { method: 'POST', body: { id: c.id } });
      toast(what === 'retry' ? 'Neuer Versuch gestartet' : 'Verworfen');
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy('');
    }
  };

  return (
    <div className='stack'>
      {stopped.length > 0 && (
        <div className='card'>
          <h3>Fehlgeschlagene Downloads</h3>
          <div className='muted small'>
            Nach zu vielen Fehlversuchen aufgegeben und nicht mehr überwacht.
            {h.data.retryAfterDays ? ` Nach ${h.data.retryAfterDays} Tagen wird es von selbst noch einmal versucht.` : ''}
          </div>
          {stopped.map((c) => (
            <div className='dl small' key={c.id}>
              <div className='t'>
                <span className='err'>✗</span> <b>{c.title}</b>
              </div>
              <div className='muted'>
                {c.app} · {c.attempts} Versuche · {fmtDateTime(c.stoppedAt)}
                {c.state === 'retrying' ? ' · neuer Versuch läuft' : ''}
              </div>
              <details className='p3-info'>
                <summary>Details</summary>
                {c.releases.map((r: any, i: number) => (
                  <div key={i} style={{ marginTop: 6, overflowWrap: 'anywhere' }}>
                    <span className='mono'>{r.release}</span>
                    <div className='muted'>
                      {[fmtDateTime(r.date), r.indexer, r.quality].filter(Boolean).join(' · ')}
                    </div>
                    {r.message && <div className='err'>{r.message}</div>}
                  </div>
                ))}
              </details>
              {write && (
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                  <button className='ghost' disabled={busy === c.id} onClick={() => void act('retry', c)}>
                    Erneut versuchen
                  </button>
                  <button className='ghost' disabled={busy === c.id} onClick={() => void act('dismiss', c)}>
                    Verwerfen
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      <div className='card'>
        <h3>Zuletzt abgeschlossen</h3>
        {h.err && !h.data && <div className='err small'>{h.err}</div>}
        {h.data && recent.length === 0 && <div className='muted small'>Noch keine Einträge.</div>}
        {recent.map((r, i) => (
          <div className='dl small' key={i}>
            <div className='t'>
              <span className={r.ok ? 'ok' : 'err'}>{r.ok ? '✓' : '✗'}</span> {r.title}
            </div>
            <div className='muted'>
              {[r.app, r.quality, fmtDateTime(r.date)].filter(Boolean).join(' · ')}
              {r.attempts > 1 ? ` · ${r.attempts}. Versuch` : ''}
              {r.again ? ' · neuer Versuch läuft' : ''}
              {r.message && <span className='err'> · {r.message}</span>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
