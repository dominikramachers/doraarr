import { describe, expect, it } from 'vitest';
import { EMPTY_FILTER, buildWhere, describeFilter, parseFilter } from '../src/cleanup-util.js';

describe('Aufräum-Filter', () => {
  it('verwirft Unsinn und behält gültige Werte', () => {
    const f = parseFilter({ kind: 'x', minAgeDays: '180', maxRating: '4.04', maxPlays: -1, minSizeGb: 'abc', managed: 'yes', monitored: 'vielleicht' });
    expect(f.kind).toBe('');
    expect(f.minAgeDays).toBe(180);
    expect(f.maxRating).toBe(4);
    expect(f.maxPlays).toBeNull();
    expect(f.minSizeGb).toBeNull();
    expect(f.managed).toBe('yes');
    expect(f.monitored).toBe('');
  });
  it('null Abrufe sind erlaubt und etwas anderes als leer', () => {
    expect(parseFilter({ maxPlays: '0' }).maxPlays).toBe(0);
    expect(parseFilter({ maxPlays: '' }).maxPlays).toBeNull();
  });
  it('ohne Filter gelten nur die festen Grundbedingungen', () => {
    const w = buildWhere(EMPTY_FILTER, 0);
    expect(w.params).toEqual([]);
    expect(w.sql).toContain('jf_id IS NOT NULL');
    expect(w.sql).toContain('NOT IN (2, 3)');
  });
  it('baut Bedingungen mit Parametern, nie mit eingesetzten Werten', () => {
    const now = Date.UTC(2026, 11, 22);
    const w = buildWhere(parseFilter({ kind: 'movie', minAgeDays: 180, maxRating: 4, maxPlays: 0, minSizeGb: 2 }), now);
    expect(w.sql).toContain('kind = ?');
    expect(w.sql).toContain('rating IS NOT NULL AND rating <= ?');
    expect(w.sql).toContain('play_count <= ?');
    expect(w.params).toEqual(['movie', new Date(now - 180 * 86_400_000).toISOString(), 2 * 1024 ** 3, 4, 0]);
  });
  it('zählt nie Gesehenes erst nach der gewählten Zeit im Bestand als lange nicht gesehen', () => {
    const now = Date.UTC(2026, 11, 22);
    const before = new Date(now - 365 * 86_400_000).toISOString();
    const w = buildWhere(parseFilter({ notPlayedDays: 365 }), now);
    expect(w.sql).toContain('(last_played < ? OR (last_played IS NULL AND added_at IS NOT NULL AND added_at < ?))');
    expect(w.params).toEqual([before, before]);
  });
  it('beschreibt den Filter in einem Satz', () => {
    expect(describeFilter(parseFilter({ kind: 'movie', minAgeDays: 180, maxRating: 4, maxPlays: 0 }))).toBe('Filme · länger als 180 Tage im Bestand · Bewertung höchstens 4 · nie gesehen');
  });
});
