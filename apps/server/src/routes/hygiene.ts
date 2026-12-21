import type { FastifyInstance } from 'fastify';
import { buildHygiene, resetSeerrEntries } from '../hygiene.js';
import { listRules, queryCleanup, removeRule, startCleanupScheduler, upsertRule } from '../cleanup.js';
import { describeFilter, parseFilter } from '../cleanup-util.js';
import { errMsg } from '../util.js';

const ints = (v: unknown, max: number): number[] =>
  Array.isArray(v) ? v.filter((x): x is number => typeof x === 'number' && Number.isInteger(x) && x > 0).slice(0, max) : [];

/** Hygiene: Befunde, Zurücksetzen in Seerr und Aufräumen (Filter, Vorschau, Regeln). */
export async function hygieneRoutes(app: FastifyInstance): Promise<void> {
  startCleanupScheduler();

  app.get('/api/v1/hygiene', { config: { perm: 'read' } }, async (_req, reply) => {
    try {
      return await buildHygiene();
    } catch (e) {
      return reply.code(500).send({ error: 'Auswertung fehlgeschlagen: ' + errMsg(e).slice(0, 160) });
    }
  });

  /** Nur Admins. Setzt reine Seerr-Einträge zurück (kein Löschen von Dateien). Mit dryRun nur die Vorschau. */
  app.post('/api/v1/hygiene/seerr-reset', { config: { perm: 'admin' } }, async (req, reply) => {
    const b = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const ids = ints(b.ids, 50);
    if (ids.length === 0) return reply.code(400).send({ error: 'Keine Einträge gewählt' });
    const results = await resetSeerrEntries(ids, req.principal?.name ?? 'unbekannt', b.dryRun === true);
    return { results };
  });

  app.get('/api/v1/cleanup/preview', { config: { perm: 'read' } }, async (req) => {
    const f = parseFilter(req.query);
    return { filter: f, summary: describeFilter(f), ...queryCleanup(f) };
  });

  app.get('/api/v1/cleanup/rules', { config: { perm: 'read' } }, async () => ({ rules: listRules() }));

  app.post('/api/v1/cleanup/rules', { config: { perm: 'admin' } }, async (req, reply) => {
    const r = upsertRule(req.body, req.principal?.name);
    if ('error' in r) return reply.code(400).send({ error: r.error });
    return r;
  });

  app.delete('/api/v1/cleanup/rules/:id', { config: { perm: 'admin' } }, async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!removeRule(id, req.principal?.name)) return reply.code(404).send({ error: 'Regel nicht gefunden' });
    return { ok: true };
  });
}
