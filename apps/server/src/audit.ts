import { all, run } from './db.js';
import { nowIso } from './util.js';

export function audit(actor: string | undefined, action: string, target: string | undefined, result: 'ok' | 'fehler' | 'nicht freigegeben', detail?: unknown): void {
  run(
    'INSERT INTO audit(ts, actor, action, target, result, detail) VALUES(?, ?, ?, ?, ?, ?)',
    nowIso(),
    actor ?? null,
    action,
    target ?? null,
    result,
    detail === undefined ? null : JSON.stringify(detail),
  );
}

export function recentAudit(limit: number): unknown[] {
  return all('SELECT id, ts, actor, action, target, result, detail FROM audit ORDER BY id DESC LIMIT ?', limit);
}
