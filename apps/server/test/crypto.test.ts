import { describe, expect, it } from 'vitest';
import { decrypt, encrypt, hashPassword, safeEqual, verifyPassword } from '../src/crypto.js';

const fast = { N: 1024, r: 8, p: 1 };

describe('Passwörter', () => {
  it('richtiges Passwort passt, falsches nicht', async () => {
    const h = await hashPassword('ein-langes-passwort', fast);
    expect(h.startsWith('scrypt$1024$8$1$')).toBe(true);
    expect(await verifyPassword('ein-langes-passwort', h)).toBe(true);
    expect(await verifyPassword('falsch', h)).toBe(false);
  });

  it('kaputte Hashes werden abgelehnt', async () => {
    expect(await verifyPassword('x', 'unsinn')).toBe(false);
  });
});

describe('Verschlüsselung', () => {
  const key = Buffer.alloc(32, 7);

  it('Hin und zurück', () => {
    const blob = encrypt('geheimer-api-key', key);
    expect(blob.startsWith('v1:')).toBe(true);
    expect(blob).not.toContain('geheimer');
    expect(decrypt(blob, key)).toBe('geheimer-api-key');
  });

  it('falscher Schlüssel schlägt fehl', () => {
    const blob = encrypt('x', key);
    expect(() => decrypt(blob, Buffer.alloc(32, 8))).toThrow();
  });
});

describe('safeEqual', () => {
  it('vergleicht Texte', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
  });
});
