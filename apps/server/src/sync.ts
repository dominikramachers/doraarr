import { db, get, getSetting, run, tx } from './db.js';
import { api, isReady, jellyfinItems, seerrAllMedia } from './connectors/index.js';
import { fetchSeriesAudio, movieAudio, type Audio } from './audio.js';
import { errMsg, nowIso } from './util.js';

export interface SyncState {
  running: boolean;
  startedAt?: string;
  finishedAt?: string;
  ok?: boolean;
  error?: string;
  durationMs?: number;
  counts?: { jellyfin: number; radarr: number; sonarr: number; seerr: number; rows: number };
}

export const syncState: SyncState = { running: false };

interface Row {
  k: string;
  kind: 'movie' | 'series';
  title: string;
  year: number | null;
  overview: string | null;
  genres: string[];
  rating: number | null;
  runtime: number | null;
  added: string | null;
  tmdb: number | null;
  tvdb: number | null;
  imdb: string | null;
  jf: string | null;
  radarr: number | null;
  sonarr: number | null;
  seerr: number | null;
  seerrStatus: number | null;
  path: string | null;
  size: number | null;
  managed: number;
  monitored: number | null;
  hasFile: number | null;
  plays: number;
  viewers: number;
  lastPlayed: string | null;
  /** Jellyfin-ID, die Seerr zu seinem Eintrag führt (für die Hygiene: Fehlzuordnung erkennen) */
  seerrJf: string | null;
  audioDe: number | null;
  audioMissing: number | null;
  audioTotal: number | null;
  versions: number | null;
  resolution: number | null;
  ended: number | null;
}

type PlayMap = Map<string, Map<string, { plays: number; last: string | null }>>;

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const bit = (v: unknown): number | null => (v === null || v === undefined ? null : v ? 1 : 0);
const audioCols = (a: Audio | null | undefined) => ({ audioDe: a?.de ?? null, audioMissing: a ? a.missing : null, audioTotal: a ? a.total : null });

/** Auflösungsklasse aus der Breite (Kinofilme sind oft niedriger als 1080 Zeilen) */
const widthClass = (w: number): number => (w >= 3000 ? 2160 : w >= 1700 ? 1080 : w >= 1200 ? 720 : 480);
function resolutionOf(item: any): number | null {
  let w = 0;
  for (const m of item?.MediaSources ?? []) for (const s of m.MediaStreams ?? []) if (s.Type === 'Video') w = Math.max(w, Number(s.Width ?? 0));
  return w > 0 ? widthClass(w) : null;
}
const endedOf = (status: unknown): number | null => (status ? (String(status).toLowerCase() === 'ended' ? 1 : 0) : null);

/** Abrufe je Jellyfin-Nutzer: Filme direkt, Folgen auf die Serie hochgerechnet. */
async function fetchPlays(): Promise<PlayMap> {
  const out: PlayMap = new Map();
  const users = ((await api('jellyfin', '/Users')).data ?? []) as Array<{ Id: string; Name: string; Policy?: { IsDisabled?: boolean } }>;
  for (const u of users.filter((x) => !x.Policy?.IsDisabled)) {
    for (const type of ['Movie', 'Episode']) {
      const items = await jellyfinItems({ userId: u.Id, IncludeItemTypes: type, Filters: 'IsPlayed' });
      for (const it of items) {
        const key: string | undefined = type === 'Movie' ? it.Id : it.SeriesId;
        if (!key) continue;
        const ud = it.UserData ?? {};
        const plays = Math.max(1, Number(ud.PlayCount ?? 1));
        const last: string | null = ud.LastPlayedDate ?? null;
        let perUser = out.get(key);
        if (!perUser) out.set(key, (perUser = new Map()));
        const cur = perUser.get(u.Name) ?? { plays: 0, last: null };
        cur.plays += plays;
        if (last && (!cur.last || last > cur.last)) cur.last = last;
        perUser.set(u.Name, cur);
      }
    }
  }
  return out;
}

/** Gesamtgröße je Serie aus den Folgendateien in Jellyfin (für Serien, die Sonarr nicht verwaltet). */
async function fetchSeriesSizes(): Promise<{ sizes: Map<string, number>; res: Map<string, number> }> {
  const out = new Map<string, number>();
  const res = new Map<string, number>();
  const eps = await jellyfinItems({ IncludeItemTypes: 'Episode', Fields: 'MediaSources' });
  for (const e of eps) {
    const sid: string | undefined = e.SeriesId;
    const size = num(e.MediaSources?.[0]?.Size);
    if (sid && size) out.set(sid, (out.get(sid) ?? 0) + size);
    const h = resolutionOf(e);
    if (sid && h) res.set(sid, Math.max(res.get(sid) ?? 0, h));
  }
  return { sizes: out, res };
}

