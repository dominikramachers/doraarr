import { describe, expect, it } from 'vitest';
import { byMedia, failuresSince, finished, liveStates, type Ev } from '../src/downloads-util.js';

const ev = (date: string, type: string, downloadId: string): Ev => ({ date, type, downloadId, mediaId: 1, seriesId: null, title: 'Film', group: 'Film', release: downloadId, message: '', indexer: '', quality: '' });

describe('Download-Verlauf', () => {
  const list = [ev('2026-01-01', 'downloadFailed', 'alt'), ev('2026-01-02', 'downloadFolderImported', 'ok'), ev('2026-01-03', 'grabbed', 'a'), ev('2026-01-04', 'downloadFailed', 'a'), ev('2026-01-05', 'grabbed', 'b'), ev('2026-01-06', 'downloadFailed', 'b')];

  it('zählt Fehlschläge erst ab dem letzten Import und ab dem Zurücksetzen', () => {
    const events = byMedia(list).get(1)!;
    expect(failuresSince(events, '').map((e) => e.downloadId)).toEqual(['a', 'b']);
    expect(failuresSince(events, '2026-01-04').map((e) => e.downloadId)).toEqual(['b']);
  });

  it('führt jeden Titel einmal mit der Zahl der Versuche', () => {
    expect(finished(list)).toMatchObject([{ ok: false, attempts: 2 }]);
    expect(finished([...list, ev('2026-01-07', 'grabbed', 'c'), ev('2026-01-08', 'downloadFolderImported', 'c')])).toMatchObject([{ ok: true, attempts: 3 }]);
  });
});

describe('Status in SABnzbd', () => {
  const slots = [{ status: 'Paused' }, { status: 'Downloading' }, { status: 'Downloading' }, { status: 'Queued' }];

  it('lädt nur beim ersten nicht angehaltenen Eintrag, der Rest wartet', () => {
    expect(liveStates(slots, false)).toEqual(['paused', 'active', 'waiting', 'waiting']);
  });

  it('zeigt bei pausierter Warteschlange alles als pausiert, außer erzwungene Downloads', () => {
    expect(liveStates(slots, true)).toEqual(['paused', 'paused', 'paused', 'paused']);
    expect(liveStates([{ status: 'Downloading' }, { status: 'Downloading', priority: 'Force' }], true)).toEqual(['paused', 'active']);
  });
});
