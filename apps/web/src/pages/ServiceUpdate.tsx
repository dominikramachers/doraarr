import { useState } from 'react';
import { api } from '../api';
import { toast } from './actions';

export const INSTALLABLE = ['radarr', 'sonarr', 'prowlarr', 'sabnzbd', 'seerr'];

/** Bestätigen, dann über den Updater aktualisieren und auf das Ergebnis warten. */
export function UpdateButton({ id, label, version }: { id: string; label: string; version: string }) {
  const [state, setState] = useState('');
  const start = async () => {
    if (!window.confirm(`${label} auf ${version} aktualisieren?\n\nVorher wird eine Sicherung angelegt. ${label} ist kurz nicht erreichbar, ${id === 'seerr' ? 'Anfragen sind so lange nicht möglich.' : 'Laufende Downloads setzen danach fort.'}`)) return;
    setState('Sicherung läuft …');
    try {
      await api('/system/services/update', { method: 'POST', body: { id } });
      setState('Update läuft …');
      for (let i = 0; i < 120; i++) {
        await new Promise((r) => setTimeout(r, 3000));
        const s = await api<{ phase: string; message: string }>('/system/services/status');
        if (s.phase === 'running') continue;
        const ok = s.phase === 'ok';
        const same = s.message === 'Bereits aktuell';
        const text = same ? `Das Docker-Image enthält ${version} noch nicht. Später erneut versuchen.` : `${label}: ${s.message}`;
        setState(text);
        toast(text, !ok);
        return;
      }
      setState('Dauert länger als erwartet, bitte später nachsehen.');
    } catch (e) {
      setState('');
      toast((e as Error).message, true);
    }
  };
  return (
    <>
      {!state.endsWith('…') && (
        <a
          href='#'
          role='button'
          onClick={(e) => {
            e.preventDefault();
            void start();
          }}
        >
          Jetzt aktualisieren
        </a>
      )}
      {state && <span className='muted small'> {state}</span>}
    </>
  );
}
