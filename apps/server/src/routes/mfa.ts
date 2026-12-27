import type { FastifyInstance } from 'fastify';
import { audit } from '../audit.js';
import { COOKIE, SESSION_MS } from '../auth.js';
import { config } from '../config.js';
import { sha256 } from '../crypto.js';
import { get, run } from '../db.js';
import { MFA_COOKIE, beginSetup, checkCode, confirmSetup, finishChallenge, mfaEnabled, removeMfa, requireAdmins, setRequireAdmins, status } from '../mfa.js';
import { str } from '../util.js';

const read = { config: { perm: 'read' as const } };
const admin = { config: { perm: 'admin' as const } };
const codeOf = (body: unknown): string => str((body as { code?: unknown } | null)?.code, 20)?.trim() ?? '';

export async function mfaRoutes(app: FastifyInstance): Promise<void> {
  app.post('/api/v1/auth/mfa/verify', { config: { perm: 'public' } }, async (req, reply) => {
    if (req.headers['x-managarr'] !== '1') return reply.code(403).send({ error: 'CSRF-Prüfung fehlgeschlagen' });
    const r = finishChallenge(req.cookies?.[MFA_COOKIE] ?? '', codeOf(req.body), req.ip, String(req.headers['user-agent'] ?? '').slice(0, 200));
    if (!('token' in r) || !r.token) {
      const e = r as { error: string; status: number; restart?: boolean; username?: string };
      if (e.username) audit(e.username, 'mfa.anmeldung', undefined, 'fehler', { ip: req.ip });
      return reply.code(e.status === 401 ? 400 : e.status).send({ error: e.error });
    }
    reply.clearCookie(MFA_COOKIE, { path: '/api/v1/auth' });
    reply.setCookie(COOKIE, r.token, { httpOnly: true, sameSite: 'strict', secure: config.cookieSecure, path: '/', maxAge: SESSION_MS / 1000 });
    audit(r.user.username, 'mfa.anmeldung', undefined, 'ok', { ip: req.ip, wiederherstellungscode: r.recovery });
    return { user: r.user };
  });

  app.get('/api/v1/auth/mfa', read, async (req, reply) => {
    const p = req.principal!;
    if (p.kind !== 'user') return reply.code(400).send({ error: 'Nur für angemeldete Benutzer' });
    return { ...status(p.id), requireAdmins: requireAdmins() };
  });

  app.post('/api/v1/auth/mfa/setup', read, async (req, reply) => {
    const p = req.principal!;
    if (p.kind !== 'user') return reply.code(400).send({ error: 'Nur für angemeldete Benutzer' });
    const s = beginSetup(p.id, p.name);
    return s ?? reply.code(409).send({ error: 'MFA ist schon eingerichtet' });
  });

  app.post('/api/v1/auth/mfa/confirm', read, async (req, reply) => {
    const p = req.principal!;
    if (p.kind !== 'user') return reply.code(400).send({ error: 'Nur für angemeldete Benutzer' });
    const codes = confirmSetup(p.id, codeOf(req.body));
    if (!codes) return reply.code(400).send({ error: 'Der Code stimmt nicht. Prüfe die Uhrzeit am Handy und versuche den nächsten Code.' });
    const t = req.cookies?.[COOKIE];
    run('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?', p.id, t ? sha256(t) : '');
    audit(p.name, 'mfa.ein', p.name, 'ok');
    return { codes };
  });

  app.post('/api/v1/auth/mfa/disable', read, async (req, reply) => {
    const p = req.principal!;
    if (p.kind !== 'user') return reply.code(400).send({ error: 'Nur für angemeldete Benutzer' });
    if (p.role === 'admin' && requireAdmins()) return reply.code(400).send({ error: 'Für Admins ist MFA Pflicht' });
    const r = checkCode(p.id, codeOf(req.body));
    if (r !== 'ok' && r !== 'recovery') return reply.code(400).send({ error: r === 'locked' ? 'Zu viele Fehlversuche, bitte später erneut versuchen' : 'Der Code stimmt nicht' });
    removeMfa(p.id);
    audit(p.name, 'mfa.aus', p.name, 'ok');
    return { ok: true };
  });

  app.put('/api/v1/auth/mfa/policy', admin, async (req, reply) => {
    const on = (req.body as { requireAdmins?: unknown } | null)?.requireAdmins === true;
    if (on && !mfaEnabled(req.principal!.id)) return reply.code(400).send({ error: 'Richte zuerst für dein eigenes Konto MFA ein' });
    setRequireAdmins(on);
    audit(req.principal?.name, 'mfa.pflicht', on ? 'ein' : 'aus', 'ok');
    return { ok: true };
  });

  app.delete('/api/v1/users/:id/mfa', admin, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const u = get<{ username: string }>('SELECT username FROM users WHERE id = ?', id);
    if (!u) return reply.code(404).send({ error: 'Benutzer nicht gefunden' });
    if (id === req.principal?.id) return reply.code(400).send({ error: 'Das eigene Konto wird unter „Konto“ mit einem Code abgeschaltet' });
    removeMfa(id);
    run('DELETE FROM sessions WHERE user_id = ?', id);
    audit(req.principal?.name, 'mfa.zuruecksetzen', u.username, 'ok');
    return { ok: true };
  });
}
