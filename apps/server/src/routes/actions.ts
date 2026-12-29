import type { FastifyInstance, FastifyRequest } from 'fastify';
import { audit } from '../audit.js';
import { HttpError } from '../connectors/http.js';
import { runSync } from '../sync.js';
import { errMsg } from '../util.js';
import {
  ActionError,
  addMedia,
  addOptions,
  arrDetails,
  grabRelease,
  listReleases,
  lookup,
  needRef,
  queueRemove,
  setMonitored,
  startSearch,
  type QueueScope,
} from '../actions.js';
import { cancelJob, getJob, startDelete } from '../deleter.js';

const actor = (req: FastifyRequest): string => req.principal?.name ?? 'unbekannt';
const bodyOf = (req: FastifyRequest): Record<string, unknown> => (req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {});
const idOf = (req: FastifyRequest): number => Number((req.params as { id?: string }).id);
const optInt = (v: unknown): number | undefined => (typeof v === 'number' && Number.isInteger(v) ? v : undefined);
const ints = (v: unknown, max = 500): number[] => (Array.isArray(v) ? v.filter((x): x is number => typeof x === 'number' && Number.isInteger(x)).slice(0, max) : []);

function scopeOf(b: Record<string, unknown>): QueueScope {
  const scope: QueueScope = {};
  const season = optInt(b.seasonNumber);
  if (season !== undefined) scope.seasonNumber = season;
  const eps = ints(b.episodeIds);
  if (eps.length > 0) scope.episodeIds = eps;
  return scope;
}

/** Führt die Aktion aus und schreibt das Ergebnis ins Audit-Log. */
async function logged<T>(req: FastifyRequest, action: string, target: string, detail: unknown, fn: () => Promise<T>): Promise<T> {
  try {
    const r = await fn();
    audit(actor(req), action, target, 'ok', detail);
    return r;
  } catch (e) {
    audit(actor(req), action, target, 'fehler', { ...(detail as object), error: errMsg(e).slice(0, 300) });
    throw e;
  }
}

// Cover aus der Suche kommen von diesen Hosts; der Browser darf (CSP) nur eigene Adressen laden
const IMAGE_HOSTS = new Set(['image.tmdb.org', 'artworks.thetvdb.com', 'www.thetvdb.com', 'thetvdb.com']);

