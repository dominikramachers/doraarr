import { describe, expect, it } from 'vitest';
import { buildWhere, parseFilter } from '../src/cleanup-util.js';

describe('neue Aufräum-Filter', () => {
  it('Auflösung, Duplikate, beendete Serien', () => {
    const f = parseFilter({ maxRes: '720', duplicates: 'yes', ended: 'yes' });
    const w = buildWhere(f);
    expect(w.sql).toContain('resolution <= ?');
    expect(w.sql).toContain('series_ended = 1');
    expect(w.sql).toContain('versions');
    expect(w.params).toContain(720);
  });
});
