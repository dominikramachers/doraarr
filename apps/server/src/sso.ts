import { audit } from './audit.js';
import { createSession, publicUser } from './auth.js';
import { config } from './config.js';
import { decrypt, sha256 } from './crypto.js';
import { all, get, getSetting, run, setSetting, tx } from './db.js';
import { api as service, loadConnector } from './connectors/index.js';
import { HttpError, requestJson } from './connectors/http.js';
import type { Role } from './perm.js';
import type { IdClaims } from './jwt.js';
import { nowIso, stripSlash } from './util.js';

/**
 * Anmeldung über Jellyfin und Microsoft Entra.
 * Beide sind ab Werk aus und lassen sich erst einschalten, wenn ein Test gelungen ist.
 * Wer sich anmelden darf, steht in der Tabelle identities (provider, subject -> Benutzer).
 */

export const ROLES: Role[] = ['admin', 'manager', 'viewer'];
export const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const CALLBACK_PATH = '/api/v1/auth/microsoft/callback';

export class SsoError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
    this.name = 'SsoError';
  }
}

const flag = (k: string): boolean => getSetting(k, '') === '1';
const setFlag = (k: string, v: boolean): void => setSetting(k, v ? '1' : '0');

// ---- Zustand und Einstellungen ----

export function jfState() {
  const c = loadConnector('jellyfin');
  const tested = !!c && c.enabled && getSetting('sso.jf.tested', '') === c.baseUrl;
  return { connector: !!c && c.enabled, tested, enabled: tested && flag('sso.jf.enabled'), autoAdmins: flag('sso.jf.autoAdmins') };
}

export function setJf(v: { enabled?: boolean; autoAdmins?: boolean }): void {
  if (v.autoAdmins !== undefined) setFlag('sso.jf.autoAdmins', v.autoAdmins);
  if (v.enabled !== undefined) {
    if (v.enabled && !jfState().tested) throw new SsoError('Bitte zuerst die Anmeldung testen', 400);
    setFlag('sso.jf.enabled', v.enabled);
  }
}

function msFingerprint(): string {
  return sha256(['sso.ms.tenant', 'sso.ms.client', 'sso.ms.secret', 'sso.ms.url'].map((k) => getSetting(k, '')).join('|'));
}

export function msState() {
  const tenantId = getSetting('sso.ms.tenant', '');
  const clientId = getSetting('sso.ms.client', '');
  const hasSecret = !!getSetting('sso.ms.secret', '');
  const publicUrl = getSetting('sso.ms.url', '');
  const complete = !!(tenantId && clientId && hasSecret && publicUrl);
  const tested = complete && getSetting('sso.ms.tested', '') === msFingerprint();
  let testInfo: unknown = null;
  try {
    testInfo = JSON.parse(getSetting('sso.ms.testinfo', 'null'));
  } catch {
    /* ignorieren */
  }
  return {
    tenantId,
    clientId,
    hasSecret,
    publicUrl,
    redirectUri: publicUrl ? publicUrl + CALLBACK_PATH : '',
    complete,
    tested,
    enabled: tested && flag('sso.ms.enabled'),
    mode: getSetting('sso.ms.mode', 'released') === 'tenant' ? ('tenant' as const) : ('released' as const),
    defaultRole: getSetting('sso.ms.role', 'viewer') === 'manager' ? ('manager' as const) : ('viewer' as const),
    testInfo: tested ? testInfo : null,
  };
}

export function msSecret(): string | null {
  const enc = getSetting('sso.ms.secret', '');
  if (!enc) return null;
  try {
    return decrypt(enc, config.secretKey);
  } catch {
    return null;
  }
}

export function saveMs(v: {
  tenantId?: string;
  clientId?: string;
  secretEnc?: string;
  publicUrl?: string;
  mode?: 'released' | 'tenant';
  defaultRole?: 'manager' | 'viewer';
  enabled?: boolean;
}): void {
  if (v.tenantId !== undefined) setSetting('sso.ms.tenant', v.tenantId);
  if (v.clientId !== undefined) setSetting('sso.ms.client', v.clientId);
  if (v.secretEnc !== undefined) setSetting('sso.ms.secret', v.secretEnc);
  if (v.publicUrl !== undefined) setSetting('sso.ms.url', v.publicUrl);
  if (v.mode !== undefined) setSetting('sso.ms.mode', v.mode);
  if (v.defaultRole !== undefined) setSetting('sso.ms.role', v.defaultRole);
  if (v.enabled !== undefined) {
    if (v.enabled && !msState().tested) throw new SsoError('Bitte zuerst die Probe-Anmeldung durchführen', 400);
    setFlag('sso.ms.enabled', v.enabled);
  }
}

