import type { FastifyInstance } from 'fastify';
import { audit } from '../audit.js';
import { autoEnabled, importFiles, importTargets, isImportApp, listStuck, preview, setAuto, type Selection } from '../imports.js';
import { errMsg } from '../util.js';

export async function importRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/downloads/imports', { config: { perm: 'read' } }, async () => ({ auto: autoEnabled(), items: await listStuck() }));

  app.get('/api/v1/downloads/imports/targets', { config: { perm: 'write' } }, async (req, reply) => {
    const a = (req.query as { app?: string }).app;
    if (!isImportApp(a)) return reply.code(400).send({ error: 'app fehlt' });
    return { items: importTargets(a) };
  });

  app.get('/api/v1/downloads/imports/files', { config: { perm: 'write' } }, async (req, reply) => {
    const q = req.query as { app?: string; downloadId?: string; titleId?: string };
    if (!isImportApp(q.app) || !q.downloadId) return reply.code(400).send({ error: 'app und downloadId fehlen' });
    try {
      return await preview(q.app, q.downloadId, Number(q.titleId) || 0);
    } catch (e) {
      return reply.code(400).send({ error: errMsg(e) });
    }
  });

  app.post('/api/v1/downloads/imports', { config: { perm: 'write' } }, async (req, reply) => {
    const b = (req.body ?? {}) as { app?: unknown; downloadId?: unknown; files?: unknown; titleId?: unknown };
    if (!isImportApp(b.app) || typeof b.downloadId !== 'string' || !Array.isArray(b.files)) return reply.code(400).send({ error: 'app, downloadId und files fehlen' });
    const files: Selection[] = (b.files as any[]).slice(0, 100).map((f) => ({
      path: String(f?.path ?? ''),
      episodeIds: Array.isArray(f?.episodeIds) ? f.episodeIds.map(Number).filter(Boolean) : undefined,
    }));
    try {
      return await importFiles(b.app, b.downloadId, files, req.principal?.name, 'import.manual', typeof b.titleId === 'number' ? b.titleId : 0);
    } catch (e) {
      return reply.code(400).send({ error: errMsg(e) });
    }
  });

  app.put('/api/v1/downloads/imports/auto', { config: { perm: 'admin' } }, async (req) => {
    const on = (req.body as { auto?: unknown } | null)?.auto === true;
    setAuto(on);
    audit(req.principal?.name, 'import.einstellung', on ? 'ein' : 'aus', 'ok');
    return { auto: on };
  });
}
