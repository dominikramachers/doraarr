import { api, isReady } from './connectors/index.js';
import { applyLive } from './sabstate.js';

/**
 * Warteschlange von Radarr und Sonarr mit allen Einzelheiten.
 * Serien: Serie → Staffel → Download (ein Staffelpaket ist ein Download mit vielen Folgen).
 * Feldnamen laut API-Beschreibung von Radarr 7 und Sonarr 4 (die Queues waren bei der Prüfung leer).
 */

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const isProblem = (r: any): boolean =>
  r.trackedDownloadStatus === 'error' || r.trackedDownloadStatus === 'warning' || r.status === 'failed' || r.status === 'warning';

function messages(r: any): string[] {
  const out: string[] = [];
  if (r.errorMessage) out.push(String(r.errorMessage).slice(0, 400));
  for (const m of (r.statusMessages ?? []) as any[]) {
    const title = m?.title ? String(m.title) : '';
    const body = ((m?.messages ?? []) as unknown[]).map(String).join(' · ');
    const line = [title, body].filter(Boolean).join(': ').slice(0, 400);
    if (line) out.push(line);
  }
  return [...new Set(out)].slice(0, 6);
}

function download(r: any) {
  const size = num(r.size);
  const left = num(r.sizeleft);
  return {
    downloadId: String(r.downloadId ?? 'q' + r.id),
    release: String(r.title ?? ''),
    status: String(r.status ?? ''),
    state: String(r.trackedDownloadState ?? ''),
    problem: isProblem(r),
    size,
    sizeLeft: left,
    percent: size > 0 ? Math.round(((size - left) / size) * 100) : 0,
    timeLeft: r.timeleft ? String(r.timeleft) : null,
    eta: (r.estimatedCompletionTime as string | undefined) ?? null,
    added: (r.added as string | undefined) ?? null,
    indexer: r.indexer ? String(r.indexer) : null,
    client: r.downloadClient ? String(r.downloadClient) : null,
    protocol: r.protocol ? String(r.protocol) : null,
    quality: r.quality?.quality?.name ? String(r.quality.quality.name) : null,
    languages: ((r.languages ?? []) as any[]).map((l) => String(l?.name ?? '')).filter(Boolean),
    score: num(r.customFormatScore),
    messages: messages(r),
  };
}

async function radarr() {
  const recs = await applyLive('radarr', ((await api('radarr', '/api/v3/queue', { query: { page: 1, pageSize: 200, includeMovie: true }, timeoutMs: 30000 })).data?.records ?? []) as any[]);
  return {
    total: recs.length,
    problems: recs.filter(isProblem).length,
    items: recs.map((r) => ({
      ...download(r),
      queueIds: [num(r.id)],
      title: r.movie?.title ? `${r.movie.title}${r.movie.year ? ' (' + r.movie.year + ')' : ''}` : String(r.title ?? ''),
    })),
  };
}

type Dl = ReturnType<typeof download> & {
  queueIds: number[];
  episodes: Array<{ queueId: number; episodeId: number | null; season: number; number: number | null; title: string }>;
};

async function sonarr() {
  const recs = await applyLive('sonarr', ((await api('sonarr', '/api/v3/queue', { query: { page: 1, pageSize: 500, includeSeries: true, includeEpisode: true }, timeoutMs: 30000 })).data?.records ?? []) as any[]);
  const groups = new Map<string, { seriesId: number | null; title: string; seasons: Map<number, Map<string, Dl>> }>();
  for (const r of recs) {
    const key = String(r.seriesId ?? r.series?.id ?? r.title ?? r.id);
    let g = groups.get(key);
    if (!g) {
      g = { seriesId: r.seriesId ?? null, title: String(r.series?.title ?? r.title ?? '?'), seasons: new Map() };
      groups.set(key, g);
    }
    const season = num(r.seasonNumber ?? r.episode?.seasonNumber);
    let sm = g.seasons.get(season);
    if (!sm) {
      sm = new Map();
      g.seasons.set(season, sm);
    }
    const base = download(r);
    let d = sm.get(base.downloadId);
    if (!d) {
      d = { ...base, queueIds: [], episodes: [] };
      sm.set(base.downloadId, d);
    }
    d.queueIds.push(num(r.id));
    if (base.problem) d.problem = true;
    d.episodes.push({
      queueId: num(r.id),
      episodeId: r.episodeId ? num(r.episodeId) : null,
      season,
      number: r.episode?.episodeNumber !== undefined ? num(r.episode.episodeNumber) : null,
      title: r.episode?.title ? String(r.episode.title) : '',
    });
  }
  const series = [...groups.values()]
    .map((g) => {
      const seen = new Set<string>();
      let size = 0;
      let left = 0;
      let problems = 0;
      const seasons = [...g.seasons.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([number, sm]) => {
          const downloads = [...sm.values()].map((d) => ({ ...d, episodes: d.episodes.sort((a, b) => (a.number ?? 0) - (b.number ?? 0)) }));
          let sSize = 0;
          let sLeft = 0;
          let sProblems = 0;
          for (const d of downloads) {
            sSize += d.size;
            sLeft += d.sizeLeft;
            if (d.problem) sProblems++;
            if (!seen.has(d.downloadId)) {
              seen.add(d.downloadId);
              size += d.size;
              left += d.sizeLeft;
              if (d.problem) problems++;
            }
          }
          return { number, size: sSize, sizeLeft: sLeft, percent: sSize > 0 ? Math.round(((sSize - sLeft) / sSize) * 100) : 0, problems: sProblems, downloads };
        });
      return { seriesId: g.seriesId, title: g.title, size, sizeLeft: left, percent: size > 0 ? Math.round(((size - left) / size) * 100) : 0, problems, seasons };
    })
    .sort((a, b) => a.title.localeCompare(b.title, 'de'));
  return { total: recs.length, problems: recs.filter(isProblem).length, series };
}

async function safe<T>(fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch {
    return null;
  }
}

let cache: { at: number; data: unknown } | null = null;

export async function getQueue(): Promise<unknown> {
  if (cache && Date.now() - cache.at < 4000) return cache.data;
  const [rad, son] = await Promise.all([isReady('radarr') ? safe(radarr) : null, isReady('sonarr') ? safe(sonarr) : null]);
  const data = { generatedAt: new Date().toISOString(), radarr: rad, sonarr: son };
  cache = { at: Date.now(), data };
  return data;
}
