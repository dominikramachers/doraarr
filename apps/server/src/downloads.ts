import { api, isReady } from './connectors/index.js';
import { HttpError } from './connectors/http.js';
import { audit } from './audit.js';
import { autoImport } from './imports.js';
import { all, get, getSetting, run, setSetting } from './db.js';
import { dlSettings, ignoredDownloads, spendBudget, titleLimit, type ArrApp } from './dlsettings.js';
import { FAILED, IMPORTED, byMedia, failuresSince, finished, importedAfter, type Ev } from './downloads-util.js';
import { guardState } from './indexers.js';
import { nightlySearch } from './library.js';
import { attemptsByDownload, limitFor, planSearch, type DlSettings } from './limits-util.js';
import { applySpeedPlan } from './sab.js';
import { errMsg, nowIso } from './util.js';

/**
 * Grenze für fehlgeschlagene Downloads. Managarr übernimmt das erneute Suchen von Radarr/Sonarr
 * und gibt nach der eingestellten Zahl von Versuchen auf: Titel nicht mehr überwachen und als Fall auflisten.
 * Ein Fall ist „stopped“ oder „retrying“ (beides offen) bzw. „dismissed“.
 */
type App = ArrApp;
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
  const type = String(r.eventType ?? '');
  if (type !== 'grabbed' && type !== FAILED && !IMPORTED.includes(type)) return null;
  const mediaId = Number(app === 'radarr' ? r.movieId : r.episodeId);
  if (!mediaId) return null;
  const movie = r.movie?.title ? `${r.movie.title}${r.movie.year ? ` (${r.movie.year})` : ''}` : '';
  const show = String(r.series?.title ?? '');
  const ep = r.episode ? `S${pad(r.episode.seasonNumber)}E${pad(r.episode.episodeNumber)}` : '';
  const release = String(r.sourceTitle ?? '');
  return {
    date: String(r.date ?? ''),
    type,
    mediaId,
    seriesId: r.seriesId ?? null,
    ...(r.episode ? { season: Number(r.episode.seasonNumber) || 0 } : {}),
    title: app === 'radarr' ? movie || release : [show, ep].filter(Boolean).join(' · ') || release,
    group: app === 'radarr' ? movie || release : show || release,
    downloadId: String(r.downloadId ?? ''),
    release,
    message: String(r.data?.message ?? '').slice(0, 300),
    indexer: String(r.data?.indexer ?? ''),
    quality: String(r.quality?.quality?.name ?? ''),
  };
}

interface HistCache {
  at: number;
  fullAt: number;
  maxId: number;
  events: Map<number, Ev>;
}
const histCache = new Map<App, HistCache>();
const loading = new Map<App, Promise<Ev[]>>();

/** Die ganze Historie seitenweise, danach nur die neuen Einträge. Alle 6 Stunden wieder vollständig. */
async function load(app: App): Promise<Ev[]> {
  const hit = histCache.get(app);
  const full = !hit || Date.now() - hit.fullAt > 6 * 3600_000;
  const events = new Map<number, Ev>(full ? [] : hit.events);
  const pageSize = full ? 1000 : 200;
  const known = full ? 0 : hit.maxId;
  let maxId = known;
  const extra = app === 'radarr' ? { includeMovie: true } : { includeSeries: true, includeEpisode: true };
  for (let page = 1; page <= 40; page++) {
    const recs = ((await api(app, '/api/v3/history', { query: { page, pageSize, sortKey: 'date', sortDirection: 'descending', ...extra }, timeoutMs: 60000 })).data?.records ?? []) as any[];
    let reached = false;
    for (const r of recs) {
      const id = Number(r.id);
      if (id <= known) reached = true;
      if (id > maxId) maxId = id;
      const e = toEvent(app, r);
      if (e) events.set(id, e);
    }
    if (reached || recs.length < pageSize) break;
  }
  histCache.set(app, { at: Date.now(), fullAt: full ? Date.now() : hit.fullAt, maxId, events });
  return [...events.values()];
}

async function history(app: App, maxAge = 20_000): Promise<Ev[]> {
  const hit = histCache.get(app);
  let data: Ev[];
  if (hit && Date.now() - hit.at < maxAge) data = [...hit.events.values()];
  else {
    let p = loading.get(app);
    if (!p) {
      p = load(app).finally(() => loading.delete(app));
      loading.set(app, p);
    }
    data = await p;
  }
  const skip = ignoredDownloads();
  return skip.size === 0 ? data : data.filter((e) => e.type !== FAILED || !skip.has(e.downloadId));
}

const limitOf = (app: App, e: Ev, s: DlSettings): number =>
  limitFor(titleLimit(app, app === 'radarr' ? e.mediaId : Number(e.seriesId)), app === 'radarr' ? s.maxMovie : s.maxEpisode);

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

async function command(app: App, body: Record<string, unknown>): Promise<void> {
  await api(app, '/api/v3/command', { method: 'POST', body });
}

const search = (app: App, ids: number[]) => command(app, app === 'radarr' ? { name: 'MoviesSearch', movieIds: ids } : { name: 'EpisodeSearch', episodeIds: ids });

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

