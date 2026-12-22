import type { FastifyInstance } from 'fastify';
import { accountOf, accountRoutes } from '../account.js';
import { config } from '../config.js';
import { audit } from '../audit.js';
import { COOKIE, SESSION_MS, deleteSession, loginLocal, setPassword, userById } from '../auth.js';
import { get } from '../db.js';
import { sha256, verifyPassword } from '../crypto.js';
import { SsoError, jellyfinLogin, providers } from '../sso.js';
import { ssoRoutes } from './sso.js';
import { mfaRoutes } from './mfa.js';
import { CHALLENGE_SEC, MFA_COOKIE, mustSetup } from '../mfa.js';

export async function authRoutes(app: FastifyInstance): Promise<void> {
  await app.register(ssoRoutes);
  await app.register(accountRoutes);
  await app.register(mfaRoutes);

  app.get('/api/v1/auth/providers', { config: { perm: 'public' } }, async () => providers());

  app.get('/api/v1/auth/me', { config: { perm: 'public' } }, async (req) => {
    const p = req.principal;
    const u = p && p.kind === 'user' ? userById(p.id) : undefined;
    return { user: u ? { ...u, mustSetupMfa: mustSetup(u.id, u.role) } : null };
  });

  app.post('/api/v1/auth/login', { config: { perm: 'public' } }, async (req, reply) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const username = typeof b.username === 'string' ? b.username.trim() : '';
    const password = typeof b.password === 'string' ? b.password : '';
    if (!username || !password || username.length > 100 || password.length > 200) {
      return reply.code(400).send({ error: 'Benutzername und Passwort erforderlich' });
    }
    const ua = String(req.headers['user-agent'] ?? '').slice(0, 200);
    let r: Awaited<ReturnType<typeof loginLocal>>;
    if (b.provider === 'jellyfin') {
      try {
        r = await jellyfinLogin(username, password, req.ip, ua);
      } catch (e) {
        if (!(e instanceof SsoError)) throw e;
        r = { error: e.message, status: e.status };
      }
    } else {
      r = await loginLocal(username, password, req.ip, ua);
    }
    if ('error' in r) {
      audit(username, 'login', undefined, 'fehler', { ip: req.ip, anbieter: b.provider === 'jellyfin' ? 'jellyfin' : 'lokal' });
      return reply.code(r.status).send({ error: r.error });
    }
    if (r.challenge !== undefined) {
      reply.setCookie(MFA_COOKIE, r.challenge, { httpOnly: true, sameSite: 'strict', secure: config.cookieSecure, path: '/api/v1/auth', maxAge: CHALLENGE_SEC });
      return { mfa: true };
    }
    reply.setCookie(COOKIE, r.token, { httpOnly: true, sameSite: 'strict', secure: config.cookieSecure, path: '/', maxAge: SESSION_MS / 1000 });
    if (b.provider !== 'jellyfin') audit(r.user.username, 'login', undefined, 'ok', { ip: req.ip });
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
    const kind = accountOf(p.id).kind;
    if (kind !== 'local') {
      return reply.code(400).send({ error: kind === 'jellyfin' ? 'Das Passwort dieses Kontos verwaltet Jellyfin. Bitte dort ändern.' : 'Das Passwort dieses Kontos verwaltet Microsoft. Bitte dort ändern.' });
    }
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
}
