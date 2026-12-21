/** Filter für Aufräum-Regeln (rein, ohne Datenbank, damit er sich testen lässt). */

export const DAY_MS = 86_400_000;
const GIB = 1024 ** 3;

export interface CleanupFilter {
  kind: '' | 'movie' | 'series';
  /** mindestens so viele Tage im Bestand */
  minAgeDays: number | null;
  minSizeGb: number | null;
  /** Titel ohne Bewertung treffen diesen Filter nie */
  maxRating: number | null;
  maxPlays: number | null;
  /** seit mindestens so vielen Tagen nicht gesehen (oder nie) */
  notPlayedDays: number | null;
  managed: '' | 'yes' | 'no';
  monitored: '' | 'yes' | 'no';
}

export const EMPTY_FILTER: CleanupFilter = { kind: '', minAgeDays: null, minSizeGb: null, maxRating: null, maxPlays: null, notPlayedDays: null, managed: '', monitored: '' };

function num(v: unknown, max: number, int: boolean): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > max) return null;
  return int ? Math.round(n) : Math.round(n * 10) / 10;
}

const yn = (v: unknown): '' | 'yes' | 'no' => (v === 'yes' || v === 'no' ? v : '');

export function parseFilter(raw: unknown): CleanupFilter {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    kind: o.kind === 'movie' || o.kind === 'series' ? o.kind : '',
    minAgeDays: num(o.minAgeDays, 20000, true),
    minSizeGb: num(o.minSizeGb, 100000, false),
    maxRating: num(o.maxRating, 10, false),
    maxPlays: num(o.maxPlays, 100000, true),
    notPlayedDays: num(o.notPlayedDays, 20000, true),
    managed: yn(o.managed),
    monitored: yn(o.monitored),
  };
}

/**
 * Bedingung für die Katalogabfrage. Gelistet sind nur Titel in Jellyfin mit bekannter Größe; Titel mit offener oder
 * laufender Seerr-Anfrage fehlen immer. Gelöscht wird nie von selbst.
 */
export function buildWhere(f: CleanupFilter, now = Date.now()): { sql: string; params: Array<string | number> } {
  const w = ['jf_id IS NOT NULL', 'size_bytes > 0', 'COALESCE(seerr_status, 0) NOT IN (2, 3)'];
  const p: Array<string | number> = [];
  if (f.kind) {
    w.push('kind = ?');
    p.push(f.kind);
  }
  if (f.minAgeDays !== null) {
    w.push('added_at IS NOT NULL AND added_at < ?');
    p.push(new Date(now - f.minAgeDays * DAY_MS).toISOString());
  }
  if (f.minSizeGb !== null) {
    w.push('size_bytes >= ?');
    p.push(Math.round(f.minSizeGb * GIB));
  }
  if (f.maxRating !== null) {
    w.push('rating IS NOT NULL AND rating <= ?');
    p.push(f.maxRating);
  }
  if (f.maxPlays !== null) {
    w.push('play_count <= ?');
    p.push(f.maxPlays);
  }
  if (f.notPlayedDays !== null) {
    w.push('(last_played IS NULL OR last_played < ?)');
    p.push(new Date(now - f.notPlayedDays * DAY_MS).toISOString());
  }
  if (f.managed) w.push(f.managed === 'yes' ? 'managed = 1' : 'managed = 0');
  if (f.monitored) w.push(f.monitored === 'yes' ? 'monitored = 1' : 'COALESCE(monitored, 0) = 0');
  return { sql: w.join(' AND '), params: p };
}

const de = (n: number): string => String(n).replace('.', ',');

/** Der Filter in einem Satz, für die Regelliste und die Benachrichtigung. */
export function describeFilter(f: CleanupFilter): string {
  const parts: string[] = [f.kind === 'movie' ? 'Filme' : f.kind === 'series' ? 'Serien' : 'Filme und Serien'];
  if (f.minAgeDays !== null) parts.push(`länger als ${f.minAgeDays} Tage im Bestand`);
  if (f.minSizeGb !== null) parts.push(`ab ${de(f.minSizeGb)} GB`);
  if (f.maxRating !== null) parts.push(`Bewertung höchstens ${de(f.maxRating)}`);
  if (f.maxPlays !== null) parts.push(f.maxPlays === 0 ? 'nie gesehen' : `höchstens ${f.maxPlays} Abruf${f.maxPlays === 1 ? '' : 'e'}`);
  if (f.notPlayedDays !== null) parts.push(`seit ${f.notPlayedDays} Tagen nicht gesehen`);
  if (f.managed) parts.push(f.managed === 'yes' ? 'in Radarr/Sonarr verwaltet' : 'nicht in Radarr/Sonarr');
  if (f.monitored) parts.push(f.monitored === 'yes' ? 'überwacht' : 'nicht überwacht');
  return parts.join(' · ');
}
