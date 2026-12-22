import { describe, expect, it } from 'vitest';
import { base32Decode, base32Encode, hotp, matchTotp, newRecoveryCodes, normalizeRecovery } from '../src/totp.js';

const secret = base32Encode(Buffer.from('12345678901234567890'));

describe('totp', () => {
  it('Base32 hin und zurück', () => {
    expect(base32Decode(secret).toString()).toBe('12345678901234567890');
  });
  it('RFC-Werte', () => {
    expect(hotp(base32Decode(secret), 1)).toBe('287082');
    expect(matchTotp(secret, '287082', 0, 59_000)).toBe(1);
  });
  it('verbrauchte und falsche Codes zählen nicht', () => {
    expect(matchTotp(secret, '287082', 1, 59_000)).toBeNull();
    expect(matchTotp(secret, 'abc', 0, 59_000)).toBeNull();
  });
  it('Wiederherstellungscodes', () => {
    const c = newRecoveryCodes();
    expect(c).toHaveLength(10);
    expect(normalizeRecovery(c[0]!)).toHaveLength(10);
  });
});
