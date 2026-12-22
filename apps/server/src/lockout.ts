import { get, run } from './db.js';

/** Sperre nach Fehlversuchen. Steht in der Datenbank und übersteht damit Neustarts. */

const LOCK_MS = 15 * 60_000;
const WINDOW_MS = 15 * 60_000;

export function blocked(key: string): boolean {
  const r = get<{ until_at: number }>('SELECT until_at FROM login_fails WHERE k = ?', key);
  return !!r && r.until_at > Date.now();
}

/** Zählt einen Fehlversuch. Ab limit innerhalb von 15 Minuten ist der Schlüssel 15 Minuten gesperrt. */
export function noteFail(key: string, limit = 5): void {
  const now = Date.now();
  run('DELETE FROM login_fails WHERE updated_at < ? AND until_at < ?', now - WINDOW_MS, now);
  const n = (get<{ n: number }>('SELECT n FROM login_fails WHERE k = ?', key)?.n ?? 0) + 1;
  run(
    'INSERT INTO login_fails(k, n, until_at, updated_at) VALUES(?, ?, ?, ?) ON CONFLICT(k) DO UPDATE SET n = excluded.n, until_at = excluded.until_at, updated_at = excluded.updated_at',
    key,
    n,
    n >= limit ? now + LOCK_MS : 0,
    now,
  );
}

export const clearFails = (key: string): void => void run('DELETE FROM login_fails WHERE k = ?', key);
