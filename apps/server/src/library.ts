import { ActionError, arrOf, type Arr, type MediaRef } from './actions.js';
import { audit } from './audit.js';
import { api, isReady } from './connectors/index.js';
import { all, getSetting, run, setSetting } from './db.js';
import { dlSettings, ignoreDownload } from './dlsettings.js';
import { IMPORTED } from './downloads-util.js';
import { guardState } from './indexers.js';
import { SERIES_TYPES, berlin, pickOldest } from './limits-util.js';
import { errMsg, nowIso } from './util.js';

/** Was sonst von Hand in Radarr/Sonarr zu tun wäre: Fehlendes, Sperrliste, Verlauf, Dateien und Einstellungen je Titel. */

const LABEL: Record<Arr, string> = { radarr: 'Radarr', sonarr: 'Sonarr' };
const pad = (n: unknown) => String(Number(n) || 0).padStart(2, '0');
const code = (e: any): string => (e ? `S${pad(e.seasonNumber)}E${pad(e.episodeNumber)}` : '');

async function command(app: Arr, body: Record<string, unknown>): Promise<void> {
  await api(app, '/api/v3/command', { method: 'POST', body });
}

// ---- Fehlend ----

export interface Missing {
  id: number;
  title: string;
  sub: string;
  date: string | null;
}

async function missingMovies(): Promise<Missing[]> {
  const movies = ((await api('radarr', '/api/v3/movie', { timeoutMs: 60000 })).data ?? []) as any[];
  return movies
    .filter((m) => m.monitored && !m.hasFile && m.isAvailable !== false)
    .map((m) => ({ id: Number(m.id), title: String(m.title ?? ''), sub: m.year ? String(m.year) : '', date: m.digitalRelease ?? m.physicalRelease ?? m.inCinemas ?? null }))
    .sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')));
}

async function missingEpisodes(page: number, pageSize: number): Promise<{ items: Missing[]; total: number }> {
  const d = (
    await api('sonarr', '/api/v3/wanted/missing', { query: { page, pageSize, sortKey: 'episodes.airDateUtc', sortDirection: 'descending', includeSeries: true, monitored: true }, timeoutMs: 60000 })
  ).data;
  return {
    total: Number(d?.totalRecords) || 0,
    items: ((d?.records ?? []) as any[]).map((e) => ({ id: Number(e.id), title: String(e.series?.title ?? ''), sub: [code(e), e.title].filter(Boolean).join(' · '), date: e.airDateUtc ?? null })),
  };
}

export async function missing(app: Arr, page: number): Promise<{ items: Missing[]; total: number; page: number; pageSize: number }> {
  const pageSize = 50;
  if (!isReady(app)) throw new ActionError(400, `${LABEL[app]} ist nicht eingerichtet`);
  if (app === 'sonarr') return { ...(await missingEpisodes(page, pageSize)), page, pageSize };
  const list = await missingMovies();
  return { items: list.slice((page - 1) * pageSize, page * pageSize), total: list.length, page, pageSize };
}

function remember(app: Arr, ids: number[]): void {
  for (const id of ids) run('INSERT INTO dl_searched(app, media_id, at) VALUES(?, ?, ?) ON CONFLICT(app, media_id) DO UPDATE SET at = excluded.at', app, id, nowIso());
}

async function blocked(app: Arr): Promise<boolean> {
  return !!(await guardState(app).catch(() => null))?.allBlocked;
}

async function searchIds(app: Arr, ids: number[]): Promise<void> {
  await command(app, app === 'radarr' ? { name: 'MoviesSearch', movieIds: ids } : { name: 'EpisodeSearch', episodeIds: ids });
  remember(app, ids);
}

export async function searchMissing(app: Arr, ids: number[]): Promise<void> {
  if (ids.length === 0 || ids.length > 25) throw new ActionError(400, 'Bitte 1 bis 25 Titel wählen');
  if (await blocked(app)) throw new ActionError(429, `Alle Indexer von ${LABEL[app]} sind gerade gesperrt. Bitte später erneut suchen.`);
  await searchIds(app, ids);
}

/** Einmal je Nacht (3 bis 5 Uhr) einen kleinen Teil des Fehlenden suchen, reihum. */
export async function nightlySearch(): Promise<void> {
  const s = dlSettings();
  const now = berlin();
  if (!s.nightly || now.hour < 3 || now.hour >= 5 || getSetting('dl.nightly.day', '') === now.date) return;
  setSetting('dl.nightly.day', now.date);
  const candidates: Array<{ key: string; app: Arr; id: number }> = [];
  for (const app of ['radarr', 'sonarr'] as const) {
    if (!isReady(app) || (await blocked(app))) continue;
    try {
      const items = app === 'radarr' ? await missingMovies() : (await missingEpisodes(1, 1000)).items;
      candidates.push(...items.map((i) => ({ key: `${app}:${i.id}`, app, id: i.id })));
    } catch (e) {
      console.warn(`[fehlend] ${app}: ${errMsg(e)}`);
    }
  }
  const searched = new Map(all<{ app: string; media_id: number; at: string }>('SELECT app, media_id, at FROM dl_searched').map((r) => [`${r.app}:${r.media_id}`, r.at]));
  const picked = pickOldest(candidates, searched, s.nightlyCount);
  for (const app of ['radarr', 'sonarr'] as const) {
    const ids = picked.filter((p) => p.app === app).map((p) => p.id);
    if (ids.length > 0) await searchIds(app, ids);
  }
  if (picked.length > 0) audit('automatisch', 'missing.nightly', `${picked.length} Titel`, 'ok');
}

