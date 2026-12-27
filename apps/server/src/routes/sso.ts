import type { FastifyInstance, FastifyReply } from 'fastify';
import { audit } from '../audit.js';
import { COOKIE, SESSION_MS } from '../auth.js';
import { config } from '../config.js';
import { encrypt } from '../crypto.js';
import { CHALLENGE_SEC, MFA_COOKIE } from '../mfa.js';
import { OIDC_COOKIE, finishMicrosoft, friendlyMsError, startMicrosoft, takeState } from '../oidc.js';
import type { Role } from '../perm.js';
import {
  GUID,
  ROLES,
  SsoError,
  findMicrosoft,
  jellyfinTest,
  jellyfinUsers,
  jfState,
  listReleased,
  markMsTested,
  msState,
  releaseJellyfin,
  releaseMicrosoft,
  removeRelease,
  resolveMicrosoft,
  saveMs,
  setJf,
  startSession,
} from '../sso.js';
import { errMsg, str } from '../util.js';

const admin = { config: { perm: 'admin' as const } };
const pub = { config: { perm: 'public' as const } };
const CB = '/api/v1/auth/microsoft';

function fail(reply: FastifyReply, e: unknown) {
  if (e instanceof SsoError) return reply.code(e.status).send({ error: e.message });
  throw e;
}

function publicUrl(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  try {
    const u = new URL(v.trim());
    const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) return undefined;
    return u.origin;
  } catch {
    return undefined;
  }
}

