import type { FastifyInstance, FastifyRequest } from 'fastify';
import { get, run } from './db.js';
import { hashPassword, randomToken, sha256, verifyPassword } from './crypto.js';
import { blocked, clearFails, noteFail } from './lockout.js';
import { issueLogin, mustSetup, type Issued } from './mfa.js';
import { allowed, type Perm, type Principal, type Role } from './perm.js';

declare module 'fastify' {
  interface FastifyRequest {
    principal?: Principal;
  }
  interface FastifyContextConfig {
    perm?: Perm;
  }
}

export const COOKIE = 'managarr_session';
export const SESSION_MS = 14 * 24 * 3600 * 1000;
/** Höchstdauer ab Anmeldung, auch bei laufender Nutzung */
export const MAX_SESSION_MS = 30 * 24 * 3600 * 1000;
/** Diese Wege bleiben offen, solange ein Admin MFA noch einrichten muss */
const MFA_SETUP_OK = /^\/api\/v1\/auth\/(mfa(\/(setup|confirm))?|logout|account|password)$/;
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const iso = (ms: number): string => new Date(ms).toISOString();

interface UserRow {
  id: number;
  username: string;
  display_name: string | null;
  password_hash: string | null;
  role: Role;
  disabled: number;
}

export function publicUser(u: Pick<UserRow, 'id' | 'username' | 'display_name' | 'role'>) {
  return { id: u.id, username: u.username, displayName: u.display_name, role: u.role };
}

export function userById(id: number) {
  const r = get<UserRow>('SELECT id, username, display_name, password_hash, role, disabled FROM users WHERE id = ?', id);
  return r ? publicUser(r) : undefined;
}

export async function createUser(username: string, password: string, role: Role, displayName?: string): Promise<number> {
  const hash = await hashPassword(password);
  const r = run(
    'INSERT INTO users(username, display_name, password_hash, role, created_at) VALUES(?, ?, ?, ?, ?)',
    username,
    displayName ?? null,
    hash,
    role,
    iso(Date.now()),
  );
  return Number(r.lastInsertRowid);
}

/** Setzt das Passwort und beendet alle Sitzungen des Benutzers (außer keepTokenHash). */
export async function setPassword(id: number, password: string, keepTokenHash = ''): Promise<void> {
  run('UPDATE users SET password_hash = ? WHERE id = ?', await hashPassword(password), id);
  run('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?', id, keepTokenHash);
}

export function createSession(userId: number, ip: string, ua: string): string {
  const token = randomToken(32);
  const now = Date.now();
  run(
    'INSERT INTO sessions(token_hash, user_id, created_at, last_seen, expires_at, ip, user_agent) VALUES(?, ?, ?, ?, ?, ?, ?)',
    sha256(token),
    userId,
    iso(now),
    iso(now),
    iso(now + SESSION_MS),
    ip,
    ua,
  );
  return token;
}

export function deleteSession(token: string): void {
  run('DELETE FROM sessions WHERE token_hash = ?', sha256(token));
}

export function purgeSessions(): void {
  run('DELETE FROM sessions WHERE expires_at < ?', iso(Date.now()));
}

function resolveSession(token: string): Principal | undefined {
  const h = sha256(token);
  const r = get<{ created_at: string; expires_at: string; last_seen: string; id: number; username: string; role: Role; disabled: number }>(
    'SELECT s.created_at, s.expires_at, s.last_seen, u.id, u.username, u.role, u.disabled FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?',
    h,
  );
  if (!r || r.disabled || r.expires_at < iso(Date.now())) return undefined;
  const now = Date.now();
  const end = Date.parse(r.created_at) + MAX_SESSION_MS;
  if (now > end) return undefined;
  if (now - Date.parse(r.last_seen) > 60_000) {
    run('UPDATE sessions SET last_seen = ?, expires_at = ? WHERE token_hash = ?', iso(now), iso(Math.min(now + SESSION_MS, end)), h);
  }
  return { kind: 'user', id: r.id, name: r.username, role: r.role };
}