function playsOf(map: PlayMap, jfId: string | null): { plays: number; viewers: number; last: string | null } {
  const per = jfId ? map.get(jfId) : undefined;
  if (!per) return { plays: 0, viewers: 0, last: null };
  let plays = 0;
  let last: string | null = null;
  for (const v of per.values()) {
    plays += v.plays;
    if (v.last && (!last || v.last > last)) last = v.last;
  }
  return { plays, viewers: per.size, last };
}

function buildRows(jf: any[], movies: any[], series: any[], seerr: any[], plays: PlayMap, seriesAudio: Map<number, Audio>): Row[] {
  const rows: Row[] = [];
  const usedRadarr = new Set<number>();
  const usedSonarr = new Set<number>();
  const usedSeerr = new Set<number>();

  const radarrByTmdb = new Map<number, any>();
  for (const m of movies) if (m.tmdbId) radarrByTmdb.set(m.tmdbId, m);
  const sonarrByTvdb = new Map<number, any>();
  const sonarrByTmdb = new Map<number, any>();
  for (const s of series) {
    if (s.tvdbId) sonarrByTvdb.set(s.tvdbId, s);
    if (s.tmdbId) sonarrByTmdb.set(s.tmdbId, s);
  }
  const seerrMovie = new Map<number, any>();
  const seerrTvTmdb = new Map<number, any>();
  const seerrTvTvdb = new Map<number, any>();
  for (const q of seerr) {
    if (q.mediaType === 'movie') {
      if (q.tmdbId) seerrMovie.set(q.tmdbId, q);
    } else {
      if (q.tmdbId) seerrTvTmdb.set(q.tmdbId, q);
      if (q.tvdbId) seerrTvTvdb.set(q.tvdbId, q);
    }
  }

  for (const it of jf) {
    const isMovie = it.Type === 'Movie';
    const pid = it.ProviderIds ?? {};
    const tmdb = num(pid.Tmdb);
    const tvdb = num(pid.Tvdb);
    const r: any = isMovie && tmdb ? radarrByTmdb.get(tmdb) : undefined;
    const s: any = !isMovie ? ((tvdb ? sonarrByTvdb.get(tvdb) : undefined) ?? (tmdb ? sonarrByTmdb.get(tmdb) : undefined)) : undefined;
    const q: any = isMovie
      ? tmdb
        ? seerrMovie.get(tmdb)
        : undefined
      : ((tvdb ? seerrTvTvdb.get(tvdb) : undefined) ?? (tmdb ? seerrTvTmdb.get(tmdb) : undefined));
    if (r) usedRadarr.add(r.id);
    if (s) usedSonarr.add(s.id);
    if (q) usedSeerr.add(q.id);
    const p = playsOf(plays, it.Id);
    rows.push({
      k: `${isMovie ? 'movie' : 'series'}:${it.Id}`,
      kind: isMovie ? 'movie' : 'series',
      title: String(it.Name ?? '?'),
      year: num(it.ProductionYear),
      overview: it.Overview ?? null,
      genres: Array.isArray(it.Genres) ? it.Genres : [],
      rating: num(it.CommunityRating),
      runtime: it.RunTimeTicks ? Math.round(Number(it.RunTimeTicks) / 600_000_000) : null,
      added: it.DateCreated ?? null,
      tmdb,
      tvdb,
      imdb: pid.Imdb ?? null,
      jf: it.Id,
      radarr: r?.id ?? null,
      sonarr: s?.id ?? null,
      seerr: q?.id ?? null,
      seerrStatus: q?.status ?? null,
      path: it.Path ?? null,
      size: isMovie ? (num(it.MediaSources?.[0]?.Size) ?? num(r?.sizeOnDisk)) : num(s?.statistics?.sizeOnDisk),
      managed: isMovie ? (r ? 1 : 0) : s ? 1 : 0,
      monitored: bit((r ?? s)?.monitored),
      hasFile: isMovie ? (r ? (r.hasFile ? 1 : 0) : 1) : s ? ((s.statistics?.episodeFileCount ?? 0) > 0 ? 1 : 0) : 1,
      plays: p.plays,
      viewers: p.viewers,
      lastPlayed: p.last,
      seerrJf: q?.jellyfinMediaId ?? null,
      ...audioCols(isMovie ? movieAudio(r) : s ? seriesAudio.get(s.id) : null),
      versions: isMovie ? (it.MediaSources?.length ?? null) : null,
      resolution: isMovie ? resolutionOf(it) : null,
      ended: isMovie ? null : endedOf(s?.status ?? it.Status),
    });
  }

  for (const m of movies) {
    if (usedRadarr.has(m.id)) continue;
    const q = m.tmdbId ? seerrMovie.get(m.tmdbId) : undefined;
    if (q) usedSeerr.add(q.id);
    rows.push({
      k: `movie:r${m.id}`,
      kind: 'movie',
      title: String(m.title ?? '?'),
      year: num(m.year),
      overview: m.overview ?? null,
      genres: Array.isArray(m.genres) ? m.genres : [],
      rating: num(m.ratings?.tmdb?.value ?? m.ratings?.imdb?.value),
      runtime: num(m.runtime),
      added: m.added ?? null,
      tmdb: num(m.tmdbId),
      tvdb: null,
      imdb: m.imdbId ?? null,
      jf: null,
      radarr: m.id,
      sonarr: null,
      seerr: q?.id ?? null,
      seerrStatus: q?.status ?? null,
      path: m.path ?? null,
      size: num(m.sizeOnDisk),
      managed: 1,
      monitored: bit(m.monitored),
      hasFile: m.hasFile ? 1 : 0,
      plays: 0,
      viewers: 0,
      lastPlayed: null,
      seerrJf: q?.jellyfinMediaId ?? null,
      ...audioCols(movieAudio(m)),
      versions: null,
      resolution: null,
      ended: null,
    });
  }

  for (const s of series) {
    if (usedSonarr.has(s.id)) continue;
    const q = (s.tvdbId ? seerrTvTvdb.get(s.tvdbId) : undefined) ?? (s.tmdbId ? seerrTvTmdb.get(s.tmdbId) : undefined);
    if (q) usedSeerr.add(q.id);
    rows.push({
      k: `series:s${s.id}`,
      kind: 'series',
      title: String(s.title ?? '?'),
      year: num(s.year),
      overview: s.overview ?? null,
      genres: Array.isArray(s.genres) ? s.genres : [],
      rating: num(s.ratings?.value),
      runtime: num(s.runtime),
      added: s.added ?? null,
      tmdb: num(s.tmdbId),
      tvdb: num(s.tvdbId),
      imdb: s.imdbId ?? null,
      jf: null,
      radarr: null,
      sonarr: s.id,
      seerr: q?.id ?? null,
      seerrStatus: q?.status ?? null,
      path: s.path ?? null,
      size: num(s.statistics?.sizeOnDisk),
      managed: 1,
      monitored: bit(s.monitored),
      hasFile: (s.statistics?.episodeFileCount ?? 0) > 0 ? 1 : 0,
      plays: 0,
      viewers: 0,
      lastPlayed: null,
      seerrJf: q?.jellyfinMediaId ?? null,
      ...audioCols(seriesAudio.get(s.id)),
      versions: null,
      resolution: null,
      ended: endedOf(s.status),
    });
  }

  // Seerr-Einträge ohne Gegenstück in Jellyfin, Radarr und Sonarr (Titel kennt nur TMDB)
  for (const q of seerr) {
    if (usedSeerr.has(q.id)) continue;
    const kind = q.mediaType === 'movie' ? 'movie' : 'series';
    rows.push({
      k: `${kind}:q${q.id}`,
      kind,
      title: `TMDB ${q.tmdbId ?? '?'} (nur in Seerr)`,
      year: null,
      overview: null,
      genres: [],
      rating: null,
      runtime: null,
      added: q.mediaAddedAt ?? q.createdAt ?? null,
      tmdb: num(q.tmdbId),
      tvdb: num(q.tvdbId),
      imdb: q.imdbId ?? null,
      jf: null,
      radarr: null,
      sonarr: null,
      seerr: q.id,
      seerrStatus: q.status ?? null,
      path: null,
      size: null,
      managed: 0,
      monitored: null,
      hasFile: 0,
      plays: 0,
      viewers: 0,
      lastPlayed: null,
      seerrJf: q.jellyfinMediaId ?? null,
      audioDe: null,
      audioMissing: null,
      audioTotal: null,
      versions: null,
      resolution: null,
      ended: null,
    });
  }
  return rows;
}

