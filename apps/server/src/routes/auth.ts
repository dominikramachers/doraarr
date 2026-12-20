import type { FastifyInstance } from 'fastify';
import { config } from '../config.js';
import { audit } from '../audit.js';
import { COOKIE, SESSION_MS, createSession, deleteSession, loginLocal, setPassword, userById } from '../auth.js';
import { get } from '../db.js';
import { sha256, verifyPassword } from '../crypto.js';

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/auth/providers', { config: { perm: 'public' } }, async () => ({ local: true, jellyfin: false, microsoft: false }));

  app.get('/api/v1/auth/me', { config: { perm: 'public' } }, async (req) => {
    const p = req.principal;
    return { user: p && p.kind === 'user' ? (userById(p.id) ?? null) : null };
  });

  app.post('/api/v1/auth/login', { config: { perm: 'public' } }, async (req, reply) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const username = typeof b.username === 'string' ? b.username.trim() : '';
    const password = typeof b.password === 'string' ? b.password : '';
    if (!username || !password || username.length > 100 || password.length > 200) {
      return reply.code(400).send({ error: 'Benutzername und Passwort erforderlich' });
    }
    const r = await loginLocal(username, password, req.ip, String(req.headers['user-agent'] ?? '').slice(0, 200));
    if ('error' in r) {
      audit(username, 'login', undefined, 'fehler', { ip: req.ip });
      return reply.code(r.status).send({ error: r.error });
    }
    reply.setCookie(COOKIE, r.token, { httpOnly: true, sameSite: 'strict', secure: config.cookieSecure, path: '/', maxAge: SESSION_MS / 1000 });
    audit(r.user.username, 'login', undefined, 'ok', { ip: req.ip });
    return { user: r.user };
  });

  app.post('/api/v1/auth/logout', { config: { perm: 'read' } }, async (req, reply) => {
    const t = req.cookies?.[COOKIE];
    if (t) deleteSession(t);
    reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });

  app.post('/api/v1/auth/password', { config: { perm: 'read' } }, async (req, reply) => {
    const p = req.principal;
    if (!p || p.kind !== 'user') return reply.code(400).send({ error: 'Nur für angemeldete Benutzer' });
    const b = (req.body ?? {}) as Record<string, unknown>;
    const current = typeof b.current === 'string' ? b.current : '';
    const next = typeof b.next === 'string' ? b.next : '';
    if (next.length < 12 || next.length > 200) return reply.code(400).send({ error: 'Das neue Passwort braucht mindestens 12 Zeichen' });
    const row = get<{ password_hash: string | null }>('SELECT password_hash FROM users WHERE id = ?', p.id);
    if (!row?.password_hash || !(await verifyPassword(current, row.password_hash))) {
      return reply.code(400).send({ error: 'Das aktuelle Passwort stimmt nicht' });
    }
    const t = req.cookies?.[COOKIE];
    await setPassword(p.id, next, t ? sha256(t) : '');
    audit(p.name, 'passwort.aendern', p.name, 'ok');
    return { ok: true };
  });

  // Neue Sitzung nach Passwortänderung ist nicht nötig; createSession wird nur beim Login genutzt.
  void createSession;
}
