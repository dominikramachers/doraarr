import { api, isReady } from './connectors/index.js';
import { audit } from './audit.js';
import { all, getSetting, setSetting } from './db.js';
import { blockReason, isStuck, onlyIdMessage, queueMessages } from './imports-util.js';
import { errMsg } from './util.js';

/**
 * Hängende Importe: Radarr/Sonarr haben fertig geladen, importieren aber nicht selbst.
 * Von Hand über das Popup oder, wenn eingeschaltet, automatisch bei reiner ID-Zuordnung.
 */
export type ImportApp = 'radarr' | 'sonarr';
const LABEL: Record<ImportApp, string> = { radarr: 'Radarr', sonarr: 'Sonarr' };
export const isImportApp = (v: unknown): v is ImportApp => v === 'radarr' || v === 'sonarr';

export interface Stuck {
  app: ImportApp;
  downloadId: string;
  title: string;
  release: string;
  messages: string[];
  idOnly: boolean;
  records: number;
}

export interface ImportFile {
  path: string;
  name: string;
  size: number;
  quality: string | null;
  languages: string[];
  releaseGroup: string | null;
  targetIds: number[];
  targets: string[];
  existing: boolean;
  rejections: string[];
}

export interface Choice {
  id: number;
  label: string;
  existing: boolean;
}

export interface Preview extends Stuck {
  files: ImportFile[];
  /** Nur Sonarr: alle Folgen der Serie zur Auswahl */
  choices: Choice[];
  /** Erkannter oder gewählter Film bzw. Serie in Radarr/Sonarr; 0 = nicht erkannt */
  titleId: number;
}

interface Group extends Stuck {
  raw: any[];
}

const pad = (n: unknown) => String(Number(n) || 0).padStart(2, '0');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function groups(app: ImportApp): Promise<Group[]> {
  // Auch Downloads ohne erkannten Film bzw. Serie, sonst lassen sie sich nie zuordnen
  const extra: Record<string, boolean> = app === 'radarr' ? { includeMovie: true, includeUnknownMovieItems: true } : { includeSeries: true, includeUnknownSeriesItems: true };
  const recs = ((await api(app, '/api/v3/queue', { query: { page: 1, pageSize: 500, ...extra }, timeoutMs: 30000 })).data?.records ?? []) as any[];
  const by = new Map<string, any[]>();
  for (const r of recs) {
    if (!r.downloadId || !isStuck(r)) continue;
    const list = by.get(String(r.downloadId));
    if (list) list.push(r);
    else by.set(String(r.downloadId), [r]);
  }
  return [...by.entries()].map(([downloadId, raw]) => {
    const r = raw[0];
    const movie = r.movie?.title ? `${r.movie.title}${r.movie.year ? ` (${r.movie.year})` : ''}` : '';
    return {
      app,
      downloadId,
      title: (app === 'radarr' ? movie : String(r.series?.title ?? '')) || String(r.title ?? ''),
      release: String(r.title ?? ''),
      messages: [...new Set(raw.flatMap(queueMessages))].slice(0, 6),
      idOnly: onlyIdMessage(raw),
      records: raw.length,
      raw,
    };
  });
}

const strip = ({ raw: _raw, ...g }: Group): Stuck => g;

export async function listStuck(): Promise<Stuck[]> {
  const out: Stuck[] = [];
  for (const app of ['radarr', 'sonarr'] as const) {
    if (!isReady(app)) continue;
    try {
      out.push(...(await groups(app)).map(strip));
    } catch (e) {
      console.warn(`[import] ${app}: ${errMsg(e)}`);
    }
  }
  return out;
}

export async function stuckSummary(): Promise<{ downloads: number; records: number }> {
  const list = await listStuck();
  return { downloads: list.length, records: list.reduce((a, s) => a + s.records, 0) };
}

/** Filme bzw. Serien zur Auswahl, wenn die Zuordnung nicht stimmt (aus dem Katalog). */
export function importTargets(app: ImportApp): Array<{ id: number; label: string }> {
  const col = app === 'radarr' ? 'radarr_id' : 'sonarr_id';
  return all<{ id: number; title: string; year: number | null }>(`SELECT ${col} AS id, title, year FROM media WHERE ${col} IS NOT NULL ORDER BY title COLLATE NOCASE`).map((m) => ({
    id: m.id,
    label: m.year ? `${m.title} (${m.year})` : m.title,
  }));
}

