import { get, run } from './db.js';
import { api, isReady } from './connectors/index.js';
import { seriesAddFields } from './limits-util.js';

/** Fehler mit passendem HTTP-Status für die Oberfläche. */
export class ActionError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'ActionError';
    this.status = status;
  }
}

export type Arr = 'radarr' | 'sonarr';

export interface MediaRef {
  id: number;
  kind: 'movie' | 'series';
  title: string;
  year: number | null;
  jf_id: string | null;
  radarr_id: number | null;
  sonarr_id: number | null;
  seerr_id: number | null;
  tmdb_id: number | null;
  tvdb_id: number | null;
  path: string | null;
  managed: number;
}

const REF_COLS = 'id, kind, title, year, jf_id, radarr_id, sonarr_id, seerr_id, tmdb_id, tvdb_id, path, managed';

export function mediaRef(id: number): MediaRef | undefined {
  return get<MediaRef>(`SELECT ${REF_COLS} FROM media WHERE id = ?`, id);
}

export function needRef(id: number): MediaRef {
  const r = Number.isInteger(id) ? mediaRef(id) : undefined;
  if (!r) throw new ActionError(404, 'Titel nicht gefunden');
  return r;
}

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Radarr (Film) bzw. Sonarr (Serie) mit der dortigen ID. */
export function arrOf(r: MediaRef): { app: Arr; id: number } {
  if (r.kind === 'movie') {
    if (!r.radarr_id) throw new ActionError(400, 'Dieser Film wird nicht von Radarr verwaltet');
    return { app: 'radarr', id: r.radarr_id };
  }
  if (!r.sonarr_id) throw new ActionError(400, 'Diese Serie wird nicht von Sonarr verwaltet');
  return { app: 'sonarr', id: r.sonarr_id };
}

export interface QueueScope {
  seasonNumber?: number;
  episodeIds?: number[];
}

// ---- Warteschlange ----

async function queueRecords(app: Arr, arrId?: number, episodes = false): Promise<any[]> {
  const query: Record<string, string | number | boolean> = { page: 1, pageSize: 500 };
  if (app === 'radarr') {
    if (arrId) query.movieIds = arrId;
  } else {
    if (arrId) query.seriesIds = arrId;
    if (episodes) query.includeEpisode = true;
  }
  const data = (await api(app, '/api/v3/queue', { query, timeoutMs: 30000 })).data;
  return (data?.records ?? []) as any[];
}

const belongs = (app: Arr, id: number) => (r: any): boolean => num(app === 'radarr' ? r.movieId : r.seriesId) === id;

function inScope(r: any, s: QueueScope): boolean {
  if (s.episodeIds && s.episodeIds.length > 0) return s.episodeIds.includes(num(r.episodeId));
  if (s.seasonNumber !== undefined) return num(r.episode?.seasonNumber ?? r.seasonNumber) === s.seasonNumber;
  return true;
}

function queueView(r: any) {
  const size = num(r.size);
  const left = num(r.sizeleft);
  return {
    id: num(r.id),
    title: String(r.title ?? ''),
    status: String(r.status ?? ''),
    state: String(r.trackedDownloadState ?? ''),
    percent: size > 0 ? Math.round(((size - left) / size) * 100) : 0,
    timeLeft: r.timeleft ? String(r.timeleft) : null,
    problem: r.trackedDownloadStatus === 'error' || r.trackedDownloadStatus === 'warning',
    episodeId: r.episodeId ?? null,
  };
}

/** Entfernt Einträge aus der Warteschlange und aus SABnzbd (Aufruf live geprüft: leere ID-Liste liefert 200). */
export async function removeFromQueue(app: Arr, ids: number[], mode: { blocklist: boolean; research: boolean }): Promise<number> {
  const uniq = [...new Set(ids)];
  if (uniq.length === 0) return 0;
  await api(app, '/api/v3/queue/bulk', {
    method: 'DELETE',
    query: { removeFromClient: true, blocklist: mode.blocklist, skipRedownload: !mode.research },
    body: { ids: uniq },
    timeoutMs: 60000,
  });
  return uniq.length;
}

