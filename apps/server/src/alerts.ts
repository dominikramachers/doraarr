import { api, isReady } from './connectors/index.js';

/** Einzelne Ereignisse mit Titel, genutzt von den Benachrichtigungen und der Monitoring-API (Zabbix). */

const titles = new Map<string, string>();

async function seerrTitle(type: string, tmdb: unknown): Promise<string> {
  const id = Number(tmdb);
  if (!id) return 'Unbekannt';
  const key = `${type}:${id}`;
  const hit = titles.get(key);
  if (hit) return hit;
  try {
    const d = (await api('seerr', `/api/v1/${type === 'tv' ? 'tv' : 'movie'}/${id}`, { timeoutMs: 8000 })).data;
    const name = String(d?.title ?? d?.name ?? '');
    if (!name) return `TMDB ${id}`;
    const year = String(d?.releaseDate ?? d?.firstAirDate ?? '').slice(0, 4);
    const label = year ? `${name} (${year})` : name;
    if (titles.size > 300) titles.clear();
    titles.set(key, label);
    return label;
  } catch {
    return `TMDB ${id}`;
  }
}

export async function pendingRequests(): Promise<Array<{ id: string; title: string; by: string }>> {
  if (!isReady('seerr')) return [];
  const d = (await api('seerr', '/api/v1/request', { query: { take: 50, skip: 0, filter: 'pending', sort: 'added' } })).data;
  const rs = (d?.results ?? []) as any[];
  return Promise.all(
    rs.map(async (r) => ({
      id: String(r.id),
      title: await seerrTitle(String(r.type), r.media?.tmdbId),
      by: String(r.requestedBy?.displayName ?? r.requestedBy?.username ?? r.requestedBy?.email ?? '?'),
    })),
  );
}

export async function failedDownloads(): Promise<Array<{ id: string; app: string; title: string; message: string }>> {
  const out: Array<{ id: string; app: string; title: string; message: string }> = [];
  for (const app of ['radarr', 'sonarr'] as const) {
    if (!isReady(app)) continue;
    const recs = ((await api(app, '/api/v3/queue', { query: { page: 1, pageSize: 200 } })).data?.records ?? []) as any[];
    for (const r of recs.filter((x) => x.trackedDownloadStatus === 'error' || x.status === 'failed')) {
      out.push({
        id: `${app}:${r.id}`,
        app: app === 'radarr' ? 'Radarr' : 'Sonarr',
        title: String(r.title ?? '?').slice(0, 120),
        message: String(r.errorMessage ?? r.statusMessages?.[0]?.messages?.[0] ?? r.statusMessages?.[0]?.title ?? '').slice(0, 300),
      });
    }
  }
  return out;
}

let cache: { at: number; data: Awaited<ReturnType<typeof collect>> } | null = null;

/** Eine nicht lesbare Quelle ist `null` (nicht leer), damit das Monitoring offene Meldungen nicht fälschlich schließt. */
async function collect() {
  const [requests, downloads] = await Promise.all([pendingRequests().catch(() => null), failedDownloads().catch(() => null)]);
  return { requests, downloads };
}

export async function buildAlerts() {
  if (cache && Date.now() - cache.at < 45_000) return cache.data;
  const data = await collect();
  cache = { at: Date.now(), data };
  return data;
}
