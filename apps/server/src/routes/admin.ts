import type { FastifyInstance } from 'fastify';
import { audit, auditActors, queryAudit, retentionDays, setRetentionDays } from '../audit.js';
import { createUser, setPassword } from '../auth.js';
import { all, get, run } from '../db.js';
import { randomToken, sha256 } from '../crypto.js';
import { IDS, META, isConnectorId, loadConnector, probe, saveConnector } from '../connectors/index.js';
import { nowIso, str, stripSlash } from '../util.js';

const ROLES = ['admin', 'manager', 'viewer'];

function cleanUrl(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  try {
    const u = new URL(v.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return stripSlash(u.origin + u.pathname);
  } catch {
    return null;
  }
}

function activeAdmins(exceptId: number): number {
  return get<{ c: number }>("SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND disabled = 0 AND id <> ?", exceptId)?.c ?? 0;
}

export async function adminRoutes(app: FastifyInstance): Promise<void> {
  // ---- Konnektoren ----
  app.get('/api/v1/connectors', { config: { perm: 'admin' } }, async () =>
    IDS.map((id) => {
      const c = loadConnector(id);
      return {
        id,
        label: META[id].label,
        defaultUrl: META[id].defaultUrl,
        keyHelp: META[id].keyHelp,
        baseUrl: c?.baseUrl ?? '',
        hasKey: !!c?.apiKey,
        enabled: c?.enabled ?? false,
        configured: !!c,
      };
    }),
  );

  app.put('/api/v1/connectors/:id', { config: { perm: 'admin' } }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    if (!isConnectorId(id)) return reply.code(404).send({ error: 'Unbekannter Konnektor' });
    const b = (req.body ?? {}) as Record<string, unknown>;
    const baseUrl = cleanUrl(b.baseUrl);
    if (!baseUrl) return reply.code(400).send({ error: 'Ungültige Adresse (http:// oder https://)' });
    const apiKey = b.apiKey === undefined ? undefined : str(b.apiKey, 500);
    if (b.apiKey !== undefined && apiKey === undefined) return reply.code(400).send({ error: 'Ungültiger Schlüssel' });
    saveConnector(id, { baseUrl, apiKey, enabled: b.enabled !== false });
    audit(req.principal?.name, 'konnektor.speichern', id, 'ok');
    return { ok: true };
  });

  app.post('/api/v1/connectors/:id/test', { config: { perm: 'admin' } }, async (req, reply) => {
    const id = (req.params as { id: string }).id;
    if (!isConnectorId(id)) return reply.code(404).send({ error: 'Unbekannter Konnektor' });
    return probe(id);
  });

  // ---- Benutzer ----
  app.get('/api/v1/users', { config: { perm: 'admin' } }, async () =>
    all('SELECT id, username, display_name AS displayName, role, disabled, created_at AS createdAt, last_login AS lastLogin, (SELECT enabled FROM mfa WHERE mfa.user_id = users.id) AS mfa FROM users ORDER BY username'),
  );

  app.post('/api/v1/users', { config: { perm: 'admin' } }, async (req, reply) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const username = str(b.username, 64)?.trim() ?? '';
    const password = str(b.password, 200) ?? '';
    const role = str(b.role, 20) ?? 'viewer';
    if (!/^[a-zA-Z0-9._@-]{3,64}$/.test(username)) return reply.code(400).send({ error: 'Benutzername: 3 bis 64 Zeichen (Buchstaben, Ziffern, . _ @ -)' });
    if (password.length < 12) return reply.code(400).send({ error: 'Das Passwort braucht mindestens 12 Zeichen' });
    if (!ROLES.includes(role)) return reply.code(400).send({ error: 'Ungültige Rolle' });
    try {
      const id = await createUser(username, password, role as 'admin' | 'manager' | 'viewer', str(b.displayName, 100));
      audit(req.principal?.name, 'benutzer.anlegen', username, 'ok', { role });
      return { id };
    } catch {
      return reply.code(409).send({ error: 'Benutzername ist schon vergeben' });
    }
  });

  app.patch('/api/v1/users/:id', { config: { perm: 'admin' } }, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const u = get<{ username: string; role: string }>('SELECT username, role FROM users WHERE id = ?', id);
    if (!u) return reply.code(404).send({ error: 'Benutzer nicht gefunden' });
    const b = (req.body ?? {}) as Record<string, unknown>;
    const role = b.role === undefined ? u.role : (str(b.role, 20) ?? '');
    if (!ROLES.includes(role)) return reply.code(400).send({ error: 'Ungültige Rolle' });
    const disabled = b.disabled === undefined ? undefined : b.disabled === true;
    const losesAdmin = u.role === 'admin' && (role !== 'admin' || disabled === true);
    if (losesAdmin && activeAdmins(id) === 0) return reply.code(400).send({ error: 'Es muss mindestens ein aktiver Admin bleiben' });
    if (typeof b.password === 'string') {
      if (b.password.length < 12) return reply.code(400).send({ error: 'Das Passwort braucht mindestens 12 Zeichen' });
      await setPassword(id, b.password);
    }
    run('UPDATE users SET role = ?, disabled = COALESCE(?, disabled), display_name = COALESCE(?, display_name) WHERE id = ?', role, disabled === undefined ? null : disabled ? 1 : 0, str(b.displayName, 100) ?? null, id);
    if (disabled) run('DELETE FROM sessions WHERE user_id = ?', id);
    audit(req.principal?.name, 'benutzer.aendern', u.username, 'ok', { role, disabled, passwort: typeof b.password === 'string' });
    return { ok: true };
  });

  app.delete('/api/v1/users/:id', { config: { perm: 'admin' } }, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const u = get<{ username: string; role: string }>('SELECT username, role FROM users WHERE id = ?', id);
    if (!u) return reply.code(404).send({ error: 'Benutzer nicht gefunden' });
    if (req.principal?.kind === 'user' && req.principal.id === id) return reply.code(400).send({ error: 'Das eigene Konto lässt sich nicht löschen' });
    if (u.role === 'admin' && activeAdmins(id) === 0) return reply.code(400).send({ error: 'Es muss mindestens ein aktiver Admin bleiben' });
    run('DELETE FROM users WHERE id = ?', id);
    audit(req.principal?.name, 'benutzer.loeschen', u.username, 'ok');
    return { ok: true };
  });

  // ---- API-Tokens (Zabbix, Skripte) ----
  app.get('/api/v1/tokens', { config: { perm: 'admin' } }, async () =>
    all('SELECT id, name, scope, created_at AS createdAt, last_used AS lastUsed FROM api_tokens ORDER BY id'),
  );

  app.post('/api/v1/tokens', { config: { perm: 'admin' } }, async (req, reply) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const name = str(b.name, 80)?.trim() ?? '';
    const scope = str(b.scope, 20) ?? 'monitor';
    if (!name) return reply.code(400).send({ error: 'Name erforderlich' });
    if (scope !== 'monitor' && scope !== 'read') return reply.code(400).send({ error: 'Ungültiger Bereich' });
    const token = 'dr_' + randomToken(24);
    run('INSERT INTO api_tokens(name, token_hash, scope, created_by, created_at) VALUES(?, ?, ?, ?, ?)', name, sha256(token), scope, req.principal?.id ?? null, nowIso());
    audit(req.principal?.name, 'token.anlegen', name, 'ok', { scope });
    return { token, note: 'Wird nur jetzt angezeigt' };
  });

  app.delete('/api/v1/tokens/:id', { config: { perm: 'admin' } }, async (req) => {
    const id = Number((req.params as { id: string }).id);
    run('DELETE FROM api_tokens WHERE id = ?', id);
    audit(req.principal?.name, 'token.loeschen', String(id), 'ok');
    return { ok: true };
  });

  // ---- Audit-Log: Suche, Blättern, Aufbewahrung ----
  app.get('/api/v1/audit', { config: { perm: 'admin' } }, async (req) => {
    const q = req.query as Record<string, string | undefined>;
    const limit = Math.min(Math.max(Number(q.limit) || 100, 1), 500);
    const before = q.before !== undefined && /^[0-9]+$/.test(q.before) ? Number(q.before) : undefined;
    const res = queryAudit({
      limit,
      before,
      q: str(q.q, 100)?.trim() || undefined,
      result: str(q.result, 30),
      actor: str(q.actor, 100),
    });
    return { ...res, actors: auditActors(), retentionDays: retentionDays() };
  });

  app.put('/api/v1/audit/retention', { config: { perm: 'admin' } }, async (req, reply) => {
    const days = Number(((req.body ?? {}) as { days?: unknown }).days);
    if (!setRetentionDays(days)) return reply.code(400).send({ error: 'Ungültige Frist' });
    audit(req.principal?.name, 'protokoll.frist', days === 0 ? 'unbegrenzt' : `${days} Tage`, 'ok');
    return { ok: true, retentionDays: days };
  });
}