// ---- Sperrliste ----

export async function blocklist(app: Arr) {
  if (!isReady(app)) throw new ActionError(400, `${LABEL[app]} ist nicht eingerichtet`);
  const d = (await api(app, '/api/v3/blocklist', { query: { page: 1, pageSize: 200, sortKey: 'date', sortDirection: 'descending' }, timeoutMs: 30000 })).data;
  return {
    total: Number(d?.totalRecords) || 0,
    items: ((d?.records ?? []) as any[]).map((r) => ({
      id: Number(r.id),
      title: String(r.movie?.title ?? r.series?.title ?? ''),
      release: String(r.sourceTitle ?? ''),
      date: String(r.date ?? ''),
      indexer: String(r.indexer ?? ''),
      message: String(r.message ?? '').slice(0, 300),
    })),
  };
}

export async function unblock(app: Arr, ids: number[]): Promise<void> {
  if (ids.length === 0) throw new ActionError(400, 'Keine Einträge gewählt');
  await api(app, '/api/v3/blocklist/bulk', { method: 'DELETE', body: { ids }, timeoutMs: 30000 });
}

// ---- Verlauf je Titel ----

const EVENTS: Record<string, string> = {
  grabbed: 'Geladen',
  downloadFailed: 'Fehlgeschlagen',
  downloadFolderImported: 'Importiert',
  movieFileImported: 'Importiert',
  seriesFolderImported: 'Importiert',
  movieFileDeleted: 'Datei gelöscht',
  episodeFileDeleted: 'Datei gelöscht',
  movieFileRenamed: 'Umbenannt',
  episodeFileRenamed: 'Umbenannt',
  downloadIgnored: 'Ignoriert',
};

async function records(app: Arr, arrId: number): Promise<any[]> {
  const path = app === 'radarr' ? '/api/v3/history/movie' : '/api/v3/history/series';
  const query: Record<string, string | number | boolean> = app === 'radarr' ? { movieId: arrId } : { seriesId: arrId, includeEpisode: true };
  return ((await api(app, path, { query, timeoutMs: 30000 })).data ?? []) as any[];
}

export async function titleHistory(ref: MediaRef) {
  const { app, id } = arrOf(ref);
  const list = (await records(app, id)).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return {
    total: list.length,
    items: list.slice(0, 100).map((r) => ({
      date: String(r.date ?? ''),
      type: String(r.eventType ?? ''),
      label: EVENTS[String(r.eventType)] ?? String(r.eventType ?? ''),
      episode: code(r.episode),
      release: String(r.sourceTitle ?? ''),
      quality: String(r.quality?.quality?.name ?? ''),
      indexer: String(r.data?.indexer ?? ''),
      message: String(r.data?.message ?? r.data?.reason ?? '').slice(0, 300),
    })),
  };
}

// ---- Datei ersetzen ----

/**
 * Vorhandene Datei verwerfen: Release über den Verlauf als fehlgeschlagen markieren (Radarr/Sonarr sperren es damit),
 * Datei löschen und neu suchen. Der Download zählt nicht als Fehlversuch.
 */
export async function replaceFile(ref: MediaRef, episodeId?: number): Promise<{ blocked: boolean; release: string }> {
  const { app, id } = arrOf(ref);
  let fileId = 0;
  let targets: number[] = [id];
  let history: any[];
  if (app === 'radarr') {
    const m = (await api(app, `/api/v3/movie/${id}`)).data;
    fileId = Number(m?.movieFile?.id) || 0;
    history = await records(app, id);
  } else {
    if (!episodeId) throw new ActionError(400, 'Bitte eine Folge wählen');
    const eps = ((await api(app, '/api/v3/episode', { query: { seriesId: id }, timeoutMs: 60000 })).data ?? []) as any[];
    const ep = eps.find((e) => Number(e.id) === episodeId);
    if (!ep) throw new ActionError(404, 'Folge nicht gefunden');
    fileId = Number(ep.episodeFileId) || 0;
    targets = eps.filter((e) => fileId && Number(e.episodeFileId) === fileId).map((e) => Number(e.id));
    history = (await records(app, id)).filter((r) => Number(r.episodeId) === episodeId);
  }
  if (!fileId) throw new ActionError(400, 'Es gibt keine Datei zum Ersetzen');

  history.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const imported = history.find((r) => IMPORTED.includes(String(r.eventType)));
  const grab = imported?.downloadId ? history.find((r) => r.eventType === 'grabbed' && r.downloadId === imported.downloadId) : undefined;
  if (grab) {
    ignoreDownload(String(grab.downloadId));
    await api(app, `/api/v3/history/failed/${Number(grab.id)}`, { method: 'POST', timeoutMs: 30000 });
  }
  await api(app, `/api/v3/${app === 'radarr' ? 'moviefile' : 'episodefile'}/${fileId}`, { method: 'DELETE', timeoutMs: 60000 });
  if (app === 'radarr') {
    await api(app, '/api/v3/movie/editor', { method: 'PUT', body: { movieIds: targets, monitored: true } });
    run('UPDATE media SET has_file = 0, monitored = 1 WHERE id = ?', ref.id);
  } else {
    await api(app, '/api/v3/episode/monitor', { method: 'PUT', body: { episodeIds: targets, monitored: true } });
  }
  await searchIds(app, targets);
  return { blocked: !!grab, release: String(grab?.sourceTitle ?? '') };
}

