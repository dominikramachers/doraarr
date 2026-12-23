import type { FastifyInstance } from 'fastify';
import { navCounts } from '../navcounts.js';
import { dismissCase, MAX, openCases, recent, retryCase } from '../downloads.js';
import { INSTALLABLE, installService, serviceStatus, type Installable } from '../services.js';
import { errMsg } from '../util.js';

export async function downloadRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/nav/counts', { config: { perm: 'read' } }, async () => navCounts());

  app.get('/api/v1/downloads/history', { config: { perm: 'read' } }, async () => ({ max: MAX, recent: await recent(), stopped: openCases() }));

  for (const [name, fn] of [['retry', retryCase], ['dismiss', dismissCase]] as const) {
    app.post(`/api/v1/downloads/cases/${name}`, { config: { perm: 'write' } }, async (req, reply) => {
      try {
        await fn(String((req.body as { id?: unknown } | null)?.id ?? ''), req.principal?.name);
        return { ok: true };
      } catch (e) {
        return reply.code(400).send({ error: errMsg(e) });
      }
    });
  }

  app.get('/api/v1/system/services/status', { config: { perm: 'admin' } }, async (_req, reply) => {
    try {
      return await serviceStatus();
    } catch (e) {
      return reply.code(400).send({ error: errMsg(e) });
    }
  });

  app.post('/api/v1/system/services/update', { config: { perm: 'admin' } }, async (req, reply) => {
    const id = String((req.body as { id?: unknown } | null)?.id ?? '') as Installable;
    if (!INSTALLABLE.includes(id)) return reply.code(400).send({ error: 'Dieser Dienst kann nicht aktualisiert werden' });
    try {
      await installService(id, req.principal?.name);
      return reply.code(202).send({ accepted: true });
    } catch (e) {
      return reply.code(400).send({ error: errMsg(e) });
    }
  });
}
