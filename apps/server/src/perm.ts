export type Role = 'admin' | 'manager' | 'viewer';
export type Perm = 'public' | 'read' | 'write' | 'admin' | 'monitor';
export type TokenScope = 'monitor' | 'read';

export interface Principal {
  kind: 'user' | 'token';
  id: number;
  name: string;
  role?: Role;
  scope?: TokenScope;
}

/** Darf dieser Zugriff die Route mit der angegebenen Berechtigung nutzen? */
export function allowed(p: Principal | undefined, perm: Perm): boolean {
  if (perm === 'public') return true;
  if (!p) return false;
  if (p.kind === 'token') return perm === 'monitor' || (perm === 'read' && p.scope === 'read');
  if (p.role === 'admin') return true;
  if (p.role === 'manager') return perm === 'read' || perm === 'write' || perm === 'monitor';
  return perm === 'read' || perm === 'monitor';
}