// ---- Neu einlesen und umbenennen ----

export async function rescan(ref: MediaRef): Promise<void> {
  const { app, id } = arrOf(ref);
  await command(app, app === 'radarr' ? { name: 'RefreshMovie', movieIds: [id] } : { name: 'RefreshSeries', seriesId: id, seriesIds: [id] });
}

export async function renamePreview(ref: MediaRef) {
  const { app, id } = arrOf(ref);
  const list = ((await api(app, '/api/v3/rename', { query: app === 'radarr' ? { movieId: id } : { seriesId: id }, timeoutMs: 60000 })).data ?? []) as any[];
  return { items: list.map((r) => ({ fileId: Number(r.movieFileId ?? r.episodeFileId), from: String(r.existingPath ?? ''), to: String(r.newPath ?? '') })) };
}

export async function rename(ref: MediaRef, files: number[]): Promise<void> {
  const { app, id } = arrOf(ref);
  const known = new Set((await renamePreview(ref)).items.map((i) => i.fileId));
  const ids = files.filter((f) => known.has(f));
  if (ids.length === 0) throw new ActionError(400, 'Keine Datei zum Umbenennen gewählt');
  await command(app, app === 'radarr' ? { name: 'RenameFiles', movieId: id, files: ids } : { name: 'RenameFiles', seriesId: id, files: ids });
}

// ---- Qualitätsprofil, Ordner, Serienoptionen ----

async function arrTitle(app: Arr, id: number): Promise<any> {
  return (await api(app, `/api/v3/${app === 'radarr' ? 'movie' : 'series'}/${id}`)).data ?? {};
}

export async function titleSettings(ref: MediaRef) {
  const { app, id } = arrOf(ref);
  const [t, profiles, roots] = await Promise.all([
    arrTitle(app, id),
    api(app, '/api/v3/qualityprofile').then((r) => (r.data ?? []) as any[]),
    api(app, '/api/v3/rootfolder').then((r) => (r.data ?? []) as any[]),
  ]);
  return {
    app,
    profileId: Number(t.qualityProfileId) || 0,
    root: String(t.rootFolderPath ?? '').replace(/\/+$/, ''),
    path: String(t.path ?? ''),
    seriesType: app === 'sonarr' ? String(t.seriesType ?? 'standard') : null,
    monitorNewItems: app === 'sonarr' ? t.monitorNewItems !== 'none' : null,
    profiles: profiles.map((p) => ({ id: Number(p.id), name: String(p.name) })),
    roots: roots.map((r) => String(r.path).replace(/\/+$/, '')),
  };
}

export async function saveTitleSettings(ref: MediaRef, v: { profileId?: number; root?: string; moveFiles?: boolean; seriesType?: string; monitorNewItems?: boolean }) {
  const { app, id } = arrOf(ref);
  const cur = await titleSettings(ref);
  const body: Record<string, unknown> = app === 'radarr' ? { movieIds: [id] } : { seriesIds: [id] };
  const changed: string[] = [];
  if (v.profileId !== undefined && v.profileId !== cur.profileId) {
    if (!cur.profiles.some((p) => p.id === v.profileId)) throw new ActionError(400, 'Unbekanntes Qualitätsprofil');
    body.qualityProfileId = v.profileId;
    changed.push('Profil');
  }
  if (v.root !== undefined && v.root !== cur.root) {
    if (!cur.roots.includes(v.root)) throw new ActionError(400, 'Unbekannter Medienordner');
    body.rootFolderPath = v.root;
    body.moveFiles = v.moveFiles !== false;
    changed.push('Ordner');
  }
  if (app === 'sonarr' && v.seriesType !== undefined && v.seriesType !== cur.seriesType) {
    if (!(SERIES_TYPES as readonly string[]).includes(v.seriesType)) throw new ActionError(400, 'Unbekannter Serientyp');
    body.seriesType = v.seriesType;
    changed.push('Serientyp');
  }
  if (app === 'sonarr' && v.monitorNewItems !== undefined && v.monitorNewItems !== cur.monitorNewItems) {
    body.monitorNewItems = v.monitorNewItems ? 'all' : 'none';
    changed.push('Neue Staffeln');
  }
  if (changed.length > 0) await api(app, `/api/v3/${app === 'radarr' ? 'movie' : 'series'}/editor`, { method: 'PUT', body, timeoutMs: 120000 });
  return { changed };
}