export function markMsTested(info: { name: string; upn: string; released: boolean; role?: Role }): void {
  setSetting('sso.ms.tested', msFingerprint());
  setSetting('sso.ms.testinfo', JSON.stringify({ ...info, at: nowIso() }));
}

export function providers() {
  return { local: true, jellyfin: jfState().enabled, microsoft: msState().enabled };
}

// ---- Fehlversuche ----

const fails = new Map<string, { n: number; until: number }>();
export const blocked = (key: string): boolean => (fails.get(key)?.until ?? 0) > Date.now();
export function noteFail(key: string): void {
  if (fails.size > 5000) fails.clear();
  const n = (fails.get(key)?.n ?? 0) + 1;
  fails.set(key, { n, until: n >= 5 ? Date.now() + 15 * 60_000 : 0 });
}
export const clearFails = (key: string): void => void fails.delete(key);

// ---- Benutzer ----

function uniqueUsername(base: string, suffix: string): string {
  const b = base.trim().slice(0, 56) || 'benutzer';
  let name = b;
  for (let i = 1; get('SELECT 1 FROM users WHERE username = ?', name); i++) name = i === 1 ? `${b}@${suffix}` : `${b}@${suffix}${i}`;
  return name;
}

export function createSsoUser(provider: string, subject: string, username: string, role: Role, displayName?: string): number {
  return tx(() => {
    const r = run(
      'INSERT INTO users(username, display_name, password_hash, role, created_at) VALUES(?, ?, NULL, ?, ?)',
      uniqueUsername(username, provider.split('-')[0]),
      displayName ?? null,
      role,
      nowIso(),
    );
    const id = Number(r.lastInsertRowid);
    run('INSERT INTO identities(provider, subject, user_id) VALUES(?, ?, ?)', provider, subject, id);
    return id;
  });
}

export function startSession(userId: number, ip: string, ua: string) {
  const u = get<{ id: number; username: string; display_name: string | null; role: Role; disabled: number }>(
    'SELECT id, username, display_name, role, disabled FROM users WHERE id = ?',
    userId,
  );
  if (!u || u.disabled) throw new SsoError('Dieses Konto ist gesperrt', 403);
  run('UPDATE users SET last_login = ? WHERE id = ?', nowIso(), u.id);
  return { token: createSession(u.id, ip, ua), user: publicUser(u) };
}

function activeAdmins(exceptId: number): number {
  return get<{ c: number }>("SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND disabled = 0 AND id <> ?", exceptId)?.c ?? 0;
}

export function listReleased() {
  return all<{ id: number; username: string; displayName: string | null; role: Role; disabled: number; lastLogin: string | null; provider: string; subject: string }>(
    `SELECT u.id, u.username, u.display_name AS displayName, u.role, u.disabled, u.last_login AS lastLogin, i.provider, i.subject
       FROM identities i JOIN users u ON u.id = i.user_id
      WHERE i.provider IN ('jellyfin', 'microsoft', 'microsoft-pending')
      ORDER BY u.username COLLATE NOCASE`,
  ).map((r) => ({ ...r, pending: r.provider === 'microsoft-pending', provider: r.provider === 'jellyfin' ? 'jellyfin' : 'microsoft' }));
}

export function removeRelease(userId: number): string {
  const u = get<{ username: string; role: Role }>(
    "SELECT u.username, u.role FROM users u WHERE u.id = ? AND EXISTS (SELECT 1 FROM identities i WHERE i.user_id = u.id AND i.provider IN ('jellyfin','microsoft','microsoft-pending'))",
    userId,
  );
  if (!u) throw new SsoError('Freigabe nicht gefunden', 404);
  if (u.role === 'admin' && activeAdmins(userId) === 0) throw new SsoError('Es muss mindestens ein aktiver Admin bleiben', 400);
  run('DELETE FROM users WHERE id = ?', userId);
  return u.username;
}