const details = (list: Ev[]) => JSON.stringify(list.slice(-15).map((e) => ({ release: e.release, date: e.date, message: e.message, indexer: e.indexer, quality: e.quality })));

/** Fällige Wiederholungen suchen. Was wegen Tagesbremse oder gesperrter Indexer nicht geht, bleibt vorgemerkt. */
async function drain(app: App, pending: Set<number>, events: Ev[], s: DlSettings): Promise<void> {
  if (pending.size === 0) return;
  if ((await guardState(app).catch(() => null))?.allBlocked) return;
  const due: number[] = [];
  for (const id of pending) {
    const m = await media(app, id);
    if (!m || m.hasFile || !m.monitored) pending.delete(id);
    else due.push(id);
    if (due.length >= 50) break;
  }
  const plan = app === 'sonarr' ? planSearch(due, events, s.maxPack) : { single: due, seasons: [] };
  for (const z of plan.seasons) {
    if (spendBudget(1) === 0) return;
    await command(app, { name: 'SeasonSearch', seriesId: z.seriesId, seasonNumber: z.season });
    for (const id of z.ids) pending.delete(id);
  }
  const ids = plan.single.slice(0, spendBudget(plan.single.length));
  if (ids.length === 0) return;
  await search(app, ids);
  for (const id of ids) pending.delete(id);
}

async function check(app: App): Promise<void> {
  await takeOverRedownload(app);
  const s = dlSettings();
  const all_ = await history(app, 0);
  const events = byMedia(all_);
  const key = `dl.seen.${app}`;
  const seen = getSetting(key, '');
  let newest = seen;
  const cases = new Map(all<Case>('SELECT * FROM dl_cases WHERE app = ?', app).map((c) => [c.media_id, c]));
  const pendingKey = `dl.pending.${app}`;
  const pending = new Set<number>(JSON.parse(getSetting(pendingKey, '[]')) as number[]);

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
    // Nur auf neue Fehlschläge reagieren, die alte Historie ändert nichts
    if (seen === '' || last.date <= seen) continue;
    if (fails.length < limitOf(app, last, s)) {
      pending.add(id);
      continue;
    }
    pending.delete(id);
    const m = await media(app, id);
    if (!m || m.hasFile || !m.monitored) continue;
    await monitor(app, [id], false);
    save({ id: `${app}:${id}`, app, media_id: id, title: last.title, state: 'stopped', attempts: fails.length, details: details(fails), stopped_at: nowIso(), reset_at: c?.reset_at ?? '' });
    audit('automatisch', 'download.stop', last.title, 'ok', { versuche: fails.length });
  }
  setSetting(key, newest || nowIso());
  try {
    await drain(app, pending, all_, s);
  } finally {
    setSetting(pendingKey, JSON.stringify([...pending].slice(-500)));
  }
}

let lastRetry = 0;

/** Aufgegebene Titel nach einiger Zeit von selbst noch einmal versuchen. */
async function retryStopped(): Promise<void> {
  const days = dlSettings().retryAfterDays;
  if (days === 0 || Date.now() - lastRetry < 3600_000) return;
  lastRetry = Date.now();
  const before = new Date(Date.now() - days * 86400_000).toISOString();
  for (const c of all<Case>("SELECT * FROM dl_cases WHERE state = 'stopped' AND stopped_at < ? ORDER BY stopped_at LIMIT 10", before)) {
    if (!isReady(c.app) || (await guardState(c.app).catch(() => null))?.allBlocked) continue;
    if (spendBudget(1) === 0) return;
    try {
      await retryCase(c.id, 'automatisch');
    } catch (e) {
      console.warn(`[downloads] ${c.title}: ${errMsg(e)}`);
    }
  }
}

let running = false;

export function startDownloadWatch(): void {
  const step = async (label: string, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (e) {
      console.warn(`[${label}] ${errMsg(e)}`);
    }
  };
  const tick = async () => {
    if (running) return;
    running = true;
    for (const app of ['radarr', 'sonarr'] as const) {
      if (!isReady(app)) continue;
      await step(`downloads ${app}`, () => check(app));
      await step(`import ${app}`, () => autoImport(app));
    }
    await step('erneut', retryStopped);
    await step('tempo', () => applySpeedPlan());
    await step('fehlend', nightlySearch);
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

/** Je laufendem Download: „Versuch x von y“. */
export async function attempts(): Promise<Record<string, { attempt: number; max: number }>> {
  const out: Record<string, { attempt: number; max: number }> = {};
  const s = dlSettings();
  for (const app of ['radarr', 'sonarr'] as const) {
    if (!isReady(app)) continue;
    try {
      const resets = new Map(all<Case>('SELECT * FROM dl_cases WHERE app = ?', app).map((c) => [c.media_id, c.reset_at]));
      Object.assign(out, attemptsByDownload(byMedia(await history(app)), (e) => limitOf(app, e, s), (id) => resets.get(id) ?? ''));
    } catch {
      /* Dienst gerade nicht erreichbar */
    }
  }
  return out;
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