/** Alle Downloads eines Titels (oder einer Staffel/Folge) aus der Warteschlange nehmen. */
export async function clearQueue(ref: MediaRef, scope: QueueScope): Promise<number> {
  const { app, id } = arrOf(ref);
  const recs = (await queueRecords(app, id, true)).filter(belongs(app, id)).filter((r) => inScope(r, scope));
  return removeFromQueue(app, recs.map((r) => num(r.id)), { blocklist: false, research: false });
}

/** Eintrag der Warteschlange herausnehmen, optional nicht mehr überwachen oder Release sperren und neu suchen. */
export async function queueRemove(
  app: Arr,
  ids: number[],
  mode: 'remove' | 'unmonitor' | 'blocklist',
): Promise<{ removed: number; unmonitored: number }> {
  const wanted = new Set(ids);
  const recs = (await queueRecords(app)).filter((r) => wanted.has(num(r.id)));
  if (recs.length === 0) return { removed: 0, unmonitored: 0 };
  let unmonitored = 0;
  if (mode === 'unmonitor') {
    if (app === 'radarr') {
      const movieIds = [...new Set(recs.map((r) => num(r.movieId)).filter((x) => x > 0))];
      if (movieIds.length > 0) {
        await api('radarr', '/api/v3/movie/editor', { method: 'PUT', body: { movieIds, monitored: false } });
        for (const m of movieIds) run('UPDATE media SET monitored = 0 WHERE radarr_id = ?', m);
        unmonitored = movieIds.length;
      }
    } else {
      const episodeIds = [...new Set(recs.map((r) => num(r.episodeId)).filter((x) => x > 0))];
      if (episodeIds.length > 0) {
        await setEpisodes(episodeIds, false);
        unmonitored = episodeIds.length;
      }
    }
  }
  const removed = await removeFromQueue(app, recs.map((r) => num(r.id)), { blocklist: mode === 'blocklist', research: mode === 'blocklist' });
  return { removed, unmonitored };
}

// ---- Monitoring ----

async function getSeries(id: number): Promise<any> {
  return (await api('sonarr', `/api/v3/series/${id}`)).data;
}

async function putSeries(s: any): Promise<void> {
  await api('sonarr', `/api/v3/series/${s.id}`, { method: 'PUT', body: s, timeoutMs: 30000 });
}

async function episodesOf(id: number, season?: number): Promise<any[]> {
  const query: Record<string, string | number | boolean> = { seriesId: id };
  if (season !== undefined) query.seasonNumber = season;
  return ((await api('sonarr', '/api/v3/episode', { query, timeoutMs: 60000 })).data ?? []) as any[];
}

async function setEpisodes(ids: number[], monitored: boolean): Promise<void> {
  for (let i = 0; i < ids.length; i += 200) {
    await api('sonarr', '/api/v3/episode/monitor', { method: 'PUT', body: { episodeIds: ids.slice(i, i + 200), monitored }, timeoutMs: 60000 });
  }
}

async function ensureSeriesMonitored(id: number): Promise<void> {
  const s = await getSeries(id);
  if (!s.monitored) {
    s.monitored = true;
    await putSeries(s);
  }
}

async function setSeason(id: number, season: number, monitored: boolean): Promise<void> {
  const s = await getSeries(id);
  const z = ((s.seasons ?? []) as any[]).find((x) => num(x.seasonNumber) === season);
  if (!z) throw new ActionError(404, 'Staffel nicht gefunden');
  z.monitored = monitored;
  if (monitored) s.monitored = true;
  await putSeries(s);
  await setEpisodes((await episodesOf(id, season)).map((e) => num(e.id)), monitored);
}

/** Ganze Serie: Serie, Staffeln und Folgen (Staffel 0 = Specials bleibt beim Einschalten aus). */
async function setSeriesAll(id: number, monitored: boolean): Promise<void> {
  const s = await getSeries(id);
  s.monitored = monitored;
  for (const z of (s.seasons ?? []) as any[]) {
    if (!monitored || num(z.seasonNumber) > 0) z.monitored = monitored;
  }
  await putSeries(s);
  const eps = await episodesOf(id);
  await setEpisodes(eps.filter((e) => !monitored || num(e.seasonNumber) > 0).map((e) => num(e.id)), monitored);
}

