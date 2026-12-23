import type { FastifyInstance } from 'fastify';
import { all, get } from '../db.js';
import { api, isReady } from '../connectors/index.js';
import { syncState } from '../sync.js';
import { applyLive } from '../sabstate.js';
import { stuckSummary } from '../imports.js';

/** Titel, die in Jellyfin, Radarr oder Sonarr vorkommen (ohne reine Seerr-Einträge). */
const LIB = '(jf_id IS NOT NULL OR radarr_id IS NOT NULL OR sonarr_id IS NOT NULL)';
const BRIEF =
  'id, kind, title, year, size_bytes AS sizeBytes, added_at AS addedAt, play_count AS playCount, viewers, last_played AS lastPlayed, (jf_id IS NOT NULL) AS poster';

interface BriefRow {
  id: number;
  kind: string;
  title: string;
  year: number | null;
  sizeBytes: number | null;
  addedAt: string | null;
  playCount: number;
  viewers: number;
  lastPlayed: string | null;
  poster: number;
}

function brief(sql: string, ...p: Array<string | number>) {
  return all<BriefRow>(sql, ...p).map((r) => ({ ...r, poster: !!r.poster }));
}

function last12Months(): string[] {
  const now = new Date();
  const out: string[] = [];
  for (let i = 11; i >= 0; i--) {
    out.push(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)).toISOString().slice(0, 7));
  }
  return out;
}

function buildStats() {
  const cutoff = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const kinds = all<{ kind: string; count: number; bytes: number; unplayed: number; unplayedBytes: number; withoutSize: number }>(
    `SELECT kind, COUNT(*) AS count, COALESCE(SUM(size_bytes), 0) AS bytes,
            COALESCE(SUM(jf_id IS NOT NULL AND play_count = 0), 0) AS unplayed,
            COALESCE(SUM(CASE WHEN jf_id IS NOT NULL AND play_count = 0 THEN size_bytes END), 0) AS unplayedBytes,
            COALESCE(SUM(size_bytes IS NULL), 0) AS withoutSize
     FROM media WHERE ${LIB} GROUP BY kind`,
  );
  const empty = { count: 0, bytes: 0, unplayed: 0, unplayedBytes: 0, withoutSize: 0 };
  const movies = kinds.find((k) => k.kind === 'movie') ?? empty;
  const series = kinds.find((k) => k.kind === 'series') ?? empty;

  const months = last12Months();
  const grown = all<{ month: string; count: number; bytes: number }>(
    `SELECT substr(added_at, 1, 7) AS month, COUNT(*) AS count, COALESCE(SUM(size_bytes), 0) AS bytes
     FROM media WHERE ${LIB} AND added_at >= ? GROUP BY month`,
    months[0] + '-01',
  );
  const growth = months.map((m) => ({ month: m, count: grown.find((g) => g.month === m)?.count ?? 0, bytes: grown.find((g) => g.month === m)?.bytes ?? 0 }));

  return {
    generatedAt: new Date().toISOString(),
    lastSync: syncState.finishedAt ?? null,
    totals: { movies, series },
    waitingCount: get<{ c: number }>('SELECT COUNT(*) AS c FROM media WHERE managed = 1 AND monitored = 1 AND has_file = 0 AND jf_id IS NULL')?.c ?? 0,
    biggestUnplayed: brief(
      `SELECT ${BRIEF} FROM media WHERE jf_id IS NOT NULL AND play_count = 0 AND size_bytes IS NOT NULL AND (added_at IS NULL OR added_at < ?) ORDER BY size_bytes DESC LIMIT 10`,
      cutoff,
    ),
    mostWatched: brief(`SELECT ${BRIEF} FROM media WHERE play_count > 0 ORDER BY play_count DESC, viewers DESC LIMIT 10`),
    recentlyPlayed: brief(`SELECT ${BRIEF} FROM media WHERE last_played IS NOT NULL ORDER BY last_played DESC LIMIT 10`),
    recentlyAdded: brief(`SELECT ${BRIEF} FROM media WHERE ${LIB} AND added_at IS NOT NULL ORDER BY added_at DESC LIMIT 10`),
    waiting: brief(`SELECT ${BRIEF} FROM media WHERE managed = 1 AND monitored = 1 AND has_file = 0 AND jf_id IS NULL ORDER BY added_at DESC LIMIT 10`),
    genres: all(
      `SELECT value AS genre, COUNT(*) AS count, COALESCE(SUM(size_bytes), 0) AS bytes
       FROM media, json_each(media.genres) WHERE media.genres IS NOT NULL AND ${LIB} GROUP BY value ORDER BY count DESC LIMIT 10`,
    ),
    users: all('SELECT jf_user AS user, COUNT(*) AS titles, SUM(plays) AS plays, MAX(last_played) AS lastPlayed FROM plays GROUP BY jf_user ORDER BY plays DESC'),
    growth,
  };
}

