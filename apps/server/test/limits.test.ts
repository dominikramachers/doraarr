import { describe, expect, it } from 'vitest';
import { byMedia, type Ev } from '../src/downloads-util.js';
import { DEFAULTS, attemptsByDownload, berlin, cleanSettings, inWindow, limitFor, packIds, pickOldest, planSearch, seriesAddFields, sizeToGb, takeBudget } from '../src/limits-util.js';

const ev = (date: string, type: string, downloadId: string, mediaId = 1, season = 1): Ev => ({ date, type, downloadId, mediaId, seriesId: 7, season, title: 'S', group: 'S', release: downloadId, message: '', indexer: '', quality: '' });
const pack = (date: string, id: string) => [ev(date, 'downloadFailed', id, 1), ev(date, 'downloadFailed', id, 2)];

describe('Einstellungen', () => {
  it('übernimmt nur gültige Werte', () => {
    expect(cleanSettings({})).toEqual(DEFAULTS);
    const s = cleanSettings({ maxMovie: 8, maxEpisode: 0, maxPack: 0, dailyRetries: -1, speed: 5.55, plan: { on: true, from: '25:00', to: '22:30' } });
    expect(s).toMatchObject({ maxMovie: 8, maxEpisode: 10, maxPack: 0, dailyRetries: 100, speed: 5.6 });
    expect(s.plan).toEqual({ on: true, from: '18:00', to: '22:30', mbs: 5 });
  });

  it('kennt Standard, eigenen Wert und unbegrenzt', () => {
    expect(limitFor(undefined, 10)).toBe(10);
    expect(limitFor(3, 10)).toBe(3);
    expect(limitFor(0, 10)).toBe(Infinity);
  });
});

describe('Tagesbremse und Zeitfenster', () => {
  it('gibt nicht mehr als das Tagesbudget frei und beginnt am nächsten Tag neu', () => {
    const a = takeBudget({ date: '', used: 0 }, '2026-12-29', 100, 98);
    expect(a.granted).toBe(98);
    expect(takeBudget(a.state, '2026-12-29', 100, 5).granted).toBe(2);
    expect(takeBudget(a.state, '2026-12-30', 100, 5).granted).toBe(5);
    expect(takeBudget(a.state, '2026-12-29', 0, 500).granted).toBe(500);
  });

  it('rechnet Fenster auch über Mitternacht in deutscher Zeit', () => {
    expect(inWindow('19:00', '18:00', '23:00')).toBe(true);
    expect(inWindow('23:00', '18:00', '23:00')).toBe(false);
    expect(inWindow('00:30', '22:00', '01:00')).toBe(true);
    expect(berlin(new Date('2026-12-29T23:30:00Z'))).toEqual({ date: '2026-12-30', time: '00:30', hour: 0 });
  });
});

describe('Staffelpakete', () => {
  it('sucht nach einem Paket wieder die Staffel, nach der Grenze einzelne Folgen', () => {
    const two = [...pack('2026-01-01', 'a'), ...pack('2026-01-02', 'b')];
    expect(packIds(two)).toEqual(new Set(['a', 'b']));
    expect(planSearch([1, 2], two, 3)).toEqual({ single: [], seasons: [{ seriesId: 7, season: 1, ids: [1, 2] }] });
    expect(planSearch([1, 2], [...two, ...pack('2026-01-03', 'c')], 3)).toEqual({ single: [1, 2], seasons: [] });
    expect(planSearch([1], [ev('2026-01-01', 'downloadFailed', 'x')], 3)).toEqual({ single: [1], seasons: [] });
  });
});

describe('Anzeige und Auswahl', () => {
  it('nennt den wievielten Versuch ein laufender Download ist', () => {
    const list = [ev('2026-01-01', 'downloadFailed', 'a'), ev('2026-01-02', 'grabbed', 'b')];
    expect(attemptsByDownload(byMedia(list), () => 10, () => '')).toEqual({ b: { attempt: 2, max: 10 } });
    expect(attemptsByDownload(byMedia(list), () => Infinity, () => '2026-01-01')).toEqual({ b: { attempt: 1, max: 0 } });
  });

  it('liest Größen, baut Sonarr-Felder und wählt die am längsten nicht gesuchten', () => {
    expect([sizeToGb('10G'), sizeToGb('512M'), sizeToGb('')]).toEqual([10, 0.5, 0]);
    expect(seriesAddFields({ search: true })).toMatchObject({ monitorNewItems: 'all', seriesType: 'standard', addOptions: { monitor: 'all' } });
    expect(seriesAddFields({ search: false, monitor: 'lastSeason', monitorNewItems: false, seriesType: 'anime' })).toMatchObject({ monitorNewItems: 'none', seriesType: 'anime', addOptions: { monitor: 'lastSeason' } });
    expect(pickOldest([{ key: 'a' }, { key: 'b' }, { key: 'c' }], new Map([['a', '2026-02'], ['b', '2026-01']]), 2).map((x) => x.key)).toEqual(['c', 'b']);
  });
});
