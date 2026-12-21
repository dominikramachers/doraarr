import { generateKeyPairSync, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { verifyIdToken } from '../src/jwt.js';

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1' };
const TENANT = '11111111-2222-3333-4444-555555555555';
const ex = { tenant: TENANT, clientId: 'client-1', nonce: 'n1' };

function make(over: Record<string, unknown> = {}, header: Record<string, unknown> = {}): string {
  const now = Math.floor(Date.now() / 1000);
  const h = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'k1', ...header })).toString('base64url');
  const p = Buffer.from(
    JSON.stringify({ iss: `https://login.microsoftonline.com/${TENANT}/v2.0`, aud: 'client-1', tid: TENANT, oid: 'oid-1', nonce: 'n1', exp: now + 600, nbf: now - 5, ...over }),
  ).toString('base64url');
  const s = sign('RSA-SHA256', Buffer.from(`${h}.${p}`), privateKey).toString('base64url');
  return `${h}.${p}.${s}`;
}

describe('Microsoft-ID-Token', () => {
  it('akzeptiert ein gültiges Token', () => {
    const c = verifyIdToken(make(), [jwk], ex);
    expect(c.oid).toBe('oid-1');
  });

  it('lehnt falsche Nonce, Anwendung und Verzeichnis ab', () => {
    expect(() => verifyIdToken(make({ nonce: 'x' }), [jwk], ex)).toThrow();
    expect(() => verifyIdToken(make({ aud: 'andere' }), [jwk], ex)).toThrow();
    expect(() => verifyIdToken(make({ tid: '99999999-2222-3333-4444-555555555555' }), [jwk], ex)).toThrow();
    expect(() => verifyIdToken(make({ iss: 'https://login.microsoftonline.com/andere/v2.0' }), [jwk], ex)).toThrow();
  });

  it('lehnt abgelaufene Token ab', () => {
    expect(() => verifyIdToken(make({ exp: Math.floor(Date.now() / 1000) - 3600 }), [jwk], ex)).toThrow(/abgelaufen/);
  });

  it('lehnt veränderte Inhalte und fremde Signatur ab', () => {
    const [h, , s] = make().split('.');
    const evil = Buffer.from(JSON.stringify({ iss: `https://login.microsoftonline.com/${TENANT}/v2.0`, aud: 'client-1', tid: TENANT, oid: 'admin', nonce: 'n1', exp: 9999999999 })).toString('base64url');
    expect(() => verifyIdToken(`${h}.${evil}.${s}`, [jwk], ex)).toThrow(/Signatur/);
    const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
    expect(() => verifyIdToken(make(), [{ ...other.publicKey.export({ format: 'jwk' }), kid: 'k1' }], ex)).toThrow(/Signatur/);
  });

  it('lehnt alg none und unbekannte Schlüssel ab', () => {
    expect(() => verifyIdToken(make({}, { alg: 'none' }), [jwk], ex)).toThrow(/Signaturverfahren/);
    expect(() => verifyIdToken(make({}, { kid: 'k2' }), [jwk], ex)).toThrow(/unbekannt/);
  });
});