// ---- Live-Daten (Warteschlange, Anfragen, Indexer) ----

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const pad = (n: unknown) => String(num(n)).padStart(2, '0');

async function safe<T>(fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch {
    return null;
  }
}

const isProblem = (r: any): boolean =>
  r.trackedDownloadStatus === 'error' || r.trackedDownloadStatus === 'warning' || r.status === 'failed' || r.status === 'warning';

function message(r: any): string | null {
  const m = r.errorMessage ?? r.statusMessages?.[0]?.messages?.[0] ?? r.statusMessages?.[0]?.title ?? null;
  return m ? String(m).slice(0, 300) : null;
}

function queueItem(r: any) {
  return {
    id: r.id,
    release: String(r.title ?? ''),
    status: String(r.status ?? ''),
    state: String(r.trackedDownloadState ?? ''),
    problem: isProblem(r),
    size: num(r.size),
    sizeLeft: num(r.sizeleft),
    timeLeft: r.timeleft ? String(r.timeleft) : null,
    message: message(r),
  };
}

async function sabnzbd() {
  const q = (await api('sabnzbd', '/api', { query: { mode: 'queue' } })).data?.queue ?? {};
  const h = (await api('sabnzbd', '/api', { query: { mode: 'history', limit: 8 } })).data?.history?.slots ?? [];
  return {
    paused: !!q.paused,
    speedKBs: num(q.kbpersec),
    mbLeft: num(q.mbleft),
    total: num(q.noofslots_total ?? q.noofslots),
    slots: ((q.slots ?? []) as any[]).slice(0, 30).map((s) => ({
      name: String(s.filename ?? s.name ?? ''),
      percent: num(s.percentage),
      mb: num(s.mb),
      mbLeft: num(s.mbleft),
      timeLeft: String(s.timeleft ?? ''),
      status: String(s.status ?? ''),
    })),
    history: (h as any[]).map((s) => ({
      name: String(s.name ?? ''),
      status: String(s.status ?? ''),
      bytes: num(s.bytes),
      completedAt: s.completed ? new Date(num(s.completed) * 1000).toISOString() : null,
      failMessage: s.fail_message ? String(s.fail_message).slice(0, 200) : null,
    })),
  };
}

async function radarrQueue() {
  const recs = await applyLive('radarr', ((await api('radarr', '/api/v3/queue', { query: { pageSize: 100, includeMovie: true } })).data?.records ?? []) as any[]);
  return {
    total: recs.length,
    errors: recs.filter(isProblem).length,
    items: recs.map((r) => ({
      ...queueItem(r),
      title: r.movie?.title ? `${r.movie.title}${r.movie.year ? ' (' + r.movie.year + ')' : ''}` : String(r.title ?? ''),
    })),
  };
}

