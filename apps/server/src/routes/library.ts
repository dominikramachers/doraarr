import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ActionError, arrOf, needRef, type Arr } from '../actions.js';
import { audit } from '../audit.js';
import { HttpError } from '../connectors/http.js';
import { dlSettings, setTitleLimit, titleLimit } from '../dlsettings.js';
import { blocklist, missing, rename, renamePreview, replaceFile, rescan, saveTitleSettings, searchMissing, titleHistory, titleSettings, unblock } from '../library.js';
import { errMsg } from '../util.js';

const actor = (req: FastifyRequest): string => req.principal?.name ?? 'unbekannt';
const bodyOf = (req: FastifyRequest): Record<string, unknown> => (req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {});
const refOf = (req: FastifyRequest) => needRef(Number((req.params as { id?: string }).id));
const ints = (v: unknown): number[] => (Array.isArray(v) ? v.filter((x): x is number => typeof x === 'number' && Number.isInteger(x)).slice(0, 200) : []);

function appOf(v: unknown): Arr {
  if (v !== 'radarr' && v !== 'sonarr') throw new ActionError(400, 'app fehlt');
  return v;
}

export async function libraryRoutes(app: FastifyInstance): Promise<void> {
  app.setErrorHandler((err: Error & { statusCode?: number }, req: FastifyRequest, reply: FastifyReply) => {
    if (err instanceof ActionError) return reply.code(err.status).send({ error: err.message });
    if (err instanceof HttpError) return reply.code(502).send({ error: err.message });
    if (err.statusCode && err.statusCode >= 400 && err.statusCode < 500) return reply.code(err.statusCode).send({ error: err.message });
    req.log.error(err);
    return reply.code(500).send({ error: errMsg(err).slice(0, 200) });
  });

  app.get('/api/v1/missing', { config: { perm: 'read' } }, async (req) => {
    const q = req.query as { app?: string; page?: string };
    return missing(appOf(q.app), Math.max(1, Math.min(1000, Number(q.page) || 1)));
  });

  app.post('/api/v1/missing/search', { config: { perm: 'write' } }, async (req) => {
    const b = bodyOf(req);
    const a = appOf(b.app);
    const ids = ints(b.ids);
    await searchMissing(a, ids);
    audit(actor(req), 'missing.search', `${ids.length} Titel`, 'ok', { app: a });
    return { ok: true };
  });

  app.get('/api/v1/blocklist', { config: { perm: 'read' } }, async (req) => blocklist(appOf((req.query as { app?: string }).app)));

  app.post('/api/v1/blocklist/remove', { config: { perm: 'write' } }, async (req) => {
    const b = bodyOf(req);
    const a = appOf(b.app);
    const ids = ints(b.ids);
    await unblock(a, ids);
    audit(actor(req), 'blocklist.remove', `${ids.length} Release(s)`, 'ok', { app: a });
    return { ok: true };
  });

  app.get('/api/v1/media/:id/history', { config: { perm: 'read' } }, async (req) => titleHistory(refOf(req)));

  app.post('/api/v1/media/:id/replace', { config: { perm: 'admin' } }, async (req) => {
    const ref = refOf(req);
    const ep = bodyOf(req).episodeId;
    const r = await replaceFile(ref, typeof ep === 'number' ? ep : undefined);
    audit(actor(req), 'title.replace', ref.title, 'ok', { episodeId: ep, ...r });
    return r;
  });

  app.post('/api/v1/media/:id/rescan', { config: { perm: 'write' } }, async (req) => {
    const ref = refOf(req);
    await rescan(ref);
    audit(actor(req), 'title.rescan', ref.title, 'ok');
    return { ok: true };
  });

  app.get('/api/v1/media/:id/rename', { config: { perm: 'admin' } }, async (req) => renamePreview(refOf(req)));

  app.post('/api/v1/media/:id/rename', { config: { perm: 'admin' } }, async (req) => {
    const ref = refOf(req);
    const files = ints(bodyOf(req).files);
    await rename(ref, files);
    audit(actor(req), 'title.rename', ref.title, 'ok', { dateien: files.length });
    return { ok: true };
  });

  app.get('/api/v1/media/:id/settings', { config: { perm: 'admin' } }, async (req) => titleSettings(refOf(req)));

  app.put('/api/v1/media/:id/settings', { config: { perm: 'admin' } }, async (req) => {
    const ref = refOf(req);
    const b = bodyOf(req);
    const r = await saveTitleSettings(ref, {
      ...(typeof b.profileId === 'number' ? { profileId: b.profileId } : {}),
      ...(typeof b.root === 'string' ? { root: b.root } : {}),
      ...(typeof b.moveFiles === 'boolean' ? { moveFiles: b.moveFiles } : {}),
      ...(typeof b.seriesType === 'string' ? { seriesType: b.seriesType } : {}),
      ...(typeof b.monitorNewItems === 'boolean' ? { monitorNewItems: b.monitorNewItems } : {}),
    });
    audit(actor(req), 'title.settings', ref.title, 'ok', r);
    return r;
  });

  // Abweichende Versuchsgrenze je Titel: null = Standard, 0 = unbegrenzt
  app.get('/api/v1/media/:id/limit', { config: { perm: 'read' } }, async (req) => {
    const { app: a, id } = arrOf(refOf(req));
    const s = dlSettings();
    return { max: titleLimit(a, id) ?? null, fallback: a === 'radarr' ? s.maxMovie : s.maxEpisode };
  });

  app.put('/api/v1/media/:id/limit', { config: { perm: 'write' } }, async (req) => {
    const ref = refOf(req);
    const { app: a, id } = arrOf(ref);
    const max = bodyOf(req).max;
    if (max !== null && !(typeof max === 'number' && Number.isInteger(max) && max >= 0 && max <= 50)) throw new ActionError(400, 'Wert von 0 bis 50 oder Standard');
    setTitleLimit(a, id, max);
    audit(actor(req), 'title.limit', ref.title, 'ok', { max });
    return { ok: true };
  });
}
