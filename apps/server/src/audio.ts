import { api } from './connectors/index.js';

/** Ergebnis der Tonspur-Prüfung eines Titels. de: 1 = deutsch vorhanden, 0 = Dateien ohne deutsche Tonspur, null = nicht bestimmbar. */
export interface Audio {
  de: number | null;
  missing: number;
  total: number;
}

type Lang = 'de' | 'other' | 'unknown';

const GERMAN = new Set(['ger', 'deu', 'de', 'german', 'deutsch']);
/** Angaben, die nichts über die Sprache sagen (Jellyfin und Dateien tragen oft „und“). */
const NEUTRAL = new Set(['', 'und', 'unknown', 'original', 'zxx', 'mul']);

/**
 * Sprache einer Datei aus Radarr/Sonarr. Vorrang hat die echte Tonspur der Datei (mediaInfo.audioLanguages),
 * dann die Sprache aus dem Release-Namen (languages). Ist beides unbestimmt, bleibt es „unknown“
 * und wird nie als fehlend gemeldet.
 */
export function fileLang(f: any): Lang {
  const codes = String(f?.mediaInfo?.audioLanguages ?? '')
    .split(/[/,]/)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => !NEUTRAL.has(s));
  if (codes.length > 0) return codes.some((c) => GERMAN.has(c)) ? 'de' : 'other';
  const names = (Array.isArray(f?.languages) ? f.languages : [])
    .map((l: any) => String(l?.name ?? '').trim().toLowerCase())
    .filter((s: string) => !NEUTRAL.has(s));
  if (names.length > 0) return names.some((n: string) => GERMAN.has(n)) ? 'de' : 'other';
  return 'unknown';
}

export function tally(langs: Lang[]): Audio {
  const missing = langs.filter((l) => l === 'other').length;
  const de = langs.filter((l) => l === 'de').length;
  return { total: langs.length, missing, de: langs.length === 0 ? null : missing > 0 ? 0 : de > 0 ? 1 : null };
}

export const movieAudio = (m: any): Audio | null => (m?.movieFile ? tally([fileLang(m.movieFile)]) : null);

/** Folgendateien je Sonarr-Serie; ein Fehler bei einer Serie lässt nur diese Serie ungeprüft. */
export async function fetchSeriesAudio(series: any[]): Promise<Map<number, Audio>> {
  const out = new Map<number, Audio>();
  for (const s of series) {
    if ((s.statistics?.episodeFileCount ?? 0) <= 0) continue;
    try {
      const files = ((await api('sonarr', '/api/v3/episodefile', { query: { seriesId: s.id }, timeoutMs: 60000 })).data ?? []) as any[];
      out.set(s.id, tally(files.map(fileLang)));
    } catch {
      /* bleibt ungeprüft */
    }
  }
  return out;
}
