import { api, isReady } from './connectors/index.js';
import { HttpError } from './connectors/http.js';
import { audit } from './audit.js';
import { autoImport } from './imports.js';
import { all, get, getSetting, run, setSetting } from './db.js';
import { byMedia, failuresSince, finished, importedAfter, type Ev } from './downloads-util.js';
import { errMsg, nowIso } from './util.js';

/**
 * Grenze für fehlgeschlagene Downloads. Managarr übernimmt das erneute Suchen von Radarr/Sonarr
 * und gibt nach MAX Versuchen auf: Titel nicht mehr überwachen und als Fall auflisten.
 * Ein Fall ist „stopped“ oder „retrying“ (beides offen) bzw. „dismissed“.
 */
export const MAX = 3;
type App = 'radarr' | 'sonarr';
const LABEL: Record<App, string> = { radarr: 'Radarr', sonarr: 'Sonarr' };

interface Case {
  id: string;
  app: App;
  media_id: number;
  title: string;
  state: 'stopped' | 'retrying' | 'dismissed';
  attempts: number;
  details: string;
  stopped_at: string;
  reset_at: string;
}

const pad = (n: unknown) => String(Number(n) || 0).padStart(2, '0');

function toEvent(app: App, r: any): Ev | null {
  const mediaId = Number(app === 'radarr' ? r.movieId : r.episodeId);
  if (!mediaId) return null;
  const movie = r.movie?.title ? `${r.movie.title}${r.movie.year ? ` (${r.movie.year})` : ''}` : '';
  const show = String(r.series?.title ?? '');
  const ep = r.episode ? `S${pad(r.episode.seasonNumber)}E${pad(r.episode.episodeNumber)}` : '';
  const release = String(r.sourceTitle ?? '');
  return {
    date: String(r.date ?? ''),
    type: String(r.eventType ?? ''),
    mediaId,
    seriesId: r.seriesId ?? null,
    title: app === 'radarr' ? movie || release : [show, ep].filter(Boolean).join(' · ') || release,
    group: app === 'radarr' ? movie || release : show || release,
    downloadId: String(r.downloadId ?? ''),
    release,
    message: String(r.data?.message ?? '').slice(0, 300),
    indexer: String(r.data?.indexer ?? ''),
    quality: String(r.quality?.quality?.name ?? ''),
  };
}

const histCache = new Map<App, { at: number; data: Ev[] }>();

async function history(app: App, maxAge = 20_000): Promise<Ev[]> {
  const hit = histCache.get(app);
  if (hit && Date.now() - hit.at < maxAge) return hit.data;
  const extra = app === 'radarr' ? { includeMovie: true } : { includeSeries: true, includeEpisode: true };
  const recs = ((await api(app, '/api/v3/history', { query: { page: 1, pageSize: 1000, sortKey: 'date', sortDirection: 'descending', ...extra }, timeoutMs: 30000 })).data?.records ?? []) as any[];
  const data = recs.map((r) => toEvent(app, r)).filter((e): e is Ev => e !== null);
  histCache.set(app, { at: Date.now(), data });
  return data;
}

/** null = Titel gibt es in Radarr/Sonarr nicht mehr. */
async function media(app: App, id: number): Promise<{ monitored: boolean; hasFile: boolean } | null> {
  try {
    const d = (await api(app, `/api/v3/${app === 'radarr' ? 'movie' : 'episode'}/${id}`)).data;
    return { monitored: !!d?.monitored, hasFile: !!d?.hasFile };
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) return null;
    throw e;
  }
}

async function monitor(app: App, ids: number[], monitored: boolean): Promise<void> {
  if (app === 'radarr') await api(app, '/api/v3/movie/editor', { method: 'PUT', body: { movieIds: ids, monitored } });
  else await api(app, '/api/v3/episode/monitor', { method: 'PUT', body: { episodeIds: ids, monitored } });
}

async function search(app: App, ids: number[]): Promise<void> {
  await api(app, '/api/v3/command', { method: 'POST', body: app === 'radarr' ? { name: 'MoviesSearch', movieIds: ids } : { name: 'EpisodeSearch', episodeIds: ids } });
}

const checked = new Map<App, number>();

/** Radarr/Sonarr würden sonst selbst sofort neu suchen und die Grenze umgehen. */
async function takeOverRedownload(app: App): Promise<void> {
  if (Date.now() - (checked.get(app) ?? 0) < 3600_000) return;
  const c = (await api(app, '/api/v3/config/downloadclient')).data;
  if (c?.autoRedownloadFailed || c?.autoRedownloadFailedFromInteractiveSearch) {
    await api(app, `/api/v3/config/downloadclient/${c.id}`, { method: 'PUT', body: { ...c, autoRedownloadFailed: false, autoRedownloadFailedFromInteractiveSearch: false } });
    audit('automatisch', 'download.redownload', LABEL[app], 'ok');
  }
  checked.set(app, Date.now());
}

function save(c: Case): void {
  run(
    'INSERT INTO dl_cases(id, app, media_id, title, state, attempts, details, stopped_at, reset_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?) ' +
      'ON CONFLICT(id) DO UPDATE SET title = excluded.title, state = excluded.state, attempts = excluded.attempts, details = excluded.details, stopped_at = excluded.stopped_at, reset_at = excluded.reset_at',
    c.id, c.app, c.media_id, c.title, c.state, c.attempts, c.details, c.stopped_at, c.reset_at,
  );
}

