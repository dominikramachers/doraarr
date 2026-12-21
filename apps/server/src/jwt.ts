import { createPublicKey, verify } from 'node:crypto';

/** Prüfung eines Microsoft-ID-Tokens (RS256). Ohne Datenbank und Netzwerk, damit sie sich testen lässt. */

export interface Jwk {
  kid?: string;
  kty?: string;
  n?: string;
  e?: string;
}

export interface IdClaims {
  iss: string;
  aud: string;
  tid: string;
  oid: string;
  sub?: string;
  nonce?: string;
  exp: number;
  nbf?: number;
  name?: string;
  preferred_username?: string;
  email?: string;
}

export interface Expect {
  tenant: string;
  clientId: string;
  nonce: string;
  /** Sekunden seit 1970, nur für Tests */
  now?: number;
}

const SKEW = 120;

function parse(part: string): Record<string, unknown> {
  try {
    const v = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    if (v && typeof v === 'object') return v as Record<string, unknown>;
  } catch {
    /* fällt unten durch */
  }
  throw new Error('Das Token von Microsoft ist unlesbar');
}

export function verifyIdToken(idToken: string, keys: Jwk[], ex: Expect): IdClaims {
  const parts = idToken.split('.');
  if (parts.length !== 3) throw new Error('Das Token von Microsoft ist unlesbar');
  const header = parse(parts[0]);
  if (header.alg !== 'RS256') throw new Error('Unerwartetes Signaturverfahren');
  const jwk = keys.find((k) => k.kid && k.kid === header.kid && k.kty === 'RSA' && k.n && k.e);
  if (!jwk) throw new Error('Signaturschlüssel unbekannt');
  const key = createPublicKey({ key: { kty: 'RSA', n: jwk.n, e: jwk.e }, format: 'jwk' });
  const ok = verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), key, Buffer.from(parts[2], 'base64url'));
  if (!ok) throw new Error('Die Signatur des Tokens ist ungültig');

  const c = parse(parts[1]) as unknown as IdClaims;
  const tenant = ex.tenant.toLowerCase();
  const now = ex.now ?? Math.floor(Date.now() / 1000);
  if (String(c.iss).toLowerCase() !== `https://login.microsoftonline.com/${tenant}/v2.0`) throw new Error('Das Token stammt aus einem anderen Verzeichnis');
  if (String(c.tid).toLowerCase() !== tenant) throw new Error('Das Token stammt aus einem anderen Verzeichnis');
  if (c.aud !== ex.clientId) throw new Error('Das Token ist für eine andere Anwendung ausgestellt');
  if (typeof c.exp !== 'number' || c.exp + SKEW < now) throw new Error('Das Token ist abgelaufen');
  if (typeof c.nbf === 'number' && c.nbf - SKEW > now) throw new Error('Das Token ist noch nicht gültig');
  if (c.nonce !== ex.nonce) throw new Error('Die Anmeldung gehört nicht zu dieser Sitzung');
  if (typeof c.oid !== 'string' || !c.oid) throw new Error('Im Token fehlt die Benutzerkennung');
  return c;
}
