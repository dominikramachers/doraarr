import type { FastifyInstance } from 'fastify';
import { all, get } from '../db.js';
import { loadConnector } from '../connectors/index.js';
import { stripSlash } from '../util.js';

interface MediaRow {
  id: number;
  kind: string;
  title: string;
  year: number | null;
  overview: string | null;
  genres: string | null;
  rating: number | null;
  runtime_min: number | null;
  added_at: string | null;
  tmdb_id: number | null;
  tvdb_id: number | null;
  imdb_id: string | null;
  jf_id: string | null;
  radarr_id: number | null;
  sonarr_id: number | null;
  seerr_id: number | null;
  seerr_status: number | null;
  path: string | null;
  size_bytes: number | null;
  managed: number;
  monitored: number | null;
  has_file: number | null;
  play_count: number;
  viewers: number;
  last_played: string | null;
}

function toItem(r: MediaRow) {
  return {
    id: r.id,
    kind: r.kind,
    title: r.title,
    year: r.year,
    genres: r.genres ? (JSON.parse(r.genres) as string[]) : [],
    rating: r.rating,
    runtimeMin: r.runtime_min,
    addedAt: r.added_at,
    sizeBytes: r.size_bytes,
    managed: !!r.managed,
    monitored: r.monitored === null ? null : !!r.monitored,
    hasFile: r.has_file === null ? null : !!r.has_file,
    seerrStatus: r.seerr_status,
    playCount: r.play_count,
    viewers: r.viewers,
    lastPlayed: r.last_played,
    // Cover gibt es über Jellyfin oder, wenn der Titel dort fehlt, über Radarr bzw. Sonarr
    poster: !!(r.jf_id || r.radarr_id || r.sonarr_id),
    systems: { jellyfin: !!r.jf_id, radarr: !!r.radarr_id, sonarr: !!r.sonarr_id, seerr: !!r.seerr_id },
  };
}

const SORTS: Record<string, string> = {
  title: 'title COLLATE NOCASE',
  year: 'year',
  added: 'added_at',
  rating: 'rating',
  size: 'size_bytes',
  plays: 'play_count',
  last: 'last_played',
  viewers: 'viewers',
};

interface ImageSource {
  url: string;
  headers: Record<string, string>;
}

/** Mögliche Cover-Quellen eines Titels in der Reihenfolge, in der sie versucht werden. */
function imageSources(r: { jf_id: string | null; radarr_id: number | null; sonarr_id: number | null }, w: number): ImageSource[] {
  const out: ImageSource[] = [];
  const jf = loadConnector('jellyfin');
  if (r.jf_id && jf?.enabled && jf.apiKey) {
    out.push({
      url: `${stripSlash(jf.baseUrl)}/Items/${encodeURIComponent(r.jf_id)}/Images/Primary?maxWidth=${w}&quality=80`,
      headers: { Authorization: `MediaBrowser Token="${jf.apiKey}"` },
    });
  }
  // Radarr und Sonarr liefern ihre Cover unter /api/v3/mediacover/<id>/poster-<Höhe>.jpg (mit API-Schlüssel).
  // Der Pfad /MediaCover/... ohne /api leitet nur auf die Anmeldeseite um.
  const arrId = r.radarr_id ?? r.sonarr_id;
  const c = arrId ? loadConnector(r.radarr_id ? 'radarr' : 'sonarr') : undefined;
  if (arrId && c?.enabled && c.apiKey) {
    for (const h of w > 250 ? [500, 250] : [250]) {
      out.push({ url: `${stripSlash(c.baseUrl)}/api/v3/mediacover/${arrId}/poster-${h}.jpg`, headers: { 'X-Api-Key': c.apiKey } });
    }
  }
  return out;
}