/** Überwachung setzen. Beim Ausschalten werden passende Downloads aus der Warteschlange genommen. */
export async function setMonitored(ref: MediaRef, monitored: boolean, scope: QueueScope, removeQueue: boolean): Promise<{ queueRemoved: number }> {
  const { app, id } = arrOf(ref);
  if (app === 'radarr') {
    await api('radarr', '/api/v3/movie/editor', { method: 'PUT', body: { movieIds: [id], monitored } });
    run('UPDATE media SET monitored = ? WHERE id = ?', monitored ? 1 : 0, ref.id);
  } else if (scope.episodeIds && scope.episodeIds.length > 0) {
    if (monitored) await ensureSeriesMonitored(id);
    await setEpisodes(scope.episodeIds, monitored);
  } else if (scope.seasonNumber !== undefined) {
    await setSeason(id, scope.seasonNumber, monitored);
  } else {
    await setSeriesAll(id, monitored);
    run('UPDATE media SET monitored = ? WHERE id = ?', monitored ? 1 : 0, ref.id);
  }
  let queueRemoved = 0;
  if (!monitored && removeQueue) {
    try {
      queueRemoved = await clearQueue(ref, scope);
    } catch {
      /* Überwachung ist gesetzt; die Warteschlange lässt sich im Zweifel unter Downloads bereinigen */
    }
  }
  return { queueRemoved };
}

// ---- Suche ----

/** Automatische Suche starten (Befehlsnamen und Felder live bzw. im Quelltext geprüft). */
export async function startSearch(ref: MediaRef, scope: QueueScope): Promise<{ command: string; id: number }> {
  const { app, id } = arrOf(ref);
  let body: Record<string, unknown>;
  if (app === 'radarr') body = { name: 'MoviesSearch', movieIds: [id] };
  else if (scope.episodeIds && scope.episodeIds.length > 0) body = { name: 'EpisodeSearch', episodeIds: scope.episodeIds };
  else if (scope.seasonNumber !== undefined) body = { name: 'SeasonSearch', seriesId: id, seasonNumber: scope.seasonNumber };
  else body = { name: 'SeriesSearch', seriesId: id };
  const d = (await api(app, '/api/v3/command', { method: 'POST', body })).data;
  return { command: String(body.name), id: num(d?.id) };
}

// ---- Interaktive Suche ----

const releaseCache = new Map<string, { at: number; raw: any }>();
const CACHE_MS = 30 * 60_000;
let searching = false;

export async function listReleases(ref: MediaRef, scope: { seasonNumber?: number; episodeId?: number }) {
  const { app, id } = arrOf(ref);
  let query: Record<string, number>;
  if (app === 'radarr') query = { movieId: id };
  else if (scope.episodeId) query = { episodeId: scope.episodeId };
  else if (scope.seasonNumber !== undefined) query = { seriesId: id, seasonNumber: scope.seasonNumber };
  else throw new ActionError(400, 'Für Serien bitte eine Staffel oder eine Folge wählen');
  if (searching) throw new ActionError(429, 'Es läuft bereits eine interaktive Suche. Bitte kurz warten.');
  searching = true;
  try {
    const recs = ((await api(app, '/api/v3/release', { query, timeoutMs: 100_000 })).data ?? []) as any[];
    const now = Date.now();
    for (const [k, v] of releaseCache) if (now - v.at > CACHE_MS) releaseCache.delete(k);
    const items = recs.slice(0, 400).map((r) => {
      releaseCache.set(`${app}:${r.indexerId}:${r.guid}`, { at: now, raw: r });
      return {
        guid: String(r.guid),
        indexerId: num(r.indexerId),
        indexer: String(r.indexer ?? ''),
        title: String(r.title ?? ''),
        size: num(r.size),
        ageHours: num(r.ageHours ?? num(r.age) * 24),
        quality: String(r.quality?.quality?.name ?? ''),
        languages: ((r.languages ?? []) as any[]).map((l) => String(l?.name ?? '')).filter(Boolean),
        protocol: String(r.protocol ?? ''),
        approved: !!r.approved,
        rejected: !!r.rejected,
        rejections: ((r.rejections ?? []) as unknown[]).map((x) => String(x).slice(0, 200)).slice(0, 6),
        score: num(r.customFormatScore),
        downloadAllowed: r.downloadAllowed !== false,
        fullSeason: !!r.fullSeason,
        season: r.seasonNumber ?? null,
        episodes: Array.isArray(r.episodeNumbers) ? (r.episodeNumbers as unknown[]).map(num) : [],
      };
    });
    return { items };
  } finally {
    searching = false;
  }
}