export async function actionRoutes(app: FastifyInstance): Promise<void> {
  app.setErrorHandler((err: Error & { statusCode?: number }, req, reply) => {
    if (err instanceof ActionError) return reply.code(err.status).send({ error: err.message });
    if (err instanceof HttpError) {
      req.log.warn({ err: err.message }, 'Dienst hat die Aktion abgelehnt');
      return reply.code(502).send({ error: err.message });
    }
    if (err.statusCode && err.statusCode >= 400 && err.statusCode < 500) return reply.code(err.statusCode).send({ error: err.message });
    req.log.error(err);
    return reply.code(500).send({ error: 'Interner Fehler' });
  });

  // ---- Lebende Ansicht in Radarr/Sonarr ----
  app.get('/api/v1/media/:id/arr', { config: { perm: 'read' } }, async (req) => arrDetails(needRef(idOf(req))));

  // ---- Automatische Suche ----
  app.post('/api/v1/media/:id/search', { config: { perm: 'write' } }, async (req) => {
    const ref = needRef(idOf(req));
    const scope = scopeOf(bodyOf(req));
    const r = await logged(req, 'media.search', ref.title, { scope }, () => startSearch(ref, scope));
    return { ok: true, ...r };
  });

  // ---- Überwachung ----
  app.post('/api/v1/media/:id/monitor', { config: { perm: 'write' } }, async (req, reply) => {
    const ref = needRef(idOf(req));
    const b = bodyOf(req);
    if (typeof b.monitored !== 'boolean') return reply.code(400).send({ error: 'monitored fehlt' });
    const scope = scopeOf(b);
    const removeQueue = b.removeFromQueue !== false;
    const r = await logged(req, b.monitored ? 'media.monitor' : 'media.unmonitor', ref.title, { scope, removeQueue }, () =>
      setMonitored(ref, b.monitored as boolean, scope, removeQueue),
    );
    return { ok: true, ...r };
  });

  // ---- Mehrere Titel auf einmal: Suche und Überwachung ----
  app.post('/api/v1/media/bulk', { config: { perm: 'write' } }, async (req, reply) => {
    const b = bodyOf(req);
    const ids = ints(b.ids, 200);
    const action = b.action;
    if (action !== 'search' && action !== 'monitor' && action !== 'unmonitor') return reply.code(400).send({ error: 'Unbekannte Aktion' });
    if (ids.length === 0) return reply.code(400).send({ error: 'Keine Titel gewählt' });
    if (action === 'search' && ids.length > 25) return reply.code(400).send({ error: 'Die Suche ist auf 25 Titel je Aufruf begrenzt (jede Suche fragt alle Indexer ab)' });
    const results: Array<{ id: number; title: string; ok: boolean; error?: string }> = [];
    for (const id of ids) {
      let title = `#${id}`;
      try {
        const ref = needRef(id);
        title = ref.title;
        if (action === 'search') await startSearch(ref, {});
        else await setMonitored(ref, action === 'monitor', {}, true);
        results.push({ id, title, ok: true });
      } catch (e) {
        results.push({ id, title, ok: false, error: errMsg(e).slice(0, 160) });
      }
    }
    audit(actor(req), 'media.bulk.' + action, `${ids.length} Titel`, results.every((r) => r.ok) ? 'ok' : 'fehler', { failed: results.filter((r) => !r.ok).map((r) => r.title) });
    return { results };
  });

  // ---- Interaktive Suche ----
  app.get('/api/v1/media/:id/releases', { config: { perm: 'write' } }, async (req) => {
    const ref = needRef(idOf(req));
    const q = req.query as Record<string, string | undefined>;
    const scope: { seasonNumber?: number; episodeId?: number } = {};
    if (q.seasonNumber !== undefined && /^[0-9]+$/.test(q.seasonNumber)) scope.seasonNumber = Number(q.seasonNumber);
    if (q.episodeId !== undefined && /^[0-9]+$/.test(q.episodeId)) scope.episodeId = Number(q.episodeId);
    return logged(req, 'media.releases', ref.title, { scope }, () => listReleases(ref, scope));
  });

  app.post('/api/v1/media/:id/grab', { config: { perm: 'write' } }, async (req, reply) => {
    const ref = needRef(idOf(req));
    const b = bodyOf(req);
    const indexerId = optInt(b.indexerId);
    if (typeof b.guid !== 'string' || b.guid.length > 600 || indexerId === undefined) return reply.code(400).send({ error: 'guid und indexerId fehlen' });
    await logged(req, 'media.grab', ref.title, { guid: b.guid.slice(0, 120), indexerId }, () => grabRelease(ref, b.guid as string, indexerId));
    return { ok: true };
  });

  // ---- Aus den Downloads nehmen ----
  app.post('/api/v1/queue/remove', { config: { perm: 'write' } }, async (req, reply) => {
    const b = bodyOf(req);
    const a = b.app;
    const mode = b.mode;
    if ((a !== 'radarr' && a !== 'sonarr') || (mode !== 'remove' && mode !== 'unmonitor' && mode !== 'blocklist')) return reply.code(400).send({ error: 'Ungültige Angaben' });
    const ids = ints(b.ids, 300);
    if (ids.length === 0) return reply.code(400).send({ error: 'Keine Einträge gewählt' });
    const r = await logged(req, 'queue.remove', `${a}: ${ids.length} Eintrag/Einträge`, { mode }, () => queueRemove(a, ids, mode));
    return { ok: true, ...r };
  });

  // ---- Hinzufügen ----
  app.get('/api/v1/lookup', { config: { perm: 'write' } }, async (req, reply) => {
    const q = req.query as Record<string, string | undefined>;
    const term = (q.term ?? '').trim();
    if ((q.kind !== 'movie' && q.kind !== 'series') || term.length < 2 || term.length > 120) return reply.code(400).send({ error: 'Suchbegriff (mind. 2 Zeichen) und Art angeben' });
    return { items: await lookup(q.kind, term) };
  });

  app.get('/api/v1/lookup/image', { config: { perm: 'read' } }, async (req, reply) => {
    const u = (req.query as { u?: string }).u ?? '';
    let url: URL;
    try {
      url = new URL(u.replace('/t/p/original/', '/t/p/w342/'));
    } catch {
      return reply.code(400).send({ error: 'Ungültige Adresse' });
    }
    if (url.protocol !== 'https:' || !IMAGE_HOSTS.has(url.hostname)) return reply.code(400).send({ error: 'Adresse nicht erlaubt' });
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) }).catch(() => null);
    if (!res || !res.ok) return reply.code(404).send({ error: 'Kein Bild' });
    const type = res.headers.get('content-type') ?? '';
    if (!type.startsWith('image/')) return reply.code(415).send({ error: 'Kein Bild' });
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 4 * 1024 * 1024) return reply.code(413).send({ error: 'Bild zu groß' });
    reply.header('Content-Type', type);
    reply.header('Cache-Control', 'private, max-age=604800');
    return reply.send(buf);
  });

  app.get('/api/v1/add/options', { config: { perm: 'write' } }, async () => addOptions());

  app.post('/api/v1/add', { config: { perm: 'write' } }, async (req, reply) => {
    const b = bodyOf(req);
    const kind = b.kind;
    const profile = optInt(b.qualityProfileId);
    if ((kind !== 'movie' && kind !== 'series') || profile === undefined || typeof b.rootFolderPath !== 'string') return reply.code(400).send({ error: 'Ungültige Angaben' });
    const p = {
      kind: kind as 'movie' | 'series',
      tmdbId: optInt(b.tmdbId),
      tvdbId: optInt(b.tvdbId),
      qualityProfileId: profile,
      rootFolderPath: b.rootFolderPath,
      search: b.search === true,
      ...(typeof b.monitor === 'string' ? { monitor: b.monitor } : {}),
      ...(typeof b.monitorNewItems === 'boolean' ? { monitorNewItems: b.monitorNewItems } : {}),
      ...(typeof b.seriesType === 'string' ? { seriesType: b.seriesType } : {}),
    };
    const r = await logged(req, 'media.add', `${kind}: ${p.tmdbId ?? p.tvdbId}`, { search: p.search }, () => addMedia(p));
    void runSync(); // neuer Titel soll im Katalog erscheinen
    return { ok: true, ...r };
  });

  // ---- Löschen (nur Admin) ----
  app.post('/api/v1/media/delete', { config: { perm: 'admin' } }, async (req, reply) => {
    const b = bodyOf(req);
    const ids = ints(b.ids, 200);
    if (ids.length === 0) return reply.code(400).send({ error: 'Keine Titel gewählt' });
    const needWord = ids.length >= 5 || ids.some((i) => needRef(i).kind === 'series');
    if (needWord && b.confirmWord !== 'LÖSCHEN') return reply.code(400).send({ error: 'Zur Bestätigung bitte LÖSCHEN eintippen' });
    const job = startDelete(ids, { exclude: b.exclude !== false, direct: b.direct === true }, actor(req));
    return { jobId: job.id };
  });

  app.get('/api/v1/jobs/:id', { config: { perm: 'admin' } }, async (req, reply) => {
    const j = getJob(String((req.params as { id: string }).id));
    if (!j) return reply.code(404).send({ error: 'Vorgang nicht gefunden' });
    return j;
  });

  app.post('/api/v1/jobs/:id/cancel', { config: { perm: 'admin' } }, async (req, reply) => {
    if (!cancelJob(String((req.params as { id: string }).id))) return reply.code(404).send({ error: 'Vorgang nicht gefunden oder schon beendet' });
    return { ok: true };
  });
}