// ---- Jellyfin ----

const JF_AUTH = 'MediaBrowser Client="DORAarr", Device="DORAarr", DeviceId="doraarr", Version="1"';
/** Jellyfin liefert IDs je nach Version mit oder ohne Bindestriche. */
export const jfId = (s: string): string => s.replace(/-/g, '').toLowerCase();

export interface JfUser {
  id: string;
  name: string;
  admin: boolean;
}

export async function jfAuthenticate(username: string, password: string): Promise<JfUser> {
  const c = loadConnector('jellyfin');
  if (!c || !c.enabled) throw new SsoError('Jellyfin ist in DORAarr nicht verbunden (Einstellungen, Konnektoren)', 503);
  const base = stripSlash(c.baseUrl);
  try {
    const r = await requestJson(base + '/Users/AuthenticateByName', {
      method: 'POST',
      headers: { Authorization: JF_AUTH },
      body: { Username: username, Pw: password },
      timeoutMs: 10000,
    });
    const u = r.data?.User;
    if (!u?.Id) throw new SsoError('Unerwartete Antwort von Jellyfin', 502);
    const token = r.data?.AccessToken;
    if (typeof token === 'string' && token) {
      // Die Sitzung wird nur für die Prüfung gebraucht und gleich wieder beendet.
      requestJson(base + '/Sessions/Logout', { method: 'POST', headers: { Authorization: `MediaBrowser Token="${token}"` }, timeoutMs: 5000 }).catch(() => {});
    }
    return { id: jfId(String(u.Id)), name: String(u.Name ?? username), admin: u.Policy?.IsAdministrator === true };
  } catch (e) {
    if (e instanceof SsoError) throw e;
    if (e instanceof HttpError && [400, 401, 403].includes(e.status)) throw new SsoError('Benutzername oder Passwort falsch', 401);
    throw new SsoError('Jellyfin ist nicht erreichbar', 502);
  }
}

function identityUser(provider: string, subject: string): { id: number; role: Role } | undefined {
  return get<{ id: number; role: Role }>(
    'SELECT u.id, u.role FROM identities i JOIN users u ON u.id = i.user_id WHERE i.provider = ? AND i.subject = ?',
    provider,
    subject,
  );
}

export async function jellyfinLogin(username: string, password: string, ip: string, ua: string) {
  if (!jfState().enabled) throw new SsoError('Die Anmeldung über Jellyfin ist nicht aktiviert', 403);
  const key = `jf|${ip}|${username.toLowerCase()}`;
  if (blocked(key)) throw new SsoError('Zu viele Fehlversuche, bitte später erneut versuchen', 429);
  let a: JfUser;
  try {
    a = await jfAuthenticate(username, password);
  } catch (e) {
    if (e instanceof SsoError && e.status === 401) noteFail(key);
    throw e;
  }
  let id = identityUser('jellyfin', a.id)?.id;
  if (id === undefined && a.admin && jfState().autoAdmins) id = createSsoUser('jellyfin', a.id, a.name, 'admin', a.name);
  if (id === undefined) {
    audit(a.name, 'login.jellyfin', undefined, 'nicht freigegeben', { ip });
    throw new SsoError('Dein Jellyfin-Konto ist für DORAarr nicht freigegeben. Bitte einen Admin um die Freigabe.', 403);
  }
  clearFails(key);
  const s = startSession(id, ip, ua);
  audit(s.user.username, 'login.jellyfin', undefined, 'ok', { ip });
  return s;
}

/** Probe aus dem Assistenten: prüft Zugangsdaten gegen Jellyfin, legt aber nichts an und startet keine Sitzung. */
export async function jellyfinTest(username: string, password: string, ip: string) {
  const key = `jftest|${ip}`;
  if (blocked(key)) throw new SsoError('Zu viele Fehlversuche, bitte später erneut versuchen', 429);
  let a: JfUser;
  try {
    a = await jfAuthenticate(username, password);
  } catch (e) {
    if (e instanceof SsoError && e.status === 401) noteFail(key);
    throw e;
  }
  const c = loadConnector('jellyfin');
  if (c) setSetting('sso.jf.tested', c.baseUrl);
  const rel = identityUser('jellyfin', a.id);
  return { name: a.name, admin: a.admin, role: rel?.role ?? null, viaAutoAdmin: !rel && a.admin && jfState().autoAdmins };
}