export async function mediaRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/media', { config: { perm: 'read' } }, async (req) => {
    const q = req.query as Record<string, string | undefined>;
    const where: string[] = [];
    const params: Array<string | number> = [];

    const scope = q.scope ?? 'library';
    if (scope === 'library') where.push('(jf_id IS NOT NULL OR radarr_id IS NOT NULL OR sonarr_id IS NOT NULL)');
    else if (scope === 'orphans') where.push('(jf_id IS NULL AND radarr_id IS NULL AND sonarr_id IS NULL)');
    // Dieselbe Bedingung wie die Zählung seerrStale in monitor.ts, damit Liste und Zahl übereinstimmen
    else if (scope === 'stale') where.push('(seerr_status IN (4, 5) AND jf_id IS NULL AND COALESCE(has_file, 0) = 0)');

    if (q.kind === 'movie' || q.kind === 'series') {
      where.push('kind = ?');
      params.push(q.kind);
    }
    if (q.q) {
      where.push("title LIKE ? ESCAPE '!'");
      params.push('%' + q.q.replace(/[!%_]/g, (m) => '!' + m) + '%');
    }
    if (q.genre) {
      where.push('EXISTS (SELECT 1 FROM json_each(media.genres) WHERE value = ?)');
      params.push(q.genre);
    }
    if (q.managed === '1' || q.managed === '0') where.push(`managed = ${q.managed}`);
    if (q.seerr === 'none') where.push('seerr_status IS NULL');
    else if (q.seerr && /^[0-9]+$/.test(q.seerr)) {
      where.push('seerr_status = ?');
      params.push(Number(q.seerr));
    }
    if (q.played === 'never') where.push('play_count = 0');
    else if (q.played === 'played') where.push('play_count > 0');

    const sort = SORTS[q.sort ?? 'title'] ?? SORTS.title;
    const dir = q.dir === 'desc' ? 'DESC' : 'ASC';
    const pageSize = Math.min(Math.max(Number(q.pageSize) || 48, 1), 200);
    const page = Math.max(Number(q.page) || 1, 1);
    const w = where.length ? 'WHERE ' + where.join(' AND ') : '';

    const total = get<{ c: number }>(`SELECT COUNT(*) AS c FROM media ${w}`, ...params)?.c ?? 0;
    const rows = all<MediaRow>(`SELECT * FROM media ${w} ORDER BY ${sort} ${dir} NULLS LAST, id LIMIT ? OFFSET ?`, ...params, pageSize, (page - 1) * pageSize);
    return { items: rows.map(toItem), total, page, pageSize };
  });

  app.get('/api/v1/media/stats', { config: { perm: 'read' } }, async () => ({
    byKind: all('SELECT kind, COUNT(*) AS count, COALESCE(SUM(size_bytes), 0) AS bytes FROM media WHERE jf_id IS NOT NULL OR radarr_id IS NOT NULL OR sonarr_id IS NOT NULL GROUP BY kind'),
    unmanaged: get<{ c: number }>('SELECT COUNT(*) AS c FROM media WHERE jf_id IS NOT NULL AND managed = 0')?.c ?? 0,
  }));

  app.get('/api/v1/genres', { config: { perm: 'read' } }, async () =>
    all('SELECT value AS genre, COUNT(*) AS count FROM media, json_each(media.genres) WHERE media.genres IS NOT NULL GROUP BY value ORDER BY value'),
  );

  app.get('/api/v1/media/:id', { config: { perm: 'read' } }, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const r = get<MediaRow>('SELECT * FROM media WHERE id = ?', id);
    if (!r) return reply.code(404).send({ error: 'Nicht gefunden' });
    return {
      ...toItem(r),
      overview: r.overview,
      path: r.path,
      ids: { tmdb: r.tmdb_id, tvdb: r.tvdb_id, imdb: r.imdb_id, jellyfin: r.jf_id, radarr: r.radarr_id, sonarr: r.sonarr_id, seerr: r.seerr_id },
      plays: all('SELECT jf_user AS user, plays, last_played AS lastPlayed FROM plays WHERE media_id = ? ORDER BY plays DESC', id),
    };
  });

  /** Cover über unseren Server, damit der Browser keine fremden Adressen aufruft. Jellyfin zuerst, dann Radarr/Sonarr. */
  app.get('/api/v1/media/:id/image', { config: { perm: 'read' } }, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const w = Math.min(Math.max(Number((req.query as { w?: string }).w) || 300, 50), 1000);
    const r = get<{ jf_id: string | null; radarr_id: number | null; sonarr_id: number | null }>('SELECT jf_id, radarr_id, sonarr_id FROM media WHERE id = ?', id);
    if (!r) return reply.code(404).send({ error: 'Kein Bild' });
    let unreachable = false;
    for (const src of imageSources(r, w)) {
      try {
        const res = await fetch(src.url, { headers: src.headers, signal: AbortSignal.timeout(15_000) });
        if (!res.ok) continue;
        reply.header('Content-Type', res.headers.get('content-type') ?? 'image/jpeg');
        reply.header('Cache-Control', 'private, max-age=86400');
        return reply.send(Buffer.from(await res.arrayBuffer()));
      } catch {
        unreachable = true;
      }
    }
    return unreachable ? reply.code(502).send({ error: 'Dienst nicht erreichbar' }) : reply.code(404).send({ error: 'Kein Bild' });
  });
}