function resolveToken(token: string): Principal | undefined {
  const r = get<{ id: number; name: string; scope: 'monitor' | 'read'; last_used: string | null }>(
    'SELECT id, name, scope, last_used FROM api_tokens WHERE token_hash = ?',
    sha256(token),
  );
  if (!r) return undefined;
  if (!r.last_used || Date.now() - Date.parse(r.last_used) > 60_000) {
    run('UPDATE api_tokens SET last_used = ? WHERE id = ?', iso(Date.now()), r.id);
  }
  return { kind: 'token', id: r.id, name: r.name, scope: r.scope };
}

function bearer(req: FastifyRequest): string | undefined {
  const h = req.headers.authorization;
  if (h && h.toLowerCase().startsWith('bearer ')) return h.slice(7).trim();
  return undefined;
}

/** Prüft jede Anfrage an /api und /metrics gegen die Berechtigung der Route (Standard: admin). */
export function registerAuth(app: FastifyInstance): void {
  app.addHook('onRequest', async (req, reply) => {
    const path = req.url.split('?')[0];
    if (!path.startsWith('/api/') && path !== '/metrics') return;
    const perm: Perm = req.routeOptions.config?.perm ?? 'admin';

    let p: Principal | undefined;
    const cookieToken = req.cookies?.[COOKIE];
    if (cookieToken) p = resolveSession(cookieToken);
    if (!p) {
      const q = (req.query ?? {}) as Record<string, unknown>;
      const t = bearer(req) ?? (perm === 'monitor' && typeof q.token === 'string' ? q.token : undefined);
      if (t) p = resolveToken(t);
    }
    req.principal = p;

    if (perm === 'public') return;
    if (!p) return reply.code(401).send({ error: 'Nicht angemeldet' });
    if (!allowed(p, perm)) return reply.code(403).send({ error: 'Keine Berechtigung' });
    if (p.kind === 'user' && mustSetup(p.id, p.role) && !MFA_SETUP_OK.test(path)) {
      return reply.code(403).send({ error: 'Bitte zuerst den zweiten Faktor (MFA) einrichten' });
    }
    if (p.kind === 'user' && !SAFE_METHODS.has(req.method) && req.headers['x-managarr'] !== '1') {
      return reply.code(403).send({ error: 'CSRF-Prüfung fehlgeschlagen' });
    }
  });
}

// ---- Anmeldung (lokal) mit Sperre nach Fehlversuchen ----

let dummy: string | undefined;

async function dummyHash(): Promise<string> {
  dummy ??= await hashPassword('managarr-dummy-password');
  return dummy;
}

export async function loginLocal(
  username: string,
  password: string,
  ip: string,
  ua: string,
): Promise<Issued | { error: string; status: number }> {
  const key = `${ip}|${username.toLowerCase()}`;
  const account = `acc|${username.toLowerCase()}`;
  if (blocked(key) || blocked(account)) return { error: 'Zu viele Fehlversuche, bitte später erneut versuchen', status: 429 };

  const u = get<UserRow>('SELECT id, username, display_name, password_hash, role, disabled FROM users WHERE username = ?', username);
  const ok = await verifyPassword(password, u?.password_hash ?? (await dummyHash()));
  if (!u || !u.password_hash || !ok || u.disabled) {
    noteFail(key);
    noteFail(account, 20);
    return { error: 'Benutzername oder Passwort falsch', status: 401 };
  }
  clearFails(key);
  clearFails(account);
  run('UPDATE users SET last_login = ? WHERE id = ?', iso(Date.now()), u.id);
  return issueLogin(publicUser(u), ip, ua);
}

/** Legt beim ersten Start ein Admin-Konto an (Passwort aus ADMIN_PASSWORD oder zufällig, einmalig im Protokoll). */
export async function ensureBootstrapAdmin(): Promise<void> {
  const n = get<{ c: number }>('SELECT COUNT(*) AS c FROM users')?.c ?? 0;
  if (n > 0) return;
  const name = process.env.ADMIN_USER || 'admin';
  let pw = process.env.ADMIN_PASSWORD ?? '';
  let generated = false;
  if (pw.length < 12) {
    pw = randomToken(12);
    generated = true;
  }
  await createUser(name, pw, 'admin', 'Administrator');
  if (generated) {
    console.log(`[managarr] Erstes Admin-Konto angelegt. Benutzer: ${name}  Passwort: ${pw}  (bitte nach der Anmeldung ändern)`);
  } else {
    console.log(`[managarr] Erstes Admin-Konto "${name}" angelegt (Passwort aus ADMIN_PASSWORD).`);
  }
}
