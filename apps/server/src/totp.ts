import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/** TOTP nach RFC 6238 (SHA-1, 6 Stellen, 30 Sekunden), wie es Authenticator-Apps erwarten. */

const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const STEP_SEC = 30;

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const b of buf) {
    value = ((value << 8) | b) & 0xffff;
    bits += 8;
    while (bits >= 5) {
      out += ABC[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ABC[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(s: string): Buffer {
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const c of s.toUpperCase().replace(/[\s=]/g, '')) {
    const i = ABC.indexOf(c);
    if (i < 0) throw new Error('Ungültiges Base32');
    value = ((value << 5) | i) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function hotp(key: Buffer, counter: number): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = createHmac('sha1', key).update(msg).digest();
  const off = h[h.length - 1]! & 15;
  return String((h.readUInt32BE(off) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** Liefert den Zeitschritt des passenden Codes (±1 Schritt). Schritte bis afterStep gelten als verbraucht. */
export function matchTotp(secret: string, code: string, afterStep = 0, now = Date.now()): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const key = base32Decode(secret);
  const cur = Math.floor(now / 1000 / STEP_SEC);
  for (const step of [cur, cur - 1, cur + 1]) {
    if (step > afterStep && timingSafeEqual(Buffer.from(hotp(key, step)), Buffer.from(code))) return step;
  }
  return null;
}

export const newSecret = (): string => base32Encode(randomBytes(20));

/** Zehn Einmalcodes im Format xxxxx-xxxxx. */
export function newRecoveryCodes(n = 10): string[] {
  return Array.from({ length: n }, () => {
    const s = base32Encode(randomBytes(7)).slice(0, 10).toLowerCase();
    return `${s.slice(0, 5)}-${s.slice(5)}`;
  });
}

export const normalizeRecovery = (s: string): string => s.toLowerCase().replace(/[^a-z2-7]/g, '');

export function otpauthUrl(secret: string, account: string): string {
  return `otpauth://totp/${encodeURIComponent('Managarr:' + account)}?secret=${secret}&issuer=Managarr&algorithm=SHA1&digits=6&period=30`;
}
