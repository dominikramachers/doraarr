import type { FastifyInstance } from 'fastify';
import { audit } from '../audit.js';
import { buildCalendar, requestViaSeerr } from '../calendar.js';
import { publicConfig, sendTest, updateConfig } from '../notify.js';
import { buildSuggestions } from '../suggestions.js';
import { errMsg } from '../util.js';

/** Phase 5: Löschvorschläge (Liste für Views), Kalender und Benachrichtigungen (der Wächter steht in indexers.ts, das Aufräumen in routes/hygiene.ts). */
export async function phase5Routes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/suggestions', { config: { perm: 'read' } }, async (req) => {
    const q = req.query as Record<string, string | undefined>;
    return buildSuggestions(Number(q.minAgeDays), q.kind);
  });

  app.get('/api/v1/calendar', { config: { perm: 'read' } }, async (req, reply) => {
    const q = req.query as Record<string, string | undefined>;
    try {
      return await buildCalendar(Number(q.days), q.unmonitored === '1', q.upcoming === '1');
    } catch (e) {
      return reply.code(502).send({ error: 'Kalender nicht lesbar: ' + errMsg(e).slice(0, 160) });
    }
  });

  /** Nur Admins: Ein kommender Titel wird über Seerr angefragt (und dort sofort genehmigt). */
  app.post('/api/v1/calendar/request', { config: { perm: 'admin' } }, async (req, reply) => {
    const b = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const tmdb = Number(b.tmdbId);
    if ((b.kind !== 'movie' && b.kind !== 'series') || !Number.isInteger(tmdb) || tmdb <= 0) return reply.code(400).send({ error: 'Ungültige Angaben' });
    try {
      await requestViaSeerr(b.kind, tmdb);
      audit(req.principal?.name, 'calendar.request', `${b.kind} TMDB ${tmdb}`, 'ok');
      return { ok: true };
    } catch (e) {
      audit(req.principal?.name, 'calendar.request', `${b.kind} TMDB ${tmdb}`, 'fehler', { error: errMsg(e).slice(0, 200) });
      return reply.code(502).send({ error: 'Anfrage fehlgeschlagen: ' + errMsg(e).slice(0, 160) });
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
