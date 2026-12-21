import { api, isReady } from './connectors/index.js';
import { HttpError } from './connectors/http.js';
import { ActionError } from './actions.js';

/** Seerr-Anfragen: Liste, Genehmigen, Ablehnen, Erneut senden (Endpunkte live geprüft, siehe docs/PHASE3.md). */

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const REQUEST_STATUS: Record<number, string> = { 1: 'pending', 2: 'approved', 3: 'declined', 4: 'failed', 5: 'completed' };
const MEDIA_STATUS: Record<number, string> = { 1: 'unknown', 2: 'pending', 3: 'processing', 4: 'partial', 5: 'available', 6: 'blocklisted', 7: 'deleted' };
// Seerr kennt den Filter „declined“ nicht; abgelehnte Anfragen holt listRequests aus der Gesamtliste
const SEERR_FILTERS = new Set(['all', 'pending', 'approved', 'processing', 'completed', 'failed']);
const PAGE = 20;

interface Meta {
  title: string;
  poster: string | null;
}
const metaCache = new Map<string, Meta>();

/** Seerr-Anfragen tragen nur die TMDB-ID; Titel und Poster liefert Seerr über seinen TMDB-Zugang. */
async function requestMeta(type: string, tmdbId: number | undefined): Promise<Meta> {
  if (!tmdbId) return { title: 'Unbekannt', poster: null };
  const key = `${type}:${tmdbId}`;
  const hit = metaCache.get(key);
  if (hit) return hit;
  try {
    const d = (await api('seerr', `/api/v1/${type === 'tv' ? 'tv' : 'movie'}/${tmdbId}`, { timeoutMs: 8000 })).data;
    const name = String(d?.title ?? d?.name ?? '');
    if (!name) return { title: `TMDB ${tmdbId}`, poster: null };
    const year = String(d?.releaseDate ?? d?.firstAirDate ?? '').slice(0, 4);
    const poster = typeof d?.posterPath === 'string' && d.posterPath.startsWith('/') ? 'https://image.tmdb.org/t/p/original' + d.posterPath : null;
    const m: Meta = { title: year ? `${name} (${year})` : name, poster };
    if (metaCache.size > 800) metaCache.clear();
    metaCache.set(key, m);
    return m;
  } catch {
    return { title: `TMDB ${tmdbId}`, poster: null };
  }
}

function view(r: any, m: Meta) {
  return {
    id: num(r.id),
    type: r.type === 'tv' ? 'series' : 'movie',
    status: REQUEST_STATUS[num(r.status)] ?? 'unknown',
    mediaStatus: MEDIA_STATUS[num(r.media?.status)] ?? 'unknown',
    title: m.title,
    poster: m.poster,
    requestedBy: String(r.requestedBy?.displayName ?? r.requestedBy?.username ?? r.requestedBy?.email ?? '?'),
    createdAt: (r.createdAt as string | undefined) ?? null,
    seasons: ((r.seasons ?? []) as any[])
      .map((s) => num(s.seasonNumber))
      .filter((n) => n > 0)
      .sort((a, b) => a - b),
    is4k: !!r.is4k,
  };
}

export async function listRequests(filter: string, page: number) {
  if (!isReady('seerr')) throw new ActionError(503, 'Seerr ist nicht eingerichtet');
  const c = (await api('seerr', '/api/v1/request/count')).data ?? {};
  const counts = {
    total: num(c.total),
    pending: num(c.pending),
    approved: num(c.approved),
    processing: num(c.processing),
    completed: num(c.completed),
    declined: num(c.declined),
  };
  let rows: any[];
  let total: number;
  if (filter === 'declined') {
    const everything: any[] = [];
    for (let skip = 0; skip < 3000; skip += 100) {
      const d = (await api('seerr', '/api/v1/request', { query: { take: 100, skip, filter: 'all', sort: 'added' }, timeoutMs: 30000 })).data;
      const rs = (d?.results ?? []) as any[];
      everything.push(...rs);
      if (rs.length < 100) break;
    }
    const declined = everything.filter((r) => num(r.status) === 3);
    total = declined.length;
    rows = declined.slice((page - 1) * PAGE, page * PAGE);
  } else {
    const f = SEERR_FILTERS.has(filter) ? filter : 'pending';
    const d = (await api('seerr', '/api/v1/request', { query: { take: PAGE, skip: (page - 1) * PAGE, filter: f, sort: 'added' }, timeoutMs: 30000 })).data;
    rows = (d?.results ?? []) as any[];
    total = num(d?.pageInfo?.results ?? rows.length);
  }
  const items: ReturnType<typeof view>[] = [];
  for (let i = 0; i < rows.length; i += 6) {
    const part = rows.slice(i, i + 6);
    const metas = await Promise.all(part.map((r) => requestMeta(String(r.type), num(r.media?.tmdbId) || undefined)));
    part.forEach((r, k) => items.push(view(r, metas[k]!)));
  }
  return { total, page, pageSize: PAGE, counts, items };
}

export type Decision = 'approve' | 'decline' | 'retry';

/** Genehmigen, ablehnen oder erneut senden. Der Stand wird vorher gelesen, damit eine falsche Aktion klar abgewiesen wird. */
export async function decide(id: number, action: Decision): Promise<{ status: string }> {
  if (!Number.isInteger(id) || id <= 0) throw new ActionError(400, 'Ungültige Anfrage');
  let cur: any;
  try {
    cur = (await api('seerr', `/api/v1/request/${id}`)).data;
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) throw new ActionError(404, 'Anfrage nicht gefunden');
    throw e;
  }
  const st = num(cur?.status);
  if (action === 'approve' && st !== 1 && st !== 3) throw new ActionError(409, 'Nur offene oder abgelehnte Anfragen lassen sich genehmigen');
  if (action === 'decline' && st !== 1) throw new ActionError(409, 'Nur offene Anfragen lassen sich ablehnen');
  if (action === 'retry' && st !== 4) throw new ActionError(409, 'Nur fehlgeschlagene Anfragen lassen sich erneut senden');
  const r = (await api('seerr', `/api/v1/request/${id}/${action}`, { method: 'POST', timeoutMs: 60000 })).data;
  return { status: REQUEST_STATUS[num(r?.status)] ?? '' };
}
