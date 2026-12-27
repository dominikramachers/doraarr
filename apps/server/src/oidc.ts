import { createHash } from 'node:crypto';
import { randomToken } from './crypto.js';
import { requestJson } from './connectors/http.js';
import { verifyIdToken, type IdClaims, type Jwk } from './jwt.js';
import { SsoError, msSecret, msState } from './sso.js';

/** Anmeldung über Microsoft Entra: Authorization-Code-Ablauf mit PKCE, Client-Geheimnis und geprüftem ID-Token. */

const LOGIN = 'https://login.microsoftonline.com';
export const OIDC_COOKIE = 'managarr_oidc';

interface Pending {
  nonce: string;
  verifier: string;
  test: boolean;
  exp: number;
}
const pending = new Map<string, Pending>();

function purge(): void {
  const now = Date.now();
  for (const [k, v] of pending) if (v.exp < now) pending.delete(k);
}

export function friendlyMsError(raw: string | undefined): string {
  const text = (raw ?? '').replace(/\s+/g, ' ').trim();
  const code = /AADSTS(\d+)/.exec(text)?.[1];
  const known: Record<string, string> = {
    '7000215': 'Das Client-Geheimnis stimmt nicht. Kopiere in Entra den „Wert“ des Geheimnisses, nicht die „Geheimnis-ID“.',
    '7000222': 'Das Client-Geheimnis ist abgelaufen. Lege in Entra ein neues an und trage es hier ein.',
    '700016': 'Die Anwendungs-ID (Client-ID) gibt es in diesem Verzeichnis nicht. Prüfe Client-ID und Verzeichnis-ID.',
    '90002': 'Das Verzeichnis wurde nicht gefunden. Prüfe die Verzeichnis-ID (Mandanten-ID).',
    '50011': 'Die Umleitungs-URI in Entra stimmt nicht mit der von Managarr überein.',
    '50105': 'Dein Konto ist der Anwendung in Entra nicht zugewiesen.',
    '9002327': 'In Entra ist die Plattform falsch. Die Umleitungs-URI muss unter „Web“ stehen, nicht unter „Single-Page-Anwendung“.',
    '7000218': 'In Entra ist die Plattform falsch. Die Umleitungs-URI muss unter „Web“ stehen.',
  };
  if (code && known[code]) return known[code];
  return text.slice(0, 220) || 'Unbekannter Fehler bei Microsoft';
}

export function startMicrosoft(test: boolean): string {
  const s = msState();
  if (!s.complete || !msSecret()) throw new SsoError('Microsoft ist noch nicht eingerichtet', 400);
  purge();
  const state = randomToken(24);
  const nonce = randomToken(24);
  const verifier = randomToken(48);
  pending.set(state, { nonce, verifier, test, exp: Date.now() + 10 * 60_000 });
  const q = new URLSearchParams({
    client_id: s.clientId,
    response_type: 'code',
    redirect_uri: s.redirectUri,
    response_mode: 'query',
    scope: 'openid profile email',
    state,
    nonce,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  });
  return `${LOGIN}/${s.tenantId}/oauth2/v2.0/authorize?${q}`;
}

/** Der state gehört zu genau einer Anmeldung und gilt nur einmal. */
export function takeState(state: string | undefined): Pending | undefined {
  if (!state) return undefined;
  const p = pending.get(state);
  pending.delete(state);
  return p && p.exp >= Date.now() ? p : undefined;
}

let jwks: { tenant: string; keys: Jwk[]; at: number } | undefined;

async function loadKeys(tenant: string, force: boolean): Promise<Jwk[]> {
  if (!force && jwks && jwks.tenant === tenant && Date.now() - jwks.at < 3600_000) return jwks.keys;
  const r = await requestJson(`${LOGIN}/${tenant}/discovery/v2.0/keys`, { timeoutMs: 10000 });
  const keys = Array.isArray(r.data?.keys) ? (r.data.keys as Jwk[]) : [];
  jwks = { tenant, keys, at: Date.now() };
  return keys;
}

export async function finishMicrosoft(p: Pending, code: string): Promise<IdClaims> {
  const s = msState();
  const secret = msSecret();
  if (!s.complete || !secret) throw new SsoError('Microsoft ist nicht eingerichtet', 400);
  let res: Response;
  try {
    res = await fetch(`${LOGIN}/${s.tenantId}/oauth2/v2.0/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({
        client_id: s.clientId,
        client_secret: secret,
        grant_type: 'authorization_code',
        code,
        redirect_uri: s.redirectUri,
        code_verifier: p.verifier,
        scope: 'openid profile email',
      }),
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new SsoError('Microsoft ist nicht erreichbar', 502);
  }
  const j = (await res.json().catch(() => null)) as { id_token?: string; error_description?: string; error?: string } | null;
  if (!res.ok || !j?.id_token) throw new SsoError(friendlyMsError(j?.error_description ?? j?.error), 400);

  const ex = { tenant: s.tenantId, clientId: s.clientId, nonce: p.nonce };
  try {
    try {
      return verifyIdToken(j.id_token, await loadKeys(s.tenantId, false), ex);
    } catch {
      // Microsoft tauscht Schlüssel aus: einmal frisch laden
      return verifyIdToken(j.id_token, await loadKeys(s.tenantId, true), ex);
    }
  } catch (e) {
    throw new SsoError(e instanceof Error ? e.message : 'Das Token von Microsoft ist ungültig', 400);
  }
}
