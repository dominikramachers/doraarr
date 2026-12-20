import { describe, expect, it } from 'vitest';
import { compareSemver, parseSemver } from '../src/semver.js';

describe('semver', () => {
  it('liest Versionen', () => {
    expect(parseSemver('v1.2.3')).toEqual({ major: 1, minor: 2, patch: 3, pre: '' });
    expect(parseSemver('0.1.0-dev')?.pre).toBe('dev');
    expect(parseSemver('quatsch')).toBeNull();
  });

  it('vergleicht', () => {
    expect(compareSemver('0.2.0', '0.1.9')).toBe(1);
    expect(compareSemver('0.1.0', '0.1.0')).toBe(0);
    expect(compareSemver('1.0.0', '1.0.1')).toBe(-1);
    expect(compareSemver('1.0.0', '1.0.0-rc1')).toBe(1);
    expect(compareSemver('v0.10.0', '0.9.0')).toBe(1);
  });

  it('unlesbare Version ergibt 0', () => {
    expect(compareSemver('dev', '1.0.0')).toBe(0);
  });
});
