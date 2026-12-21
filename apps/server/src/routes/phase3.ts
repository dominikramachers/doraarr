import type { FastifyInstance, FastifyRequest } from 'fastify';
import { audit } from '../audit.js';
import { HttpError } from '../connectors/http.js';
import { ActionError, needRef } from '../actions.js';
import { adopt } from '../adopt.js';
import { startPartialDelete } from '../partial.js';
import { getQueue } from '../queue.js';
import { decide, listRequests, type Decision } from '../requests.js';
import { errMsg } from '../util.js';

const actor = (req: FastifyRequest): string => req.principal?.name ?? 'unbekannt';
const bodyOf = (req: FastifyRequest): Record<string, unknown> => (req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {});
const optInt = (v: unknown): number | undefined => (typeof v === 'number' && Number.isInteger(v) ? v : undefined);
const ints = (v: unknown, max = 500): number[] => (Array.isArray(v) ? v.filter((x): x is number => typeof x === 'number' && Number.isInteger(x)).slice(0, max) : []);
const DECISIONS = new Set(['approve', 'decline', 'retry']);

/** Phase 3: Seerr-Anfragen, Warteschlange mit Einzelheiten, Übernehmen, Teil-Löschen. */
export async function phase3Routes(app: FastifyInstance): Promise<void> {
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

  // ---- Seerr-Anfragen ----
  app.get('/api/v1/requests', { config: { perm: 'read' } }, async (req) => {
    const q = req.query as Record<string, string | undefined>;
    const page = /^[0-9]+$/.test(q.page ?? '') ? Math.max(1, Number(q.page)) : 1;
    return listRequests(q.filter ?? 'pending', page);
  });

  app.post('/api/v1/requests/:id/:action', { config: { perm: 'write' } }, async (req, reply) => {
    const p = req.params as { id: string; action: string };
    if (!DECISIONS.has(p.action) || !/^[0-9]+$/.test(p.id)) return reply.code(400).send({ error: 'Ungültige Angaben' });
    const id = Number(p.id);
    try {
      const r = await decide(id, p.action as Decision);
      audit(actor(req), 'request.' + p.action, `Anfrage #${id}`, 'ok', { status: r.status });
      return { ok: true, ...r };
    } catch (e) {
      audit(actor(req), 'request.' + p.action, `Anfrage #${id}`, 'fehler', { error: errMsg(e).slice(0, 300) });
      throw e;
    }
  });

  app.post('/api/v1/requests/bulk', { config: { perm: 'write' } }, async (req, reply) => {
    const b = bodyOf(req);
    const ids = ints(b.ids, 50).filter((i) => i > 0);
    const action = b.action;
    if (action !== 'approve' && action !== 'decline') return reply.code(400).send({ error: 'Unbekannte Aktion' });
    if (ids.length === 0) return reply.code(400).send({ error: 'Keine Anfragen gewählt' });
    const results: Array<{ id: number; ok: boolean; error?: string }> = [];
    for (const id of ids) {
      try {
        await decide(id, action);
        results.push({ id, ok: true });
      } catch (e) {
        results.push({ id, ok: false, error: errMsg(e).slice(0, 160) });
      }
    }
    audit(actor(req), 'request.bulk.' + action, `${ids.length} Anfragen`, results.every((r) => r.ok) ? 'ok' : 'fehler', { failed: results.filter((r) => !r.ok).map((r) => r.id) });
    return { results };
  });

  // ---- Warteschlange mit Einzelheiten ----
  app.get('/api/v1/queue', { config: { perm: 'read' } }, async () => getQueue());

  // ---- Übernehmen ----
  app.post('/api/v1/media/adopt', { config: { perm: 'write' } }, async (req, reply) => {
    const b = bodyOf(req);
    const ids = ints(b.ids, 50).filter((i) => i > 0);
    if (ids.length === 0) return reply.code(400).send({ error: 'Keine Titel gewählt' });
    const monitored = b.monitored === true;
    const profile = { movie: optInt(b.radarrProfileId), series: optInt(b.sonarrProfileId) };
    const wait = ids.length === 1;
    const results: Array<{ id: number; title: string; ok: boolean; detail: string }> = [];
    for (const id of ids) {
      let title = `#${id}`;
      try {
        const ref = needRef(id);
        title = ref.title;
        const opts: { monitored: boolean; wait: boolean; qualityProfileId?: number } = { monitored, wait };
        const p = profile[ref.kind];
        if (p !== undefined) opts.qualityProfileId = p;
        const r = await adopt(ref, opts);
        results.push({ id, title, ok: true, detail: r.detail });
      } catch (e) {
        results.push({ id, title, ok: false, detail: errMsg(e).slice(0, 220) });
      }
    }
    audit(actor(req), 'media.adopt', `${ids.length} Titel`, results.every((r) => r.ok) ? 'ok' : 'fehler', {
      monitored,
      failed: results.filter((r) => !r.ok).map((r) => r.title).slice(0, 10),
    });
    return { results };
  });

  // ---- Teil-Löschen (nur Admin; Fortschritt über GET /api/v1/jobs/:id) ----
  app.post('/api/v1/media/:id/delete-parts', { config: { perm: 'admin' } }, async (req, reply) => {
    const ref = needRef(Number((req.params as { id: string }).id));
    const b = bodyOf(req);
    const seasons = ints(b.seasons, 100).filter((s) => s >= 0);
    const episodeIds = ints(b.episodeIds, 2000).filter((i) => i > 0);
    if (seasons.length === 0 && episodeIds.length === 0) return reply.code(400).send({ error: 'Keine Staffeln oder Folgen gewählt' });
    if ((seasons.length > 0 || episodeIds.length >= 5) && b.confirmWord !== 'LÖSCHEN') return reply.code(400).send({ error: 'Zur Bestätigung bitte LÖSCHEN eintippen' });
    const job = startPartialDelete(ref, { seasons, episodeIds }, { unmonitor: b.unmonitor !== false, resetSeerr: b.resetSeerr !== false }, actor(req));
    return { jobId: job.id };
  });
}