export async function jellyfinUsers() {
  const r = await service('jellyfin', '/Users', { timeoutMs: 10000 });
  const list = Array.isArray(r.data) ? (r.data as Array<{ Id?: string; Name?: string; Policy?: { IsAdministrator?: boolean; IsDisabled?: boolean } }>) : [];
  const released = new Map(listReleased().filter((x) => x.provider === 'jellyfin').map((x) => [x.subject, x]));
  return list
    .filter((u) => u.Id)
    .map((u) => {
      const id = jfId(String(u.Id));
      const rel = released.get(id);
      return { id, name: String(u.Name ?? ''), admin: u.Policy?.IsAdministrator === true, disabled: u.Policy?.IsDisabled === true, released: rel ? rel.role : null, userId: rel?.id ?? null };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function releaseJellyfin(rawId: string, role: Role): Promise<{ id: number; name: string }> {
  const id = jfId(rawId);
  if (!/^[0-9a-f]{32}$/.test(id)) throw new SsoError('Ungültige Jellyfin-Benutzerkennung', 400);
  if (identityUser('jellyfin', id)) throw new SsoError('Dieser Benutzer ist schon freigegeben', 409);
  let name = '';
  try {
    name = String((await service('jellyfin', `/Users/${id}`, { timeoutMs: 10000 })).data?.Name ?? '');
  } catch {
    throw new SsoError('Der Jellyfin-Benutzer wurde nicht gefunden', 404);
  }
  if (!name) throw new SsoError('Der Jellyfin-Benutzer wurde nicht gefunden', 404);
  return { id: createSsoUser('jellyfin', id, name, role, name), name };
}

// ---- Microsoft ----

export function releaseMicrosoft(upn: string, role: Role): { id: number; name: string } {
  const u = upn.trim().toLowerCase();
  if (u.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(u)) throw new SsoError('Bitte die Anmeldeadresse eingeben, zum Beispiel name@firma.de', 400);
  if (get("SELECT 1 FROM identities WHERE provider = 'microsoft-pending' AND subject = ?", u)) throw new SsoError('Diese Adresse ist schon freigegeben', 409);
  return { id: createSsoUser('microsoft-pending', u, u, role), name: u };
}

function candidates(c: IdClaims): string[] {
  return [c.preferred_username, c.email].filter((x): x is string => typeof x === 'string' && x.includes('@')).map((x) => x.toLowerCase());
}

/** Gibt es für dieses Microsoft-Konto eine Freigabe? (ändert nichts) */
export function findMicrosoft(c: IdClaims): { released: boolean; role?: Role } {
  const known = identityUser('microsoft', `${c.tid.toLowerCase()}:${c.oid.toLowerCase()}`);
  if (known) return { released: true, role: known.role };
  for (const upn of candidates(c)) {
    const p = identityUser('microsoft-pending', upn);
    if (p) return { released: true, role: p.role };
  }
  if (msState().mode === 'tenant') return { released: true, role: msState().defaultRole };
  return { released: false };
}

/** Findet das Konto, verknüpft eine Vorab-Freigabe beim ersten Login oder legt es an (nur im Modus „ganzes Verzeichnis“). */
export function resolveMicrosoft(c: IdClaims): number | undefined {
  const subject = `${c.tid.toLowerCase()}:${c.oid.toLowerCase()}`;
  const known = identityUser('microsoft', subject);
  if (known) return known.id;
  for (const upn of candidates(c)) {
    const p = identityUser('microsoft-pending', upn);
    if (p) {
      tx(() => {
        run("DELETE FROM identities WHERE provider = 'microsoft-pending' AND subject = ?", upn);
        run('INSERT INTO identities(provider, subject, user_id) VALUES(?, ?, ?)', 'microsoft', subject, p.id);
      });
      return p.id;
    }
  }
  const s = msState();
  if (s.mode === 'tenant') {
    const upn = candidates(c)[0] ?? subject;
    return createSsoUser('microsoft', subject, upn, s.defaultRole, c.name);
  }
  return undefined;
}
