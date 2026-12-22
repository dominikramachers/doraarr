import type { FastifyInstance } from 'fastify';
import { buildAlerts } from '../alerts.js';
import { openCases } from '../downloads.js';
import { listRules } from '../cleanup.js';
import { config } from '../config.js';
import { audit } from '../audit.js';
import { get, getSetting, setSetting } from '../db.js';
import { buildSummary, toPrometheus } from '../monitor.js';
import { checkUpdate, getUpdateInfo, triggerUpdate, updaterStatus } from '../update.js';
import { runSync, syncState } from '../sync.js';
import { errMsg } from '../util.js';

export async function systemRoutes(app: FastifyInstance): Promise<void> {
  app.get('/healthz', { config: { perm: 'public' } }, async (_req, reply) => {
    try {
      get('SELECT 1');
    } catch {
      return reply.code(503).send({ status: 'fehler' });
    }
    return { status: 'ok', version: config.version };
  });

  // ---- Monitoring (Token-Bereich "monitor") ----
  app.get('/api/v1/monitor/summary', { config: { perm: 'monitor' } }, async () => ({
    ...(await buildSummary()),
    alerts: {
      ...(await buildAlerts()),
      stopped: openCases().map(({ releases: _r, ...c }) => c),
      cleanup: listRules()
        .filter((r) => r.weekly)
        .map((r) => ({ id: r.id, name: r.name, newHits: r.lastNew, total: r.lastTotal, bytes: r.lastBytes })),
    },
  }));

  app.get('/api/v1/monitor/components', { config: { perm: 'monitor' } }, async () => {
    const s = await buildSummary();
    return (s.components as any[]).map((c) => ({ id: c.id, label: c.label, state: c.state, ok: c.ok, version: c.version ?? null }));
  });

  app.get('/metrics', { config: { perm: 'monitor' } }, async (_req, reply) => {
    reply.header('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
    return toPrometheus(await buildSummary());
  });

  // ---- System und Selbst-Update ----
  app.get('/api/v1/system/info', { config: { perm: 'read' } }, async () => ({
    version: config.version,
    isDev: config.isDev,
    node: process.version,
    uptimeSec: Math.round(process.uptime()),
    updateMode: getSetting('update.mode', 'notify'),
    update: getUpdateInfo(),
  }));

  app.get('/api/v1/system/update', { config: { perm: 'read' } }, async () => checkUpdate());

  app.post('/api/v1/system/update/check', { config: { perm: 'admin' } }, async () => checkUpdate(true));

  app.get('/api/v1/system/update/status', { config: { perm: 'admin' } }, async () => updaterStatus());

  app.post('/api/v1/system/update', { config: { perm: 'admin' } }, async (req, reply) => {
    try {
      return await triggerUpdate(req.principal?.name);
    } catch (e) {
      return reply.code(400).send({ error: errMsg(e) });
    }
  });

  app.put('/api/v1/system/settings', { config: { perm: 'admin' } }, async (req, reply) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    if (b.updateMode !== undefined) {
      if (b.updateMode !== 'off' && b.updateMode !== 'notify' && b.updateMode !== 'auto') return reply.code(400).send({ error: 'Ungültiger Update-Modus' });
      setSetting('update.mode', b.updateMode);
      audit(req.principal?.name, 'einstellung.update-modus', String(b.updateMode), 'ok');
    }
    return { ok: true };
  });

  // ---- Katalogabgleich ----
  app.get('/api/v1/sync', { config: { perm: 'read' } }, async () => syncState);

  app.post('/api/v1/sync', { config: { perm: 'write' } }, async (req, reply) => {
    if (syncState.running) return reply.code(409).send({ error: 'Abgleich läuft schon' });
    audit(req.principal?.name, 'sync.start', undefined, 'ok');
    void runSync();
    return reply.code(202).send({ accepted: true });
  });
}
