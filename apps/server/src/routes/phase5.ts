import type { FastifyInstance } from 'fastify';
import { audit } from '../audit.js';
import { buildCalendar } from '../calendar.js';
import { publicConfig, sendTest, updateConfig } from '../notify.js';
import { buildSuggestions } from '../suggestions.js';
import { errMsg } from '../util.js';

/** Phase 5, Schritte 3 bis 6: Löschvorschläge, Kalender und Benachrichtigungen (der Wächter steht in indexers.ts). */
export async function phase5Routes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/suggestions', { config: { perm: 'read' } }, async (req) => {
    const q = req.query as Record<string, string | undefined>;
    return buildSuggestions(Number(q.minAgeDays), q.kind);
  });

  app.get('/api/v1/calendar', { config: { perm: 'read' } }, async (req, reply) => {
    const q = req.query as Record<string, string | undefined>;
    try {
      return await buildCalendar(Number(q.days), q.unmonitored === '1');
    } catch (e) {
      return reply.code(502).send({ error: 'Kalender nicht lesbar: ' + errMsg(e).slice(0, 160) });
    }
  });

  app.get('/api/v1/notify/settings', { config: { perm: 'admin' } }, async () => publicConfig());

  app.put('/api/v1/notify/settings', { config: { perm: 'admin' } }, async (req, reply) => {
    const err = updateConfig(req.body);
    if (err) return reply.code(400).send({ error: err });
    const c = publicConfig();
    audit(req.principal?.name, 'notify.settings', 'Benachrichtigungen', 'ok', { email: c.email.enabled, webhook: c.webhook.enabled });
    return c;
  });

  app.post('/api/v1/notify/test', { config: { perm: 'admin' } }, async (req, reply) => {
    const ch = (req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {}).channel;
    if (ch !== 'email' && ch !== 'webhook') return reply.code(400).send({ error: 'Kanal unbekannt' });
    const r = await sendTest(ch);
    audit(req.principal?.name, 'notify.test', ch, r.ok ? 'ok' : 'fehler', r.error ? { error: r.error } : undefined);
    return r;
  });
}
