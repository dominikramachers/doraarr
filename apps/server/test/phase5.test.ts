import { describe, expect, it } from 'vitest';
import { bareAddress, buildMessage, digest, dotStuff, encodeSubject, nextSeen, parseRecipients, pickFresh, type Cond } from '../src/notify-util.js';
import { allBlocked, markBlocked } from '../src/indexer-match.js';

const cond = (key: string, title = 'T'): Cond => ({ key, event: 'sync.failed', title, message: '' });

describe('Empfänger und Adressen', () => {
  it('nimmt gültige Adressen, mehrere mit Komma', () => {
    expect(parseRecipients('a@b.de, c@d.eu')).toEqual(['a@b.de', 'c@d.eu']);
  });
  it('lehnt Unsinn und leere Listen ab', () => {
    expect(parseRecipients('')).toBeNull();
    expect(parseRecipients('keine-adresse')).toBeNull();
    expect(parseRecipients('a@b.de, kaputt')).toBeNull();
  });
  it('zieht die reine Adresse aus „Name <a@b.de>“', () => {
    expect(bareAddress('Managarr <managarr@example.org>')).toBe('managarr@example.org');
    expect(bareAddress('managarr@example.org')).toBe('managarr@example.org');
  });
});

describe('E-Mail-Nachricht', () => {
  it('kodiert Umlaute im Betreff und den Text als base64', () => {
    const m = buildMessage({ from: 'a@b.de', to: ['c@d.de'], subject: 'Überprüfung nötig', text: 'Zeile 1\nZeile 2 äöü', date: new Date('2026-12-21T10:00:00Z'), id: 'x@y' });
    expect(m).toContain('Subject: =?UTF-8?B?');
    expect(m).toContain('Content-Transfer-Encoding: base64');
    expect(m).toContain('Date: Mon, 21 Dec 2026 10:00:00 +0000');
    const body = m.split('\r\n\r\n')[1] ?? '';
    expect(Buffer.from(body.replace(/\r\n/g, ''), 'base64').toString('utf8')).toBe('Zeile 1\r\nZeile 2 äöü');
  });
  it('lässt keine Kopfzeilen einschleusen', () => {
    const m = buildMessage({ from: 'a@b.de\r\nBcc: x@y.de', to: ['c@d.de'], subject: 'Hallo\r\nBcc: x@y.de', text: 't', date: new Date(), id: 'x@y' });
    expect(m.split('\r\n').some((l) => l.startsWith('Bcc:'))).toBe(false);
  });
  it('lange Betreffs werden in kurze Wörter geteilt', () => {
    const s = encodeSubject('ä'.repeat(60));
    expect(s.split('\r\n ').every((w) => w.length <= 75)).toBe(true);
  });
  it('verdoppelt Punkte am Zeilenanfang', () => {
    expect(dotStuff('a\r\n.b\r\n..c')).toBe('a\r\n..b\r\n...c');
  });
});

describe('Neues erkennen', () => {
  it('meldet nur Zustände, die vorher nicht bekannt waren', () => {
    const prev = new Set(['a', 'b']);
    expect(pickFresh([cond('a'), cond('c')], prev).map((c) => c.key)).toEqual(['c']);
  });
  it('behält Schlüssel unleserlicher Quellen und vergisst gelöste Zustände', () => {
    const prev = new Set(['req:1', 'dl:radarr:5', 'idx:sonarr:X']);
    const next = nextSeen(['req:2'], prev, ['dl:']);
    expect(next.sort()).toEqual(['dl:radarr:5', 'req:2']);
  });
  it('fasst mehrere Meldungen zusammen', () => {
    const d = digest([cond('a', 'Eins'), cond('b', 'Zwei')]);
    expect(d.subject).toBe('Managarr: 2 neue Meldungen');
    expect(d.text).toContain('• Eins');
    expect(digest([cond('a', 'Eins')]).subject).toBe('Managarr: Eins');
  });
});

describe('Indexer-Wächter', () => {
  const list = [
    { id: 1, name: 'NZBFinder (Prowlarr)' },
    { id: 2, name: 'Treasure-Maps (Prowlarr)' },
  ];
  it('erkennt Sperren über die Health-Meldung', () => {
    const r = markBlocked(list, ['Indexers unavailable due to failures: Treasure-Maps (Prowlarr)'], []);
    expect(r.map((i) => i.blocked)).toEqual([false, true]);
    expect(allBlocked(r)).toBe(false);
  });
  it('erkennt Sperren über Prowlarr und kennt das Ende', () => {
    const r = markBlocked(list, [], [{ name: 'NZBFinder', until: '2026-12-21T20:00:00Z' }]);
    expect(r[0]?.blocked).toBe(true);
    expect(r[0]?.until).toBe('2026-12-21T20:00:00Z');
    expect(r[1]?.blocked).toBe(false);
  });
  it('alle gesperrt nur, wenn es Indexer gibt und jeder gesperrt ist', () => {
    expect(allBlocked([])).toBe(false);
    const r = markBlocked(list, ['NZBFinder (Prowlarr), Treasure-Maps (Prowlarr)'], []);
    expect(allBlocked(r)).toBe(true);
  });
});
