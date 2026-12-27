import { all, get } from './db.js';
import { syncState } from './sync.js';

/**
 * Löschvorschläge (Phase 5, Schritt 3): Titel in Jellyfin, die nie gesehen wurden und schon länger im Bestand liegen, größte zuerst.
 * Managarr löscht nie von selbst; gelöscht wird nur über den bekannten Löschablauf (Admin, Popup, Bestätigung).
 * Offene und laufende Seerr-Anfragen sind ausgenommen.
 */

export const AGE_CHOICES = [90, 180, 365, 730];
export const AGE_DEFAULT = 180;
const LIMIT = 200;
const DAY_MS = 86_400_000;

const BASE = `jf_id IS NOT NULL AND play_count = 0 AND size_bytes > 0 AND added_at IS NOT NULL AND added_at < ? AND COALESCE(seerr_status, 0) NOT IN (2, 3)`;

interface Row {
  id: number;
  kind: string;
  title: string;
  year: number | null;
  size_bytes: number;
  added_at: string;
  managed: number;
  monitored: number | null;
  jf_id: string | null;
  radarr_id: number | null;
  sonarr_id: number | null;
  seerr_id: number | null;
}

export function buildSuggestions(minAgeDays: number, kind: string | undefined) {
  const days = AGE_CHOICES.includes(minAgeDays) ? minAgeDays : AGE_DEFAULT;
  const cutoff = new Date(Date.now() - days * DAY_MS).toISOString();
  const k = kind === 'movie' || kind === 'series' ? kind : undefined;
  const where = BASE + (k ? ' AND kind = ?' : '');
  const params: Array<string | number> = k ? [cutoff, k] : [cutoff];
  const sum = get<{ c: number; b: number }>(`SELECT COUNT(*) AS c, COALESCE(SUM(size_bytes), 0) AS b FROM media WHERE ${where}`, ...params);
  const rows = all<Row>(
    `SELECT id, kind, title, year, size_bytes, added_at, managed, monitored, jf_id, radarr_id, sonarr_id, seerr_id FROM media WHERE ${where} ORDER BY size_bytes DESC LIMIT ${LIMIT}`,
    ...params,
  );
  const now = Date.now();
  return {
    minAgeDays: days,
    ageChoices: AGE_CHOICES,
    lastSync: syncState.finishedAt ?? null,
    total: sum?.c ?? 0,
    totalBytes: sum?.b ?? 0,
    items: rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      title: r.title,
      year: r.year,
      sizeBytes: r.size_bytes,
      addedAt: r.added_at,
      ageDays: Math.floor((now - Date.parse(r.added_at)) / DAY_MS),
      managed: !!r.managed,
      monitored: r.monitored === null ? null : !!r.monitored,
      playCount: 0,
      viewers: 0,
      systems: { jellyfin: !!r.jf_id, radarr: !!r.radarr_id, sonarr: !!r.sonarr_id, seerr: !!r.seerr_id },
    })),
  };
}
