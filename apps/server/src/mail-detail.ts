import { api, isReady } from './connectors/index.js';
import type { Cond, RequestDetail } from './notify-util.js';

/** Details und Cover einer Seerr-Anfrage für die E-Mail. Was nicht lesbar ist, fehlt einfach; die Mail geht trotzdem raus. */

const MAX_COVER = 400_000;
const MAX_DETAILS = 8;

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Das Cover wird mit der Mail verschickt, damit beim Lesen nichts von außen nachgeladen wird. */
async function cover(path: unknown): Promise<RequestDetail['cover']> {
  if (typeof path !== 'string' || !/^\/[A-Za-z0-9_-]+\.(jpg|png)$/.test(path)) return null;
  try {
    const r = await fetch('https://image.tmdb.org/t/p/w342' + path, { signal: AbortSignal.timeout(8000), redirect: 'error' });
    const type = (r.headers.get('content-type') ?? '').split(';')[0];
    if (!r.ok || (type !== 'image/jpeg' && type !== 'image/png')) return null;
    const data = Buffer.from(await r.arrayBuffer());
    return data.length > MAX_COVER ? null : { type, data };
  } catch {
    return null;
  }
}

async function requestDetail(id: number): Promise<RequestDetail | null> {
  try {
    const r = (await api('seerr', `/api/v1/request/${id}`, { timeoutMs: 8000 })).data;
    const tv = r?.type === 'tv';
    const tmdb = num(r?.media?.tmdbId);
    if (!tmdb) return null;
    const d = (await api('seerr', `/api/v1/${tv ? 'tv' : 'movie'}/${tmdb}`, { query: { language: 'de' }, timeoutMs: 8000 })).data;
    const title = String(d?.title ?? d?.name ?? '');
    if (!title) return null;
    const released = String((tv ? d?.firstAirDate : d?.releaseDate) ?? '');
    return {
      kind: tv ? 'series' : 'movie',
      title,
      year: released.slice(0, 4),
      runtime: tv ? null : num(d?.runtime) || null,
      seasons: ((r?.seasons ?? []) as any[])
        .map((s) => num(s.seasonNumber))
        .filter((n) => n > 0)
        .sort((a, b) => a - b),
      rating: num(d?.voteAverage) || null,
      genres: ((d?.genres ?? []) as any[]).map((g) => String(g?.name ?? '')).filter(Boolean),
      by: String(r?.requestedBy?.displayName ?? r?.requestedBy?.username ?? r?.requestedBy?.email ?? '?'),
      createdAt: typeof r?.createdAt === 'string' ? r.createdAt : null,
      released: released || null,
      is4k: !!r?.is4k,
      overview: String(d?.overview ?? ''),
      cover: await cover(d?.posterPath),
    };
  } catch {
    return null;
  }
}

/** Ergänzt die ersten Anfragen einer Mail um Details (Schlüssel `req:<id>`). */
export async function enrich(items: Cond[]): Promise<Cond[]> {
  let n = 0;
  return Promise.all(
    items.map(async (c) => {
      const id = c.event === 'request.pending' && c.key.startsWith('req:') ? num(c.key.slice(4)) : 0;
      if (!id || n >= MAX_DETAILS) return c;
      n++;
      const detail = await requestDetail(id);
      return detail ? { ...c, detail } : c;
    }),
  );
}

/** Die neueste Anfrage, als Beispiel für die Test-Mail. */
export async function latestRequestId(): Promise<number | null> {
  if (!isReady('seerr')) return null;
  try {
    const d = (await api('seerr', '/api/v1/request', { query: { take: 1, skip: 0, filter: 'all', sort: 'added' }, timeoutMs: 8000 })).data;
    return num(d?.results?.[0]?.id) || null;
  } catch {
    return null;
  }
}
