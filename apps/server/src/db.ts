import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { config } from './config.js';

export const db = new DatabaseSync(join(config.dataDir, 'managarr.sqlite'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL;');

const MIGRATIONS: string[] = [
  `
CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name TEXT,
  password_hash TEXT,
  role TEXT NOT NULL DEFAULT 'viewer' CHECK (role IN ('admin','manager','viewer')),
  disabled INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  last_login TEXT
);
CREATE TABLE identities (
  provider TEXT NOT NULL,
  subject TEXT NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (provider, subject)
);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  last_seen TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  ip TEXT,
  user_agent TEXT
);
CREATE TABLE api_tokens (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  scope TEXT NOT NULL CHECK (scope IN ('monitor','read')),
  created_by INTEGER,
  created_at TEXT NOT NULL,
  last_used TEXT
);
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE connectors (
  id TEXT PRIMARY KEY,
  base_url TEXT NOT NULL,
  api_key_enc TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
CREATE TABLE audit (
  id INTEGER PRIMARY KEY,
  ts TEXT NOT NULL,
  actor TEXT,
  action TEXT NOT NULL,
  target TEXT,
  result TEXT NOT NULL,
  detail TEXT
);
CREATE INDEX audit_ts ON audit(ts);
CREATE TABLE media (
  id INTEGER PRIMARY KEY,
  k TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('movie','series')),
  title TEXT NOT NULL,
  year INTEGER,
  overview TEXT,
  genres TEXT,
  rating REAL,
  runtime_min INTEGER,
  added_at TEXT,
  tmdb_id INTEGER,
  tvdb_id INTEGER,
  imdb_id TEXT,
  jf_id TEXT UNIQUE,
  radarr_id INTEGER,
  sonarr_id INTEGER,
  seerr_id INTEGER,
  seerr_status INTEGER,
  path TEXT,
  size_bytes INTEGER,
  managed INTEGER NOT NULL DEFAULT 0,
  monitored INTEGER,
  has_file INTEGER,
  play_count INTEGER NOT NULL DEFAULT 0,
  viewers INTEGER NOT NULL DEFAULT 0,
  last_played TEXT,
  synced_at TEXT NOT NULL
);
CREATE INDEX media_kind ON media(kind);
CREATE INDEX media_tmdb ON media(tmdb_id);
CREATE INDEX media_tvdb ON media(tvdb_id);
CREATE TABLE plays (
  media_id INTEGER NOT NULL REFERENCES media(id) ON DELETE CASCADE,
  jf_user TEXT NOT NULL,
  plays INTEGER NOT NULL,
  last_played TEXT,
  PRIMARY KEY (media_id, jf_user)
);
`,
  // Hygiene (Phase 5): Jellyfin-ID, die Seerr zum Eintrag führt, und Ergebnis der Tonspur-Prüfung
  `
ALTER TABLE media ADD COLUMN seerr_jf_id TEXT;
ALTER TABLE media ADD COLUMN audio_de INTEGER;
ALTER TABLE media ADD COLUMN audio_missing INTEGER;
ALTER TABLE media ADD COLUMN audio_total INTEGER;
CREATE INDEX media_seerr_jf ON media(seerr_jf_id);
`,
  // Zweiter Faktor, dauerhafte Anmeldesperre und Angaben für weitere Aufräum-Vorlagen
  `
ALTER TABLE media ADD COLUMN versions INTEGER;
ALTER TABLE media ADD COLUMN resolution INTEGER;
ALTER TABLE media ADD COLUMN series_ended INTEGER;
CREATE TABLE login_fails (k TEXT PRIMARY KEY, n INTEGER NOT NULL, until_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE mfa (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  secret_enc TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0,
  last_step INTEGER NOT NULL DEFAULT 0,
  recovery TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);
`,
  // Aufgegebene Downloads
  `
CREATE TABLE dl_cases (
  id TEXT PRIMARY KEY,
  app TEXT NOT NULL,
  media_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  state TEXT NOT NULL,
  attempts INTEGER NOT NULL,
  details TEXT NOT NULL,
  stopped_at TEXT NOT NULL,
  reset_at TEXT NOT NULL DEFAULT ''
);
`,
  // Abweichende Versuchsgrenze je Titel und Merker der nächtlichen Suche
  `
CREATE TABLE dl_limits (app TEXT NOT NULL, media_id INTEGER NOT NULL, max INTEGER NOT NULL, PRIMARY KEY (app, media_id));
CREATE TABLE dl_searched (app TEXT NOT NULL, media_id INTEGER NOT NULL, at TEXT NOT NULL, PRIMARY KEY (app, media_id));
`,
];

export function migrate(): void {
  const row = db.prepare('PRAGMA user_version').get() as unknown as { user_version: number };
  for (let i = row.user_version; i < MIGRATIONS.length; i++) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[i]);
      db.exec(`PRAGMA user_version = ${i + 1}`);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
}

type P = string | number | bigint | null | Uint8Array;

export function all<T = any>(sql: string, ...params: P[]): T[] {
  return db.prepare(sql).all(...params) as unknown as T[];
}

export function get<T = any>(sql: string, ...params: P[]): T | undefined {
  return db.prepare(sql).get(...params) as unknown as T | undefined;
}

export function run(sql: string, ...params: P[]): { changes: number | bigint; lastInsertRowid: number | bigint } {
  return db.prepare(sql).run(...params);
}

export function tx<T>(fn: () => T): T {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export function getSetting(key: string, fallback: string): string {
  return get<{ value: string }>('SELECT value FROM settings WHERE key = ?', key)?.value ?? fallback;
}

export function setSetting(key: string, value: string): void {
  run('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value);
}

/** Konsistente Sicherung der Datenbank (VACUUM INTO). Behalten werden die letzten 10. */
export function backup(label: string): string {
  const dir = join(config.dataDir, 'backups');
  mkdirSync(dir, { recursive: true });
  const safeLabel = label.replace(/[^A-Za-z0-9._-]/g, '_');
  const file = join(dir, `${safeLabel}-${new Date().toISOString().replace(/[:.]/g, '-')}.sqlite`);
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  const files = readdirSync(dir).filter((f) => f.endsWith('.sqlite')).sort();
  for (const f of files.slice(0, Math.max(0, files.length - 10))) rmSync(join(dir, f));
  return file;
}