async function load(app: ImportApp, downloadId: string, chosen = 0): Promise<{ view: Preview; raw: Map<string, any>; seriesId: number }> {
  const g = (await groups(app)).find((x) => x.downloadId === downloadId);
  if (!g) throw new Error('Dieser Download wartet nicht mehr auf einen Import');
  const found = ((await api(app, '/api/v3/manualimport', { query: { downloadId, filterExistingFiles: false }, timeoutMs: 90000 })).data ?? []) as any[];
  const first = g.raw[0];
  const seriesId = app === 'sonarr' ? chosen || Number(first.seriesId ?? found[0]?.series?.id) || 0 : 0;
  let titleId = seriesId;

  let choices: Choice[] = [];
  if (seriesId) {
    const eps = ((await api(app, '/api/v3/episode', { query: { seriesId }, timeoutMs: 30000 })).data ?? []) as any[];
    choices = eps
      .sort((a, b) => a.seasonNumber - b.seasonNumber || a.episodeNumber - b.episodeNumber)
      .map((e) => ({ id: Number(e.id), label: `S${pad(e.seasonNumber)}E${pad(e.episodeNumber)}${e.title ? ' · ' + e.title : ''}`, existing: !!e.hasFile }));
  }
  const movies = new Map<number, { label: string; existing: boolean }>();
  const movie = async (id: number) => {
    let m = movies.get(id);
    if (!m) {
      const d = (await api(app, `/api/v3/movie/${id}`)).data;
      m = { label: `${d?.title ?? ''}${d?.year ? ` (${d.year})` : ''}`, existing: !!d?.hasFile };
      movies.set(id, m);
    }
    return m;
  };

  const raw = new Map<string, any>();
  const files: ImportFile[] = [];
  for (const f of found) {
    const path = String(f.path ?? '');
    if (!path) continue;
    raw.set(path, f);
    let targetIds: number[] = [];
    let targets: string[] = [];
    let existing = false;
    if (app === 'sonarr') {
      // Folgen einer anderen Serie zählen als nicht erkannt
      const hits = Number(f.series?.id) === seriesId ? choices.filter((c) => ((f.episodes ?? []) as any[]).some((e) => Number(e.id) === c.id)) : [];
      targetIds = hits.map((c) => c.id);
      targets = hits.map((c) => c.label);
      existing = hits.some((c) => c.existing);
    } else {
      const id = chosen || Number(f.movie?.id ?? first.movieId) || 0;
      if (id) {
        const m = await movie(id);
        titleId = id;
        targetIds = [id];
        targets = [m.label];
        existing = m.existing;
      }
    }
    files.push({
      path,
      name: path.split('/').pop() ?? path,
      size: Number(f.size) || 0,
      quality: f.quality?.quality?.name ? String(f.quality.quality.name) : null,
      languages: ((f.languages ?? []) as any[]).map((l) => String(l?.name ?? '')).filter(Boolean),
      releaseGroup: f.releaseGroup ? String(f.releaseGroup) : null,
      targetIds,
      targets,
      existing,
      rejections: ((f.rejections ?? []) as any[]).map((x) => String(x?.reason ?? x)),
    });
  }
  return { view: { ...strip(g), files, choices, titleId }, raw, seriesId };
}

export async function preview(app: ImportApp, downloadId: string, chosen = 0): Promise<Preview> {
  return (await load(app, downloadId, chosen)).view;
}

async function waitFor(app: ImportApp, id: number): Promise<'completed' | 'failed' | 'running'> {
  for (let i = 0; i < 20; i++) {
    await sleep(1000);
    const s = String((await api(app, `/api/v3/command/${id}`)).data?.status ?? '');
    if (s === 'completed') return 'completed';
    if (['failed', 'aborted', 'cancelled', 'orphaned'].includes(s)) return 'failed';
  }
  return 'running';
}

async function historyOf(app: ImportApp, downloadId: string): Promise<any[]> {
  const recs = ((await api(app, '/api/v3/history', { query: { page: 1, pageSize: 200, downloadId }, timeoutMs: 30000 })).data?.records ?? []) as any[];
  return recs.filter((r) => String(r.downloadId) === downloadId);
}

const mediaIdOf = (app: ImportApp, r: any): number => Number(app === 'radarr' ? r.movieId : r.episodeId) || 0;

export interface Selection {
  path: string;
  episodeIds?: number[];
}

const busy = new Set<string>();

