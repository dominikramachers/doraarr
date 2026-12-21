import { all, get, getSetting, run, setSetting } from './db.js';
import { nowIso } from './util.js';

export type AuditResult = 'ok' | 'fehler' | 'nicht freigegeben';

export interface AuditRow {
  id: number;
  ts: string;
  actor: string | null;
  action: string;
  target: string | null;
  result: string;
  detail: string | null;
}

export interface AuditQuery {
  limit: number;
  /** Nur Einträge mit kleinerer Nummer (zum Weiterblättern) */
  before?: number;
  /** Suchtext in Person, Aktion, Ziel und Einzelheiten */
  q?: string;
  result?: string;
  actor?: string;
}

const RESULTS: string[] = ['ok', 'fehler', 'nicht freigegeben'];

/** Wählbare Aufbewahrung in Tagen; 0 = unbegrenzt */
export const RETENTION_CHOICES = [90, 180, 365, 730, 0];
const RETENTION_DEFAULT = 365;
const DAY_MS = 24 * 3600_000;

let lastPrune = 0;

export function retentionDays(): number {
  const n = Number(getSetting('auditRetentionDays', String(RETENTION_DEFAULT)));
  return RETENTION_CHOICES.includes(n) ? n : RETENTION_DEFAULT;
}

export function setRetentionDays(days: number): boolean {
  if (!RETENTION_CHOICES.includes(days)) return false;
  setSetting('auditRetentionDays', String(days));
  lastPrune = 0; // neue Frist gilt beim nächsten Eintrag
  return true;
}

/** Löscht Einträge, die älter sind als die gewählte Frist. Gibt die Anzahl zurück. */
export function pruneAudit(): number {
  const days = retentionDays();
  if (days === 0) return 0;
  const cutoff = new Date(Date.now() - days * DAY_MS).toISOString();
  return Number(run('DELETE FROM audit WHERE ts < ?', cutoff).changes);
}

/** Räumt höchstens einmal am Tag auf, beim ersten Eintrag danach. */
function maybePrune(): void {
  if (Date.now() - lastPrune < DAY_MS) return;
  lastPrune = Date.now();
  try {
    pruneAudit();
  } catch {
    // Aufräumen darf nie eine Aktion stören
  }
}

export function audit(actor: string | undefined, action: string, target: string | undefined, result: AuditResult, detail?: unknown): void {
  run(
    'INSERT INTO audit(ts, actor, action, target, result, detail) VALUES(?, ?, ?, ?, ?, ?)',
    nowIso(),
    actor ?? null,
    action,
    target ?? null,
    result,
    detail === undefined ? null : JSON.stringify(detail),
  );
  maybePrune();
}

/** Gefilterte Seite des Protokolls, neueste zuerst. `total` zählt alle Treffer ohne Blättern. */
export function queryAudit(q: AuditQuery): { rows: AuditRow[]; hasMore: boolean; total: number } {
  const where: string[] = [];
  const params: Array<string | number> = [];
  if (q.result && RESULTS.includes(q.result)) {
    where.push('result = ?');
    params.push(q.result);
  }
  if (q.actor) {
    where.push('actor = ?');
    params.push(q.actor);
  }
  if (q.q) {
    const like = '%' + q.q.replace(/[\\%_]/g, '\\$&') + '%';
    where.push("(action LIKE ? ESCAPE '\\' OR COALESCE(target, '') LIKE ? ESCAPE '\\' OR COALESCE(actor, '') LIKE ? ESCAPE '\\' OR COALESCE(detail, '') LIKE ? ESCAPE '\\')");
    params.push(like, like, like, like);
  }
  const base = where.length > 0 ? ' WHERE ' + where.join(' AND ') : '';
  const total = get<{ c: number }>('SELECT COUNT(*) AS c FROM audit' + base, ...params)?.c ?? 0;
  const paged = q.before !== undefined ? (where.length > 0 ? base + ' AND id < ?' : ' WHERE id < ?') : base;
  const pagedParams = q.before !== undefined ? [...params, q.before] : params;
  const rows = all<AuditRow>('SELECT id, ts, actor, action, target, result, detail FROM audit' + paged + ' ORDER BY id DESC LIMIT ?', ...pagedParams, q.limit + 1);
  return { rows: rows.slice(0, q.limit), hasMore: rows.length > q.limit, total };
}

/** Personen, die im Protokoll vorkommen (für die Auswahl im Filter). */
export function auditActors(): string[] {
  return all<{ actor: string }>('SELECT DISTINCT actor FROM audit WHERE actor IS NOT NULL ORDER BY actor COLLATE NOCASE LIMIT 200').map((r) => r.actor);
}