export async function ssoRoutes(app: FastifyInstance): Promise<void> {
  // ---- Verwaltung (Admin) ----
  app.get('/api/v1/auth/sso', admin, async () => ({ jellyfin: jfState(), microsoft: msState(), released: listReleased() }));

  app.get('/api/v1/auth/sso/jellyfin/users', admin, async () => {
    try {
      return { ok: true, users: await jellyfinUsers() };
    } catch (e) {
      return { ok: false, error: errMsg(e) };
    }
  });

  app.put('/api/v1/auth/sso/jellyfin', admin, async (req, reply) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    try {
      setJf({ autoAdmins: typeof b.autoAdmins === 'boolean' ? b.autoAdmins : undefined, enabled: typeof b.enabled === 'boolean' ? b.enabled : undefined });
    } catch (e) {
      return fail(reply, e);
    }
    audit(req.principal?.name, 'sso.jellyfin', undefined, 'ok', { enabled: b.enabled, autoAdmins: b.autoAdmins });
    return { ok: true };
  });

  app.post('/api/v1/auth/sso/jellyfin/test', admin, async (req, reply) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const username = str(b.username, 100)?.trim() ?? '';
    const password = str(b.password, 200) ?? '';
    if (!username || !password) return reply.code(400).send({ error: 'Benutzername und Passwort erforderlich' });
    try {
      const r = await jellyfinTest(username, password, req.ip);
      audit(req.principal?.name, 'sso.jellyfin.test', r.name, 'ok');
      return r;
    } catch (e) {
      return fail(reply, e);
    }
  });

  app.put('/api/v1/auth/sso/microsoft', admin, async (req, reply) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const v: Parameters<typeof saveMs>[0] = {};
    if (b.tenantId !== undefined) {
      const t = str(b.tenantId, 60)?.trim().toLowerCase();
      if (!t || !GUID.test(t)) return reply.code(400).send({ error: 'Die Verzeichnis-ID ist eine Kennung im Format xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx' });
      v.tenantId = t;
    }
    if (b.clientId !== undefined) {
      const c = str(b.clientId, 60)?.trim().toLowerCase();
      if (!c || !GUID.test(c)) return reply.code(400).send({ error: 'Die Anwendungs-ID (Client-ID) ist eine Kennung im Format xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx' });
      v.clientId = c;
    }
    if (typeof b.clientSecret === 'string' && b.clientSecret.trim() !== '') {
      if (b.clientSecret.length > 300) return reply.code(400).send({ error: 'Das Client-Geheimnis ist zu lang' });
      v.secretEnc = encrypt(b.clientSecret.trim(), config.secretKey);
    }
    if (b.publicUrl !== undefined) {
      const u = publicUrl(b.publicUrl);
      if (!u) return reply.code(400).send({ error: 'Die Adresse von Managarr muss mit https:// beginnen (Entra erlaubt http nur für localhost)' });
      v.publicUrl = u;
    }
    if (b.mode !== undefined) {
      if (b.mode !== 'released' && b.mode !== 'tenant') return reply.code(400).send({ error: 'Ungültiger Modus' });
      v.mode = b.mode;
    }
    if (b.defaultRole !== undefined) {
      if (b.defaultRole !== 'manager' && b.defaultRole !== 'viewer') return reply.code(400).send({ error: 'Neue Konten können nur Verwalter oder Betrachter werden' });
      v.defaultRole = b.defaultRole;
    }
    if (typeof b.enabled === 'boolean') v.enabled = b.enabled;
    try {
      const { enabled, ...rest } = v;
      saveMs(rest);
      if (enabled !== undefined) saveMs({ enabled });
    } catch (e) {
      return fail(reply, e);
    }
    audit(req.principal?.name, 'sso.microsoft', undefined, 'ok', { enabled: v.enabled, mode: v.mode, geaendert: Object.keys(v).filter((k) => k !== 'secretEnc') });
    return { ok: true };
  });

  app.post('/api/v1/auth/sso/release', admin, async (req, reply) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const role = str(b.role, 20) ?? 'viewer';
    if (!ROLES.includes(role as Role)) return reply.code(400).send({ error: 'Ungültige Rolle' });
    try {
      const r =
        b.provider === 'jellyfin'
          ? await releaseJellyfin(String(b.jellyfinId ?? ''), role as Role)
          : b.provider === 'microsoft'
            ? releaseMicrosoft(String(b.upn ?? ''), role as Role)
            : undefined;
      if (!r) return reply.code(400).send({ error: 'Unbekannter Anbieter' });
      audit(req.principal?.name, 'sso.freigeben', `${String(b.provider)}:${r.name}`, 'ok', { role });
      return { id: r.id };
    } catch (e) {
      return fail(reply, e);
    }
  });

  app.delete('/api/v1/auth/sso/release/:id', admin, async (req, reply) => {
    try {
      const name = removeRelease(Number((req.params as { id: string }).id));
      audit(req.principal?.name, 'sso.freigabe.entfernen', name, 'ok');
      return { ok: true };
    } catch (e) {
      return fail(reply, e);
    }
  });

  // ---- Microsoft: Anmeldung (Browser-Weiterleitungen) ----
  app.get(`${CB}/start`, pub, async (req, reply) => {
    const test = (req.query as { mode?: string }).mode === 'test';
    const to = (msg: string) => reply.code(302).header('Location', `${test ? '/#/einstellungen?tab=anmeldung&' : '/?'}sso_error=${encodeURIComponent(msg)}`).send();
    if (test) {
      const p = req.principal;
      if (!p || p.kind !== 'user' || p.role !== 'admin') return to('Die Probe-Anmeldung dürfen nur Admins starten. Bitte zuerst anmelden.');
    } else if (!msState().enabled) {
      return to('Die Anmeldung über Microsoft ist nicht aktiviert');
    }
    try {
      const url = startMicrosoft(test);
      const state = new URL(url).searchParams.get('state') ?? '';
      reply.setCookie(OIDC_COOKIE, state, { httpOnly: true, sameSite: 'lax', secure: config.cookieSecure, path: CB, maxAge: 600 });
      return reply.code(302).header('Location', url).send();
    } catch (e) {
      return to(errMsg(e));
    }
  });

  app.get(`${CB}/callback`, pub, async (req, reply) => {
    const q = (req.query ?? {}) as Record<string, string | undefined>;
    const bound = req.cookies?.[OIDC_COOKIE];
    reply.clearCookie(OIDC_COOKIE, { path: CB });
    const p = takeState(q.state);
    const test = p?.test === true;
    const go = (params: string) => reply.code(302).header('Location', `${test ? '/#/einstellungen?tab=anmeldung&' : '/?'}${params}`).send();
    const err = (msg: string) => go('sso_error=' + encodeURIComponent(msg));

    if (!p || !bound || bound !== q.state) return err('Die Anmeldung ist abgelaufen oder gehört nicht zu diesem Browser. Bitte erneut versuchen.');
    if (q.error) return err(friendlyMsError(q.error_description ?? q.error));
    if (!q.code) return err('Microsoft hat keinen Code geliefert');

    try {
      const claims = await finishMicrosoft(p, q.code);
      const upn = claims.preferred_username ?? claims.email ?? claims.oid;
      if (test) {
        const f = findMicrosoft(claims);
        markMsTested({ name: claims.name ?? upn, upn, released: f.released, role: f.role });
        audit(req.principal?.name, 'sso.microsoft.test', upn, 'ok');
        return go('sso_ok=1');
      }
      const id = resolveMicrosoft(claims);
      if (id === undefined) {
        audit(upn, 'login.microsoft', undefined, 'nicht freigegeben', { ip: req.ip });
        return err(`Dein Microsoft-Konto (${upn}) ist für Managarr nicht freigegeben. Bitte einen Admin um die Freigabe.`);
      }
      const s = startSession(id, req.ip, String(req.headers['user-agent'] ?? '').slice(0, 200));
      if (s.challenge !== undefined) {
        reply.setCookie(MFA_COOKIE, s.challenge, { httpOnly: true, sameSite: 'lax', secure: config.cookieSecure, path: '/api/v1/auth', maxAge: CHALLENGE_SEC });
        return reply.code(302).header('Location', '/?mfa=1').send();
      }
      // Lax statt Strict: Der Browser kommt von login.microsoftonline.com zurück, Strict-Cookies würden dabei nicht mitgeschickt.
      reply.setCookie(COOKIE, s.token, { httpOnly: true, sameSite: 'lax', secure: config.cookieSecure, path: '/', maxAge: SESSION_MS / 1000 });
      audit(s.user.username, 'login.microsoft', undefined, 'ok', { ip: req.ip });
      return reply.code(302).header('Location', '/').send();
    } catch (e) {
      audit(undefined, 'login.microsoft', undefined, 'fehler', { ip: req.ip, grund: errMsg(e).slice(0, 120) });
      return err(e instanceof SsoError ? e.message : 'Die Anmeldung über Microsoft ist fehlgeschlagen');
    }
  });
}
