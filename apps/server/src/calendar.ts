import { get } from './db.js';
import { api, isReady } from './connectors/index.js';
import { errMsg } from './util.js';

/** Kalender (Phase 5, Schritt 6): kommende Filme aus Radarr und Folgen aus Sonarr (Felder live geprüft, siehe docs/PHASE5.md). */

export interface CalEntry {
  date: string;
  time: string | null;
  kind: 'movie' | 'series';
  title: string;
  label: string;
  detail: string | null;
  hasFile: boolean;
  monitored: boolean;
  mediaId: number | null;
}

const berlinDate = (d: Date): string => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
const berlinTime = (d: Date): string => d.toLocaleTimeString('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' });
const ymd = (d: Date): string => d.toISOString().slice(0, 10);
const pad = (n: unknown): string => String(Number(n) || 0).padStart(2, '0');

const RELEASES: Array<[string, string]> = [
  ['inCinemas', 'Kinostart'],
  ['digitalRelease', 'Digital'],
  ['physicalRelease', 'Disc'],
];

export async function buildCalendar(days: number, unmonitored: boolean) {
  const span = Math.min(Math.max(Math.round(days) || 30, 7), 120);
  const from = ymd(new Date());
  const to = ymd(new Date(Date.now() + span * 86_400_000));
  const items: CalEntry[] = [];
  const errors: string[] = [];

  if (isReady('radarr')) {
    try {
      const movies = ((await api('radarr', '/api/v3/calendar', { query: { start: from, end: to, unmonitored }, timeoutMs: 30000 })).data ?? []) as any[];
      for (const m of movies) {
        const mediaId = get<{ id: number }>('SELECT id FROM media WHERE radarr_id = ?', Number(m.id))?.id ?? null;
        for (const [field, label] of RELEASES) {
          const date = typeof m[field] === 'string' ? (m[field] as string).slice(0, 10) : '';
          if (date < from || date > to || date === '') continue;
          items.push({
            date,
            time: null,
            kind: 'movie',
            title: String(m.title ?? '?') + (m.year ? ` (${m.year})` : ''),
            label,
            detail: null,
            hasFile: !!m.hasFile,
            monitored: !!m.monitored,
            mediaId,
          });
        }
      }
    } catch (e) {
      errors.push('Radarr: ' + errMsg(e).slice(0, 160));
    }
  }

  if (isReady('sonarr')) {
    try {
      const eps = ((await api('sonarr', '/api/v3/calendar', { query: { start: from, end: to, unmonitored, includeSeries: true }, timeoutMs: 30000 })).data ?? []) as any[];
      const groups = new Map<string, any[]>();
      for (const e of eps) {
        if (!e.airDateUtc) continue;
        const key = `${e.seriesId}:${berlinDate(new Date(e.airDateUtc))}`;
        const g = groups.get(key);
        if (g) g.push(e);
        else groups.set(key, [e]);
      }
      for (const g of groups.values()) {
        g.sort((a, b) => Number(a.seasonNumber) - Number(b.seasonNumber) || Number(a.episodeNumber) - Number(b.episodeNumber));
        const first = g[0];
        const last = g[g.length - 1];
        if (!first || !last) continue;
        const at = new Date(first.airDateUtc);
        const sameSeason = g.every((x) => x.seasonNumber === first.seasonNumber);
        const label =
          g.length === 1
            ? `S${pad(first.seasonNumber)}E${pad(first.episodeNumber)}`
            : sameSeason
              ? `S${pad(first.seasonNumber)}E${pad(first.episodeNumber)}–E${pad(last.episodeNumber)}`
              : `${g.length} Folgen`;
        items.push({
          date: berlinDate(at),
          time: g.length === 1 ? berlinTime(at) : null,
          kind: 'series',
          title: String(first.series?.title ?? 'Serie'),
          label,
          detail: g.length === 1 ? String(first.title ?? '') || null : `${g.length} Folgen`,
          hasFile: g.every((x) => !!x.hasFile),
          monitored: g.some((x) => !!x.monitored),
          mediaId: get<{ id: number }>('SELECT id FROM media WHERE sonarr_id = ?', Number(first.seriesId))?.id ?? null,
        });
      }
    } catch (e) {
      errors.push('Sonarr: ' + errMsg(e).slice(0, 160));
    }
  }

  items.sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? '') || a.title.localeCompare(b.title, 'de'));
  return { from, to, items: items.slice(0, 500), errors };
}