const COLS = [
  'k', 'kind', 'title', 'year', 'overview', 'genres', 'rating', 'runtime_min', 'added_at', 'tmdb_id', 'tvdb_id', 'imdb_id',
  'jf_id', 'radarr_id', 'sonarr_id', 'seerr_id', 'seerr_status', 'path', 'size_bytes', 'managed', 'monitored', 'has_file',
  'play_count', 'viewers', 'last_played', 'seerr_jf_id', 'audio_de', 'audio_missing', 'audio_total', 'versions', 'resolution', 'series_ended', 'synced_at',
];

const UPSERT =
  `INSERT INTO media (${COLS.join(', ')}) VALUES (${COLS.map(() => '?').join(', ')}) ` +
  `ON CONFLICT(k) DO UPDATE SET ${COLS.filter((c) => c !== 'k').map((c) => `${c} = excluded.${c}`).join(', ')} RETURNING id`;

function params(r: Row, at: string): Array<string | number | null> {
  return [
    r.k, r.kind, r.title, r.year, r.overview, JSON.stringify(r.genres), r.rating, r.runtime, r.added, r.tmdb, r.tvdb, r.imdb,
    r.jf, r.radarr, r.sonarr, r.seerr, r.seerrStatus, r.path, r.size, r.managed, r.monitored, r.hasFile,
    r.plays, r.viewers, r.lastPlayed, r.seerrJf, r.audioDe, r.audioMissing, r.audioTotal, r.versions, r.resolution, r.ended, at,
  ];
}

