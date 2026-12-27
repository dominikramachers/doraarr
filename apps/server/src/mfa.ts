import { createSession, publicUser } from './auth.js';
import { config } from './config.js';
import { decrypt, encrypt, randomToken, sha256 } from './crypto.js';
import { get, getSetting, run, setSetting } from './db.js';
import { blocked, clearFails, noteFail } from './lockout.js';
import type { Role } from './perm.js';
import { matchTotp, newRecoveryCodes, newSecret, normalizeRecovery, otpauthUrl } from './totp.js';
import { nowIso } from './util.js';

/** Zweiter Faktor (TOTP) je Benutzer, unabhängig von der Anmeldeart. Ohne gültigen Code entsteht keine Sitzung. */

export const MFA_COOKIE = 'managarr_mfa';
export const CHALLENGE_SEC = 300;
const MAX_TRIES = 5;

interface MfaRow {
  secret_enc: string;
  enabled: number;
  last_step: number;
  recovery: string;
}

const load = (userId: number) => get<MfaRow>('SELECT secret_enc, enabled, last_step, recovery FROM mfa WHERE user_id = ?', userId);
export const mfaEnabled = (userId: number): boolean => load(userId)?.enabled === 1;

export const requireAdmins = (): boolean => getSetting('mfa.requireAdmins', '') === '1';
export const setRequireAdmins = (v: boolean): void => setSetting('mfa.requireAdmins', v ? '1' : '0');
/** Admin, der laut Einstellung erst noch MFA einrichten muss. */
export const mustSetup = (userId: number, role: Role | undefined): boolean => role === 'admin' && requireAdmins() && !mfaEnabled(userId);

export function status(userId: number) {
  const r = load(userId);
  const on = r?.enabled === 1;
  return { enabled: on, recoveryLeft: on ? (JSON.parse(r.recovery) as string[]).length : 0 };
}

export function beginSetup(userId: number, account: string): { secret: string; url: string } | undefined {
  if (mfaEnabled(userId)) return undefined;
  const secret = newSecret();
  run(
    "INSERT INTO mfa(user_id, secret_enc, enabled, last_step, recovery, created_at) VALUES(?, ?, 0, 0, '[]', ?) ON CONFLICT(user_id) DO UPDATE SET secret_enc = excluded.secret_enc",
    userId,
    encrypt(secret, config.secretKey),
    nowIso(),
  );
  return { secret, url: otpauthUrl(secret, account) };
}

/** Schaltet MFA ein, wenn der Code zum neuen Schlüssel passt. Liefert die Wiederherstellungscodes (nur jetzt sichtbar). */
export function confirmSetup(userId: number, code: string): string[] | undefined {
  const r = load(userId);
  if (!r || r.enabled) return undefined;
  const step = matchTotp(decrypt(r.secret_enc, config.secretKey), code);
  if (step === null) return undefined;
  const codes = newRecoveryCodes();
  run('UPDATE mfa SET enabled = 1, last_step = ?, recovery = ? WHERE user_id = ?', step, JSON.stringify(codes.map((c) => sha256(normalizeRecovery(c)))), userId);
  return codes;
}

/** Prüft einen App-Code oder verbraucht einen Wiederherstellungscode. */
export function checkCode(userId: number, input: string): 'ok' | 'recovery' | 'wrong' | 'locked' {
  const key = `mfa|${userId}`;
  if (blocked(key)) return 'locked';
  const r = load(userId);
  if (!r || !r.enabled) return 'wrong';
  const code = input.replace(/\s/g, '');
  const step = matchTotp(decrypt(r.secret_enc, config.secretKey), code, r.last_step);
  if (step !== null) {
    run('UPDATE mfa SET last_step = ? WHERE user_id = ?', step, userId);
    clearFails(key);
    return 'ok';
  }
  const list = JSON.parse(r.recovery) as string[];
  const h = sha256(normalizeRecovery(code));
  if (normalizeRecovery(code).length === 10 && list.includes(h)) {
    run('UPDATE mfa SET recovery = ? WHERE user_id = ?', JSON.stringify(list.filter((x) => x !== h)), userId);
    clearFails(key);
    return 'recovery';
  }
  noteFail(key, MAX_TRIES);
  return 'wrong';
}

export function removeMfa(userId: number): void {
  run('DELETE FROM mfa WHERE user_id = ?', userId);
  clearFails(`mfa|${userId}`);
}

// ---- Anmeldung in zwei Schritten ----

const challenges = new Map<string, { userId: number; until: number; tries: number }>();

type PublicUser = ReturnType<typeof publicUser>;
export type Issued = { token: string; user: PublicUser; challenge?: undefined } | { challenge: string; user: PublicUser; token?: undefined };

/** Nach erfolgreicher Passwort- bzw. SSO-Prüfung: Sitzung starten oder erst den zweiten Faktor verlangen. */
export function issueLogin(user: PublicUser, ip: string, ua: string): Issued {
  if (!mfaEnabled(user.id)) return { token: createSession(user.id, ip, ua), user };
  const now = Date.now();
  for (const [k, c] of challenges) if (c.until < now) challenges.delete(k);
  if (challenges.size > 1000) challenges.clear();
  const challenge = randomToken(32);
  challenges.set(sha256(challenge), { userId: user.id, until: now + CHALLENGE_SEC * 1000, tries: 0 });
  return { challenge, user };
}

export function finishChallenge(challenge: string, code: string, ip: string, ua: string) {
  const k = sha256(challenge);
  const c = challenges.get(k);
  if (!c || c.until < Date.now()) return { error: 'Die Anmeldung ist abgelaufen. Bitte erneut anmelden.', status: 401, restart: true };
  const u = get<{ id: number; username: string; display_name: string | null; role: Role; disabled: number }>(
    'SELECT id, username, display_name, role, disabled FROM users WHERE id = ?',
    c.userId,
  );
  if (!u || u.disabled) return { error: 'Dieses Konto ist gesperrt', status: 403, restart: true };
  const r = checkCode(u.id, code);
  if (r === 'locked') return { error: 'Zu viele Fehlversuche, bitte später erneut versuchen', status: 429, username: u.username };
  if (r === 'wrong') {
    if (++c.tries >= MAX_TRIES) challenges.delete(k);
    return { error: 'Der Code stimmt nicht', status: 401, username: u.username };
  }
  challenges.delete(k);
  return { token: createSession(u.id, ip, ua), user: publicUser(u), recovery: r === 'recovery' };
}
