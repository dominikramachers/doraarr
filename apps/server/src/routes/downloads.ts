import type { FastifyInstance } from 'fastify';
import { audit } from '../audit.js';
import { navCounts } from '../navcounts.js';
import { dlSettings, saveDlSettings } from '../dlsettings.js';
import { attempts, dismissCase, openCases, recent, retryCase } from '../downloads.js';
import { applySpeedPlan, chooseSpeed, controls, moveTop, sabSettings, setConnections, setJobPaused, setMisc, setPaused } from '../sab.js';
import { INSTALLABLE, installService, serviceStatus, type Installable } from '../services.js';
import { errMsg } from '../util.js';

export async function downloadRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/nav/counts', { config: { perm: 'read' } }, async () => navCounts());

  app.get('/api/v1/downloads/history', { config: { perm: 'read' } }, async () => ({ retryAfterDays: dlSettings().retryAfterDays, recent: await recent(), stopped: openCases() }));

  app.get('/api/v1/downloads/attempts', { config: { perm: 'read' } }, async () => attempts());

  app.get('/api/v1/downloads/controls', { config: { perm: 'read' } }, async (_req, reply) => {
    try {
      return await controls();
    } catch (e) {
      return reply.code(502).send({ error: errMsg(e) });
    }
  });

  app.post('/api/v1/downloads/controls', { config: { perm: 'write' } }, async (req, reply) => {
    const b = (req.body ?? {}) as { paused?: unknown; speedMbs?: unknown; top?: unknown; job?: { id?: unknown; paused?: unknown } | null };
    try {
      if (typeof b.paused === 'boolean') await setPaused(b.paused);
      if (typeof b.speedMbs === 'number') await chooseSpeed(b.speedMbs);
      if (typeof b.top === 'string') await moveTop(b.top);
      if (typeof b.job?.id === 'string' && typeof b.job.paused === 'boolean') await setJobPaused(b.job.id, b.job.paused);
      audit(req.principal?.name, 'download.control', 'SABnzbd', 'ok', b);
      return { ok: true };
    } catch (e) {
      return reply.code(400).send({ error: errMsg(e) });
    }
  });

  const overview = async () => {
    let sab: Awaited<ReturnType<typeof sabSettings>> | null = null;
    let sabError = '';
    try {
      sab = await sabSettings();
    } catch (e) {
      sabError = errMsg(e);
    }
    return { settings: dlSettings(), sab, sabError };
  };

  app.get('/api/v1/downloads/settings', { config: { perm: 'admin' } }, async () => overview());

  app.put('/api/v1/downloads/settings', { config: { perm: 'admin' } }, async (req, reply) => {
    const before = dlSettings();
    const after = saveDlSettings(req.body);
    audit(req.principal?.name, 'download.einstellung', 'Downloads', 'ok', after);
    if (before.speed !== after.speed || JSON.stringify(before.plan) !== JSON.stringify(after.plan)) {
      try {
        await applySpeedPlan(true);
      } catch (e) {
        return reply.code(502).send({ error: 'Gespeichert, aber SABnzbd nahm das Tempolimit nicht an: ' + errMsg(e) });
      }
    }
    return { settings: after };
  });

  app.put('/api/v1/downloads/sab', { config: { perm: 'admin' } }, async (req, reply) => {
    const b = (req.body ?? {}) as { server?: unknown; connections?: unknown; preCheck?: unknown; freeGb?: unknown };
    try {
      if (typeof b.server === 'string' && typeof b.connections === 'number') await setConnections(b.server, b.connections);
      if (typeof b.preCheck === 'boolean') await setMisc('pre_check', b.preCheck ? '1' : '0');
      if (typeof b.freeGb === 'number' && b.freeGb >= 0 && b.freeGb <= 100000) await setMisc('download_free', b.freeGb > 0 ? `${Math.round(b.freeGb)}G` : '0');
      audit(req.principal?.name, 'sab.einstellung', 'SABnzbd', 'ok', b);
      return await overview();
    } catch (e) {
      return reply.code(400).send({ error: errMsg(e) });
    }
  });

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
