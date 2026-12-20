import { describe, expect, it } from 'vitest';
import { allowed, type Principal } from '../src/perm.js';

const admin: Principal = { kind: 'user', id: 1, name: 'a', role: 'admin' };
const manager: Principal = { kind: 'user', id: 2, name: 'm', role: 'manager' };
const viewer: Principal = { kind: 'user', id: 3, name: 'v', role: 'viewer' };
const monitorToken: Principal = { kind: 'token', id: 1, name: 'zabbix', scope: 'monitor' };
const readToken: Principal = { kind: 'token', id: 2, name: 'skript', scope: 'read' };

describe('Berechtigungen', () => {
  it('public geht immer, auch ohne Anmeldung', () => {
    expect(allowed(undefined, 'public')).toBe(true);
    expect(allowed(undefined, 'read')).toBe(false);
  });

  it('Rollen', () => {
    expect(allowed(admin, 'admin')).toBe(true);
    expect(allowed(manager, 'write')).toBe(true);
    expect(allowed(manager, 'admin')).toBe(false);
    expect(allowed(viewer, 'read')).toBe(true);
    expect(allowed(viewer, 'write')).toBe(false);
  });

  it('Monitoring-Token sieht nur Monitoring', () => {
    expect(allowed(monitorToken, 'monitor')).toBe(true);
    expect(allowed(monitorToken, 'read')).toBe(false);
    expect(allowed(monitorToken, 'admin')).toBe(false);
  });

  it('Lese-Token darf lesen und überwachen, nicht ändern', () => {
    expect(allowed(readToken, 'read')).toBe(true);
    expect(allowed(readToken, 'monitor')).toBe(true);
    expect(allowed(readToken, 'write')).toBe(false);
  });
});
