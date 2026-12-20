export function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function stripSlash(s: string): string {
  let out = s;
  while (out.endsWith('/')) out = out.slice(0, -1);
  return out;
}

export const nowIso = (): string => new Date().toISOString();

export function str(v: unknown, max = 200): string | undefined {
  return typeof v === 'string' && v.length <= max ? v : undefined;
}