export async function runSync(): Promise<SyncState> {
  if (syncState.running) return syncState;
  syncState.running = true;
  syncState.startedAt = nowIso();
  syncState.error = undefined;
  const t0 = Date.now();
  try {
    const [jf, movies, series, seerr] = await Promise.all([
      isReady('jellyfin') ? jellyfinItems({ IncludeItemTypes: 'Movie,Series', Fields: 'ProviderIds,Path,Genres,DateCreated,Overview,MediaSources' }) : Promise.resolve([]),
      isReady('radarr') ? api('radarr', '/api/v3/movie', { timeoutMs: 60000 }).then((r) => (r.data ?? []) as any[]) : Promise.resolve([] as any[]),
      isReady('sonarr') ? api('sonarr', '/api/v3/series', { timeoutMs: 60000 }).then((r) => (r.data ?? []) as any[]) : Promise.resolve([] as any[]),
      isReady('seerr') ? seerrAllMedia() : Promise.resolve([]),
    ]);
    const plays: PlayMap = isReady('jellyfin') ? await fetchPlays() : new Map();
    // Ein Fehler hier darf den Abgleich nicht abbrechen: Serien ohne Sonarr-Größe bleiben dann ohne Größe.
    const noSizes = { sizes: new Map<string, number>(), res: new Map<string, number>() };
    const seriesSizes = isReady('jellyfin') ? await fetchSeriesSizes().catch(() => noSizes) : noSizes;
    // Tonspur-Prüfung ebenso: schlägt sie fehl, bleiben die Serien ungeprüft
    const seriesAudio = series.length > 0 ? await fetchSeriesAudio(series).catch(() => new Map<number, Audio>()) : new Map<number, Audio>();
    const rows = buildRows(jf, movies, series, seerr, plays, seriesAudio);
    for (const r of rows) {
      if (r.kind === 'series' && r.jf) r.resolution = seriesSizes.res.get(r.jf) ?? null;
      if (r.kind === 'series' && r.jf && !(r.size && r.size > 0)) {
        const sz = seriesSizes.sizes.get(r.jf);
        if (sz) r.size = sz;
      }
    }
    const at = nowIso();

    tx(() => {
      const upsert = db.prepare(UPSERT);
      const insPlay = db.prepare('INSERT INTO plays(media_id, jf_user, plays, last_played) VALUES(?, ?, ?, ?)');
      run('DELETE FROM plays');
      for (const r of rows) {
        const res = upsert.get(...params(r, at)) as unknown as { id: number };
        const per = r.jf ? plays.get(r.jf) : undefined;
        if (per) for (const [user, v] of per) insPlay.run(res.id, user, v.plays, v.last);
      }
      run('DELETE FROM media WHERE synced_at < ?', at);
    });

    syncState.ok = true;
    syncState.counts = { jellyfin: jf.length, radarr: movies.length, sonarr: series.length, seerr: seerr.length, rows: rows.length };
  } catch (e) {
    syncState.ok = false;
    syncState.error = errMsg(e);
  } finally {
    syncState.running = false;
    syncState.finishedAt = nowIso();
    syncState.durationMs = Date.now() - t0;
  }
  return syncState;
}

export function startSyncScheduler(): void {
  const interval = () => Math.max(5, Number(getSetting('sync.intervalMin', '60'))) * 60_000;
  const tick = () => {
    void runSync().finally(() => setTimeout(tick, interval()));
  };
  setTimeout(tick, 15_000);
}

export function mediaCount(): number {
  return get<{ c: number }>('SELECT COUNT(*) AS c FROM media')?.c ?? 0;
}