async function sonarrQueue() {
  const recs = await applyLive('sonarr', ((await api('sonarr', '/api/v3/queue', { query: { pageSize: 200, includeSeries: true, includeEpisode: true } })).data?.records ?? []) as any[]);
  const groups = new Map<string, { seriesId: number | null; title: string; size: number; sizeLeft: number; problems: number; seen: Set<string>; episodes: any[] }>();
  for (const r of recs) {
    const key = String(r.seriesId ?? r.series?.id ?? r.title ?? r.id);
    let g = groups.get(key);
    if (!g) {
      g = { seriesId: r.seriesId ?? null, title: String(r.series?.title ?? r.title ?? '?'), size: 0, sizeLeft: 0, problems: 0, seen: new Set(), episodes: [] };
      groups.set(key, g);
    }
    // Staffelpakete tragen bei jeder Folge dieselbe Größe: je Download nur einmal zählen
    const dl = String(r.downloadId ?? 'q' + r.id);
    if (!g.seen.has(dl)) {
      g.seen.add(dl);
      g.size += num(r.size);
      g.sizeLeft += num(r.sizeleft);
    }
    if (isProblem(r)) g.problems++;
    const ep = r.episode;
    g.episodes.push({
      ...queueItem(r),
      label: ep ? `S${pad(ep.seasonNumber)}E${pad(ep.episodeNumber)}` : r.seasonNumber !== undefined ? `Staffel ${r.seasonNumber}` : '',
      title: ep?.title ? String(ep.title) : '',
    });
  }
  return {
    total: recs.length,
    errors: recs.filter(isProblem).length,
    series: [...groups.values()].map(({ seen: _seen, ...g }) => g),
  };
}

const titleCache = new Map<string, string>();

/** Seerr-Anfragen tragen nur die TMDB-ID; den Titel liefert Seerr über seinen TMDB-Zugang. */
async function requestTitle(type: string, tmdbId: number | undefined): Promise<string> {
  if (!tmdbId) return 'Unbekannt';
  const key = `${type}:${tmdbId}`;
  const hit = titleCache.get(key);
  if (hit) return hit;
  try {
    const d = (await api('seerr', `/api/v1/${type === 'tv' ? 'tv' : 'movie'}/${tmdbId}`, { timeoutMs: 8000 })).data;
    const name = String(d?.title ?? d?.name ?? '');
    const year = String(d?.releaseDate ?? d?.firstAirDate ?? '').slice(0, 4);
    if (!name) return `TMDB ${tmdbId}`;
    const label = year ? `${name} (${year})` : name;
    if (titleCache.size > 500) titleCache.clear();
    titleCache.set(key, label);
    return label;
  } catch {
    return `TMDB ${tmdbId}`;
  }
}

async function pendingRequests() {
  const data = (await api('seerr', '/api/v1/request', { query: { take: 10, skip: 0, filter: 'pending', sort: 'added' } })).data;
  const rs = (data?.results ?? []) as any[];
  const items = await Promise.all(
    rs.map(async (r) => ({
      id: r.id,
      type: r.type === 'tv' ? 'series' : 'movie',
      title: await requestTitle(String(r.type), r.media?.tmdbId),
      requestedBy: String(r.requestedBy?.displayName ?? r.requestedBy?.username ?? r.requestedBy?.email ?? '?'),
      createdAt: r.createdAt ?? null,
    })),
  );
  return { total: num(data?.pageInfo?.results ?? items.length), items };
}

async function blockedIndexers() {
  const idx = ((await api('prowlarr', '/api/v1/indexer')).data ?? []) as any[];
  const st = ((await api('prowlarr', '/api/v1/indexerstatus')).data ?? []) as any[];
  const now = Date.now();
  return st
    .filter((s) => s.disabledTill && Date.parse(s.disabledTill) > now)
    .map((s) => ({ name: String(idx.find((i) => i.id === s.indexerId)?.name ?? '#' + s.indexerId), until: String(s.disabledTill) }));
}

let liveCache: { at: number; data: unknown } | null = null;

async function buildLive() {
  if (liveCache && Date.now() - liveCache.at < 5000) return liveCache.data;
  const [sab, rad, son, req, blocked, imports] = await Promise.all([
    isReady('sabnzbd') ? safe(sabnzbd) : null,
    isReady('radarr') ? safe(radarrQueue) : null,
    isReady('sonarr') ? safe(sonarrQueue) : null,
    isReady('seerr') ? safe(pendingRequests) : null,
    isReady('prowlarr') ? safe(blockedIndexers) : null,
    safe(stuckSummary),
  ]);
  const data = { generatedAt: new Date().toISOString(), sabnzbd: sab, radarr: rad, sonarr: son, requests: req, indexersBlocked: blocked, imports };
  liveCache = { at: Date.now(), data };
  return data;
}

export async function dashboardRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/dashboard', { config: { perm: 'read' } }, async () => buildStats());
  app.get('/api/v1/dashboard/live', { config: { perm: 'read' } }, async () => buildLive());
}
