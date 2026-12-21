import type { FastifyInstance } from 'fastify';
import { buildHygiene, resetSeerrEntries } from '../hygiene.js';
import { errMsg } from '../util.js';

const ints = (v: unknown, max: number): number[] =>
  Array.isArray(v) ? v.filter((x): x is number => typeof x === 'number' && Number.isInteger(x) && x > 0).slice(0, max) : [];

/** Phase 5, Schritt 2: Hygiene. */
export async function hygieneRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/hygiene', { config: { perm: 'read' } }, async (_req, reply) => {
    try {
      return await buildHygiene();
    } catch (e) {
      return reply.code(500).send({ error: 'Auswertung fehlgeschlagen: ' + errMsg(e).slice(0, 160) });
    }
  });

  /** Nur Admins. Setzt reine Seerr-Einträge zurück (kein Löschen von Dateien). */
  app.post('/api/v1/hygiene/seerr-reset', { config: { perm: 'admin' } }, async (req, reply) => {
    const b = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const ids = ints(b.ids, 50);
    if (ids.length === 0) return reply.code(400).send({ error: 'Keine Einträge gewählt' });
    const results = await resetSeerrEntries(ids, req.principal?.name ?? 'unbekannt');
    return { results };
  });
}