/** Gewähltes Release an den Downloader übergeben. Wie in Radarr/Sonarr wird die gemerkte Release-Beschreibung zurückgesendet. */
export async function grabRelease(ref: MediaRef, guid: string, indexerId: number): Promise<void> {
  const { app } = arrOf(ref);
  const hit = releaseCache.get(`${app}:${indexerId}:${guid}`);
  if (!hit || Date.now() - hit.at > CACHE_MS) throw new ActionError(410, 'Die Suche ist abgelaufen. Bitte die interaktive Suche neu starten.');
  if (hit.raw.downloadAllowed === false) throw new ActionError(400, 'Dieses Release darf nicht geladen werden');
  const body: Record<string, unknown> = { ...hit.raw };
  if (hit.raw.rejected) body.shouldOverride = true;
  await api(app, '/api/v3/release', { method: 'POST', body, timeoutMs: 60000 });
}

// ---- Lebende Ansicht eines Titels in Radarr/Sonarr ----

export async function arrDetails(ref: MediaRef) {
  const { app, id } = arrOf(ref);
  if (app === 'radarr') {
    const [m, recs] = await Promise.all([api('radarr', `/api/v3/movie/${id}`), queueRecords('radarr', id)]);
    const d = m.data ?? {};
    return {
      app,
      monitored: !!d.monitored,
      hasFile: !!d.hasFile,
      status: String(d.status ?? ''),
      quality: d.movieFile?.quality?.quality?.name ?? null,
      fileSize: d.movieFile?.size ?? null,
      queue: recs.filter(belongs('radarr', id)).map(queueView),
    };
  }
  const [sRes, epRes, recs] = await Promise.all([
    api('sonarr', `/api/v3/series/${id}`),
    api('sonarr', '/api/v3/episode', { query: { seriesId: id, includeEpisodeFile: true }, timeoutMs: 60000 }),
    queueRecords('sonarr', id, true),
  ]);
  const s = sRes.data ?? {};
  const queue = recs.filter(belongs('sonarr', id));
  const queued = new Set(queue.map((r) => num(r.episodeId)));
  const bySeason = new Map<number, any[]>();
  for (const e of (epRes.data ?? []) as any[]) {
    const n = num(e.seasonNumber);
    const list = bySeason.get(n) ?? [];
    list.push({
      id: num(e.id),
      number: num(e.episodeNumber),
      title: String(e.title ?? ''),
      airDate: e.airDate ?? null,
      monitored: !!e.monitored,
      hasFile: !!e.hasFile,
      size: e.episodeFile?.size ?? null,
      quality: e.episodeFile?.quality?.quality?.name ?? null,
      queued: queued.has(num(e.id)),
    });
    bySeason.set(n, list);
  }
  const seasons = ((s.seasons ?? []) as any[])
    .map((z) => ({
      number: num(z.seasonNumber),
      monitored: !!z.monitored,
      have: num(z.statistics?.episodeFileCount),
      total: num(z.statistics?.episodeCount),
      episodes: (bySeason.get(num(z.seasonNumber)) ?? []).sort((a, b) => a.number - b.number),
    }))
    .sort((a, b) => (a.number === 0 ? 1 : b.number === 0 ? -1 : a.number - b.number));
  return { app, monitored: !!s.monitored, status: String(s.status ?? ''), seasons, queue: queue.map(queueView) };
}

// ---- Suchen und Hinzufügen ----

