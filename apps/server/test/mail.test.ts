import { describe, expect, it } from 'vitest';
import { buildMessage, type Cond, type RequestDetail } from '../src/notify-util.js';
import { renderMail } from '../src/mail-template.js';

const detail: RequestDetail = {
  kind: 'movie',
  title: '<script>alert(1)</script>',
  year: '2025',
  runtime: 134,
  seasons: [],
  rating: 7.4,
  genres: ['Drama', 'Mystery'],
  by: 'Alex "A"',
  createdAt: '2026-12-23T14:12:00Z',
  released: '2025-03-14',
  is4k: false,
  overview: '<a href="https://example.org">klick</a>',
  cover: { type: 'image/jpeg', data: Buffer.from('bild') },
};
const req: Cond = { key: 'req:1', event: 'request.pending', title: 'Neue Anfrage: X (2025)', message: 'von Alex', detail };
const other: Cond = { key: 'storage', event: 'storage.low', title: 'Speicher knapp', message: 'Nur noch 4 % frei.' };

describe('E-Mail-Design', () => {
  it('zeigt Details und Cover, ohne Links und ohne eingeschleustes HTML', () => {
    const m = renderMail([req]);
    expect(m.subject).toBe('Managarr: Neue Anfrage: X (2025)');
    expect(m.html).not.toMatch(/<a[\s>]|<script/i);
    expect(m.html).toContain('cid:cover0@managarr');
    expect(m.html).toContain('Eine Anfrage wartet auf Freigabe');
    expect(m.html).toContain('2 Std. 14 Min.');
    expect(m.html).toContain('14.03.2025');
    expect(m.text).toContain('Angefragt am: 23.12.2026, 15:12 Uhr');
    expect(m.images).toHaveLength(1);
  });
  it('fasst mehrere Meldungen zusammen', () => {
    const m = renderMail([req, other]);
    expect(m.html).toContain('2 neue Meldungen');
    expect(m.html).toContain('Speicher knapp');
    expect(m.text).toContain('• Speicher knapp');
  });
  it('baut eine Nachricht mit Text, HTML und eingebettetem Bild', () => {
    const m = renderMail([req]);
    const raw = buildMessage({ from: 'a@b.de', to: ['c@d.de'], subject: m.subject, text: m.text, html: m.html, images: m.images, date: new Date(), id: 'abc@managarr' });
    expect(raw).toContain('Content-Type: multipart/related; boundary="=_rel_abc"; type="multipart/alternative"');
    expect(raw).toContain('Content-Type: multipart/alternative; boundary="=_alt_abc"');
    expect(raw).toContain('Content-ID: <cover0@managarr>');
    expect(raw.trimEnd().endsWith('--=_rel_abc--')).toBe(true);
    const plain = buildMessage({ from: 'a@b.de', to: ['c@d.de'], subject: 's', text: 't', html: '<p>t</p>', date: new Date(), id: 'abc@managarr' });
    expect(plain).not.toContain('multipart/related');
    expect(plain).toContain('multipart/alternative');
  });
});