const details = (list: Ev[]) => JSON.stringify(list.slice(-6).map((e) => ({ release: e.release, date: e.date, message: e.message, indexer: e.indexer, quality: e.quality })));

async function check(app: App): Promise<void> {
  await takeOverRedownload(app);
  const events = byMedia(await history(app, 0));
  const key = `dl.seen.${app}`;
  const seen = getSetting(key, '');
  let newest = seen;
  const cases = new Map(all<Case>('SELECT * FROM dl_cases WHERE app = ?', app).map((c) => [c.media_id, c]));
  const again: number[] = [];

  // Offene Fälle: erledigt, gelöscht oder von Hand wieder überwacht?
  for (const c of cases.values()) {
    if (c.state === 'dismissed') continue;
    const m = await media(app, c.media_id);
    if (!m || m.hasFile || importedAfter(events.get(c.media_id) ?? [], c.stopped_at)) {
      run('DELETE FROM dl_cases WHERE id = ?', c.id);
      cases.delete(c.media_id);
    } else if (c.state === 'stopped' && m.monitored) {
      save(Object.assign(c, { state: 'retrying' as const, reset_at: nowIso() }));
    } else if (c.state === 'retrying' && !m.monitored) {
      save(Object.assign(c, { state: 'dismissed' as const, reset_at: nowIso() }));
    }
  }

  for (const [id, list] of events) {
    const c = cases.get(id);
    if (c?.state === 'stopped') continue;
    const fails = failuresSince(list, c?.reset_at ?? '');
    const last = fails.at(-1);
    if (!last) continue;
    if (last.date > newest) newest = last.date;
    const fresh = seen !== '' && last.date > seen;
    if (fails.length < MAX && !fresh) continue;
    const m = await media(app, id);
    if (!m || m.hasFile || !m.monitored) continue;
    if (fails.length >= MAX) {
      await monitor(app, [id], false);
      save({ id: `${app}:${id}`, app, media_id: id, title: last.title, state: 'stopped', attempts: fails.length, details: details(fails), stopped_at: nowIso(), reset_at: c?.reset_at ?? '' });
      audit('automatisch', 'download.stop', last.title, 'ok', { versuche: fails.length });
    } else {
      again.push(id);
    }
  }
  if (again.length > 0) await search(app, again);
  setSetting(key, newest || nowIso());
}

let running = false;

export function startDownloadWatch(): void {
  const tick = async () => {
    if (running) return;
    running = true;
    for (const app of ['radarr', 'sonarr'] as const) {
      if (!isReady(app)) continue;
      try {
        await check(app);
      } catch (e) {
        console.warn(`[downloads] ${app}: ${errMsg(e)}`);
      }
      try {
        await autoImport(app);
      } catch (e) {
        console.warn(`[import] ${app}: ${errMsg(e)}`);
      }
    }
    running = false;
  };
  setTimeout(() => void tick(), 45_000);
  setInterval(() => void tick(), 60_000);
}

/** Offene Fälle für Oberfläche und Monitoring. */
export function openCases() {
  return all<Case>("SELECT * FROM dl_cases WHERE state IN ('stopped','retrying') ORDER BY stopped_at DESC").map((c) => ({
    id: c.id,
    app: LABEL[c.app],
    title: c.title,
    state: c.state,
    attempts: c.attempts,
    stoppedAt: c.stopped_at,
    message: (JSON.parse(c.details) as Array<{ message: string }>).at(-1)?.message ?? '',
    releases: JSON.parse(c.details) as unknown[],
  }));
}

/** Je Titel ein Eintrag; Folgen eines Staffelpakets stehen zusammen. */
export async function recent() {
  const out: Array<{ app: string; title: string; ok: boolean; again: boolean; attempts: number; date: string; quality: string; message: string; count: number; downloadId: string }> = [];
  for (const app of ['radarr', 'sonarr'] as const) {
    if (!isReady(app)) continue;
    let events: Ev[];
    try {
      events = await history(app);
    } catch {
      continue;
    }
    const packs = new Map<string, (typeof out)[number]>();
    for (const d of finished(events)) {
      const k = d.downloadId ? `${d.downloadId}:${d.ok}` : `m${d.mediaId}`;
      const p = packs.get(k);
      if (p) {
        p.count++;
        p.title = `${d.group} · ${p.count} Folgen`;
        p.attempts = Math.max(p.attempts, d.attempts);
        continue;
      }
      const row = { app: LABEL[app], title: d.title, ok: d.ok, again: d.again, attempts: d.attempts, date: d.date, quality: d.quality, message: d.message, count: 1, downloadId: d.downloadId };
      packs.set(k, row);
      out.push(row);
    }
  }
  return out.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 25);
}

function find(id: string): Case {
  const c = get<Case>('SELECT * FROM dl_cases WHERE id = ?', id);
  if (!c) throw new Error('Eintrag nicht gefunden');
  return c;
}

export async function retryCase(id: string, actor: string | undefined): Promise<void> {
  const c = find(id);
  await monitor(c.app, [c.media_id], true);
  save({ ...c, state: 'retrying', reset_at: nowIso() });
  await search(c.app, [c.media_id]);
  audit(actor, 'download.retry', c.title, 'ok');
}

export async function dismissCase(id: string, actor: string | undefined): Promise<void> {
  const c = find(id);
  await monitor(c.app, [c.media_id], false);
  save({ ...c, state: 'dismissed', reset_at: nowIso() });
  audit(actor, 'download.dismiss', c.title, 'ok');
}
