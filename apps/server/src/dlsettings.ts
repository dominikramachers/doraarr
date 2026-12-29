import { get, getSetting, run, setSetting } from './db.js';
import { DEFAULTS, berlin, cleanSettings, takeBudget, type Budget, type DlSettings } from './limits-util.js';

/** Gespeicherte Einstellungen rund um Downloads. */

export type ArrApp = 'radarr' | 'sonarr';

function json<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(getSetting(key, '')) as T;
  } catch {
    return fallback;
  }
}

export const dlSettings = (): DlSettings => cleanSettings(json('dl.settings', DEFAULTS));

export function saveDlSettings(input: unknown): DlSettings {
  const next = cleanSettings(input, dlSettings());
  setSetting('dl.settings', JSON.stringify(next));
  return next;
}

/** Verbraucht Tagesbudget für automatische Wiederholungen und liefert, wie viele Suchen erlaubt sind. */
export function spendBudget(want: number): number {
  const r = takeBudget(json<Budget>('dl.budget', { date: '', used: 0 }), berlin().date, dlSettings().dailyRetries, want);
  setSetting('dl.budget', JSON.stringify(r.state));
  return r.granted;
}

/** Downloads, die nicht als Fehlversuch zählen (z. B. durch „Datei ersetzen“ von Hand gesperrt). */
export const ignoredDownloads = (): Set<string> => new Set(json<string[]>('dl.ignore', []));

export function ignoreDownload(downloadId: string): void {
  setSetting('dl.ignore', JSON.stringify([...ignoredDownloads(), downloadId].slice(-300)));
}

/** Abweichung je Film bzw. Serie: undefined = Standard, 0 = unbegrenzt. */
export function titleLimit(app: ArrApp, id: number): number | undefined {
  return get<{ max: number }>('SELECT max FROM dl_limits WHERE app = ? AND media_id = ?', app, id)?.max;
}

export function setTitleLimit(app: ArrApp, id: number, max: number | null): void {
  if (max === null) run('DELETE FROM dl_limits WHERE app = ? AND media_id = ?', app, id);
  else run('INSERT INTO dl_limits(app, media_id, max) VALUES(?, ?, ?) ON CONFLICT(app, media_id) DO UPDATE SET max = excluded.max', app, id, max);
}