export async function importFiles(app: ImportApp, downloadId: string, selection: Selection[], actor: string | undefined, action = 'import.manual', chosen = 0): Promise<{ done: boolean; message: string }> {
  const key = `${app}:${downloadId}`;
  if (busy.has(key)) throw new Error('Für diesen Download läuft schon ein Import');
  busy.add(key);
  try {
    const { view, raw, seriesId } = await load(app, downloadId, chosen);
    if (selection.length === 0) throw new Error('Keine Datei gewählt');
    const used = new Set<number>();
    const hadFile = new Set<number>();
    const files = selection.map((sel) => {
      const f = view.files.find((x) => x.path === sel.path);
      const src = raw.get(sel.path);
      if (!f || !src) throw new Error('Die Datei gehört nicht (mehr) zu diesem Download');
      const ids = app === 'sonarr' && sel.episodeIds?.length ? sel.episodeIds.filter((id) => view.choices.some((c) => c.id === id)) : f.targetIds;
      if (ids.length === 0) throw new Error(`${f.name}: keine ${app === 'sonarr' ? 'Folge' : 'Zuordnung'} gewählt`);
      for (const id of ids) {
        if (used.has(id)) throw new Error('Zwei Dateien haben dasselbe Ziel');
        used.add(id);
        if (app === 'sonarr' ? view.choices.find((c) => c.id === id)?.existing : f.existing) hadFile.add(id);
      }
      const base = { path: f.path, folderName: src.folderName, quality: src.quality, languages: src.languages, releaseGroup: src.releaseGroup, indexerFlags: src.indexerFlags ?? 0, downloadId };
      return app === 'sonarr' ? { ...base, seriesId, episodeIds: ids, releaseType: src.releaseType } : { ...base, movieId: ids[0] };
    });

    const started = Date.now() - 5000;
    const cmd = (await api(app, '/api/v3/command', { method: 'POST', body: { name: 'ManualImport', files, importMode: 'auto' }, timeoutMs: 30000 })).data;
    const status = await waitFor(app, Number(cmd?.id));
    const detail = { dateien: selection.map((s) => s.path.split('/').pop()) };
    if (status === 'running') {
      audit(actor, action, view.title, 'ok', { ...detail, stand: 'läuft noch' });
      return { done: false, message: `Import läuft noch in ${LABEL[app]}` };
    }
    // „completed“ heißt nicht, dass jede Datei übernommen wurde: im Verlauf nachsehen
    let done = false;
    if (status === 'completed') {
      const imported = (await historyOf(app, downloadId)).filter((r) => r.eventType === 'downloadFolderImported' && Date.parse(r.date) >= started);
      done = true;
      for (const id of used) {
        if (imported.some((r) => mediaIdOf(app, r) === id)) continue;
        const now = (await api(app, `/api/v3/${app === 'radarr' ? 'movie' : 'episode'}/${id}`)).data;
        if (hadFile.has(id) || !now?.hasFile) done = false;
      }
    }
    audit(actor, action, view.title, done ? 'ok' : 'fehler', detail);
    if (!done) throw new Error(`${LABEL[app]} hat nicht alles importiert. Bitte dort unter Activity nachsehen.`);
    return { done: true, message: `${view.title}: importiert` };
  } finally {
    busy.delete(key);
  }
}

// ---- Automatischer Import ----

export const autoEnabled = (): boolean => getSetting('import.auto', '0') === '1';
export const setAuto = (on: boolean): void => setSetting('import.auto', on ? '1' : '0');

/** Unklare Fälle nicht jede Minute neu durchsuchen. */
const later = new Map<string, number>();

function tried(): string[] {
  try {
    return JSON.parse(getSetting('import.tried', '[]')) as string[];
  } catch {
    return [];
  }
}

export async function autoImport(app: ImportApp): Promise<void> {
  if (!autoEnabled()) return;
  for (const g of await groups(app)) {
    const key = `${app}:${g.downloadId}`;
    if (!g.idOnly || tried().includes(key) || (later.get(key) ?? 0) > Date.now()) continue;
    try {
      const view = await preview(app, g.downloadId);
      // „Gestartet für“: die Grab-Einträge dieses Downloads
      const expected = (await historyOf(app, g.downloadId)).filter((r) => r.eventType === 'grabbed').map((r) => mediaIdOf(app, r));
      if (blockReason({ idOnly: view.idOnly, expected, files: view.files })) {
        later.set(key, Date.now() + 15 * 60_000);
        continue;
      }
      // Nur ein Versuch je Download: Klappt er nicht, bleibt er unter „Handlungsbedarf“
      setSetting('import.tried', JSON.stringify([...tried().slice(-199), key]));
      await importFiles(app, g.downloadId, view.files.map((f) => ({ path: f.path })), 'automatisch', 'import.auto');
    } catch (e) {
      later.set(key, Date.now() + 15 * 60_000);
      console.warn(`[import] ${g.title}: ${errMsg(e)}`);
    }
  }
}