const LOOKUP: Record<'movie' | 'series', { app: Arr; path: string }> = {
  movie: { app: 'radarr', path: '/api/v3/movie/lookup' },
  series: { app: 'sonarr', path: '/api/v3/series/lookup' },
};

export async function lookup(kind: 'movie' | 'series', term: string) {
  const l = LOOKUP[kind];
  const rs = ((await api(l.app, l.path, { query: { term }, timeoutMs: 30000 })).data ?? []) as any[];
  return rs.slice(0, 30).map((r) => ({
    kind,
    title: String(r.title ?? ''),
    year: r.year ? num(r.year) : null,
    overview: r.overview ? String(r.overview).slice(0, 320) : null,
    tmdbId: r.tmdbId ? num(r.tmdbId) : null,
    tvdbId: r.tvdbId ? num(r.tvdbId) : null,
    poster: (r.remotePoster as string | undefined) ?? ((r.images ?? []) as any[]).find((i) => i.coverType === 'poster')?.remoteUrl ?? null,
    inLibrary: num(r.id) > 0,
    seasons: Array.isArray(r.seasons) ? r.seasons.filter((z: any) => num(z.seasonNumber) > 0).length : null,
  }));
}

export async function addOptions() {
  const one = async (app: Arr) => {
    if (!isReady(app)) return null;
    try {
      const profiles = ((await api(app, '/api/v3/qualityprofile')).data ?? []) as any[];
      const roots = ((await api(app, '/api/v3/rootfolder')).data ?? []) as any[];
      return { profiles: profiles.map((p) => ({ id: num(p.id), name: String(p.name) })), roots: roots.map((r) => String(r.path)) };
    } catch {
      return null;
    }
  };
  return { radarr: await one('radarr'), sonarr: await one('sonarr') };
}

export async function addMedia(p: {
  kind: 'movie' | 'series';
  tmdbId?: number;
  tvdbId?: number;
  qualityProfileId: number;
  rootFolderPath: string;
  search: boolean;
  monitor?: string;
  monitorNewItems?: boolean;
  seriesType?: string;
}): Promise<{ id: number; title: string }> {
  const l = LOOKUP[p.kind];
  const wantId = p.kind === 'movie' ? p.tmdbId : p.tvdbId;
  if (!wantId) throw new ActionError(400, p.kind === 'movie' ? 'TMDB-ID fehlt' : 'TVDB-ID fehlt');
  const rs = ((await api(l.app, l.path, { query: { term: `${p.kind === 'movie' ? 'tmdb' : 'tvdb'}:${wantId}` }, timeoutMs: 30000 })).data ?? []) as any[];
  const item = rs.find((r) => num(p.kind === 'movie' ? r.tmdbId : r.tvdbId) === wantId);
  if (!item) throw new ActionError(404, 'Titel nicht gefunden');
  if (num(item.id) > 0) throw new ActionError(409, `Ist schon in ${l.app === 'radarr' ? 'Radarr' : 'Sonarr'} vorhanden`);
  const profiles = ((await api(l.app, '/api/v3/qualityprofile')).data ?? []) as any[];
  const roots = ((await api(l.app, '/api/v3/rootfolder')).data ?? []) as any[];
  if (!profiles.some((x) => num(x.id) === p.qualityProfileId)) throw new ActionError(400, 'Unbekanntes Qualitätsprofil');
  if (!roots.some((x) => String(x.path) === p.rootFolderPath)) throw new ActionError(400, 'Unbekannter Medienordner');
  const body =
    p.kind === 'movie'
      ? {
          ...item,
          qualityProfileId: p.qualityProfileId,
          rootFolderPath: p.rootFolderPath,
          monitored: true,
          minimumAvailability: 'released',
          addOptions: { searchForMovie: p.search },
        }
      : {
          ...item,
          qualityProfileId: p.qualityProfileId,
          rootFolderPath: p.rootFolderPath,
          monitored: true,
          seasonFolder: true,
          ...seriesAddFields(p),
        };
  const created = (await api(l.app, p.kind === 'movie' ? '/api/v3/movie' : '/api/v3/series', { method: 'POST', body, timeoutMs: 60000 })).data;
  return { id: num(created?.id), title: String(created?.title ?? item.title ?? '') };
}
