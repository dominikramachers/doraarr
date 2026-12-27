import { randomUUID } from 'node:crypto';
import { all, get, getSetting, setSetting } from './db.js';
import { audit } from './audit.js';
import { deliver, publicConfig } from './notify.js';
import { fmtBytes } from './notify-util.js';
import { syncState } from './sync.js';
import { nowIso } from './util.js';
import { DAY_MS, buildWhere, describeFilter, parseFilter, type CleanupFilter } from './cleanup-util.js';

/**
 * Aufräumen (Hygiene, zweiter Reiter): Filter mit Vorschau und gespeicherte Regeln.
 * Managarr löscht nie von selbst. Eine Regel kann einmal pro Woche prüfen und nur melden, was seit der letzten Prüfung neu dazukam.
 */

const LIMIT = 300;
const MAX_RULES = 20;

interface Row {
  id: number;
  kind: string;
  title: string;
  year: number | null;
  size_bytes: number;
  added_at: string | null;
  rating: number | null;
  play_count: number;
  viewers: number;
  last_played: string | null;
  managed: number;
  monitored: number | null;
  jf_id: string | null;
  radarr_id: number | null;
  sonarr_id: number | null;
  seerr_id: number | null;
  versions: number | null;
  resolution: number | null;
}

export function queryCleanup(f: CleanupFilter) {
  const { sql, params } = buildWhere(f);
  const sum = get<{ c: number; b: number }>(`SELECT COUNT(*) AS c, COALESCE(SUM(size_bytes), 0) AS b FROM media WHERE ${sql}`, ...params);
  const rows = all<Row>(
    `SELECT id, kind, title, year, size_bytes, added_at, rating, play_count, viewers, last_played, managed, monitored, jf_id, radarr_id, sonarr_id, seerr_id, versions, resolution
     FROM media WHERE ${sql} ORDER BY size_bytes DESC LIMIT ${LIMIT}`,
    ...params,
  );
  const now = Date.now();
  return {
    lastSync: syncState.finishedAt ?? null,
    total: sum?.c ?? 0,
    totalBytes: sum?.b ?? 0,
    limit: LIMIT,
    items: rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      title: r.title,
      year: r.year,
      sizeBytes: r.size_bytes,
      addedAt: r.added_at,
      ageDays: r.added_at ? Math.floor((now - Date.parse(r.added_at)) / DAY_MS) : null,
      rating: r.rating,
      lastPlayed: r.last_played,
      playCount: r.play_count,
      viewers: r.viewers,
      versions: r.versions,
      resolution: r.resolution,
      managed: !!r.managed,
      monitored: r.monitored === null ? null : !!r.monitored,
      systems: { jellyfin: !!r.jf_id, radarr: !!r.radarr_id, sonarr: !!r.sonarr_id, seerr: !!r.seerr_id },
    })),
  };
}

// ---- Regeln ----

interface Rule {
  id: string;
  name: string;
  filter: CleanupFilter;
  weekly: boolean;
  lastRun: string | null;
  lastTotal: number;
  lastBytes: number;
  lastNew: number;
  /** Titel-IDs, die bei der letzten Prüfung schon Treffer waren */
  seen: number[];
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const count = (v: unknown): number => (Number.isFinite(Number(v)) ? Math.max(0, Math.round(Number(v))) : 0);

function loadRules(): Rule[] {
  try {
    const v: unknown = JSON.parse(getSetting('cleanup.rules', '[]'));
    if (!Array.isArray(v)) return [];
    const out: Rule[] = [];
    for (const x of v) {
      const o = obj(x);
      if (typeof o.id !== 'string' || typeof o.name !== 'string') continue;
      out.push({
        id: o.id,
        name: o.name,
        filter: parseFilter(o.filter),
        weekly: o.weekly === true,
        lastRun: typeof o.lastRun === 'string' ? o.lastRun : null,
        lastTotal: count(o.lastTotal),
        lastBytes: count(o.lastBytes),
        lastNew: count(o.lastNew),
        seen: Array.isArray(o.seen) ? o.seen.filter((n): n is number => typeof n === 'number') : [],
      });
    }
    return out;
  } catch {
    return [];
  }
}

const saveRules = (r: Rule[]): void => setSetting('cleanup.rules', JSON.stringify(r));

function matches(f: CleanupFilter): Array<{ id: number; title: string; size_bytes: number }> {
  const { sql, params } = buildWhere(f);
  return all(`SELECT id, title, size_bytes FROM media WHERE ${sql} ORDER BY size_bytes DESC`, ...params);
}

const sumBytes = (rows: Array<{ size_bytes: number }>): number => rows.reduce((a, r) => a + (r.size_bytes ?? 0), 0);

function publicRule(r: Rule) {
  const { seen: _seen, ...rest } = r;
  return { ...rest, summary: describeFilter(r.filter) };
}

export const listRules = () => loadRules().map(publicRule);

/** Legt eine Regel an oder ändert sie. Beim Anlegen (und bei geändertem Filter) gelten die heutigen Treffer als bekannt: gemeldet wird nur Neues. */
export function upsertRule(body: unknown, actor: string | undefined): { rule: ReturnType<typeof publicRule> } | { error: string } {
  const b = obj(body);
  const name = typeof b.name === 'string' ? b.name.trim().slice(0, 60) : '';
  if (!name) return { error: 'Der Regel fehlt ein Name' };
  const filter = parseFilter(b.filter);
  const weekly = b.weekly === true;
  const rules = loadRules();
  let rule = rules.find((r) => r.id === b.id);
  const reset = (r: Rule): void => {
    const rows = matches(r.filter);
    r.lastRun = nowIso();
    r.lastTotal = rows.length;
    r.lastBytes = sumBytes(rows);
    r.lastNew = 0;
    r.seen = rows.map((x) => x.id);
  };
  if (!rule) {
    if (rules.length >= MAX_RULES) return { error: `Es sind höchstens ${MAX_RULES} Regeln möglich` };
    rule = { id: randomUUID(), name, filter, weekly, lastRun: null, lastTotal: 0, lastBytes: 0, lastNew: 0, seen: [] };
    reset(rule);
    rules.push(rule);
  } else {
    const changed = JSON.stringify(rule.filter) !== JSON.stringify(filter);
    rule.name = name;
    rule.weekly = weekly;
    if (changed) {
      rule.filter = filter;
      reset(rule);
    }
  }
  saveRules(rules);
  audit(actor, 'cleanup.rule.save', name, 'ok', { weekly, filter: describeFilter(filter) });
  return { rule: publicRule(rule) };
}

export function removeRule(id: string, actor: string | undefined): boolean {
  const rules = loadRules();
  const r = rules.find((x) => x.id === id);
  if (!r) return false;
  saveRules(rules.filter((x) => x.id !== id));
  audit(actor, 'cleanup.rule.delete', r.name, 'ok');
  return true;
}

/** Wöchentliche Prüfung: meldet pro Regel nur Titel, die seit der letzten Prüfung neu zu den Treffern gehören. */
export async function runWeekly(): Promise<number> {
  if (!syncState.finishedAt) return 0;
  const rules = loadRules();
  let sent = 0;
  let dirty = false;
  const eventOn = publicConfig().events.find((e) => e.id === 'cleanup.found')?.enabled !== false;
  for (const r of rules) {
    if (!r.weekly) continue;
    if (r.lastRun && Date.now() - Date.parse(r.lastRun) < 7 * DAY_MS) continue;
    const rows = matches(r.filter);
    const seen = new Set(r.seen);
    const fresh = rows.filter((x) => !seen.has(x.id));
    if (fresh.length > 0 && eventOn) {
      const names = fresh.slice(0, 5).map((x) => x.title).join(', ');
      const res = await deliver([
        {
          key: `cleanup:${r.id}`,
          event: 'cleanup.found',
          title: `Aufräum-Regel „${r.name}“: ${fresh.length} neue Treffer (${fmtBytes(sumBytes(fresh))})`,
          message: `${rows.length} Treffer insgesamt, ${fmtBytes(sumBytes(rows))}. Neu: ${names}${fresh.length > 5 ? ' …' : ''}. Gelöscht wird nichts von selbst.`,
        },
      ]);
      // Ging nichts hinaus, obwohl ein Kanal eingerichtet ist, bleibt die Regel für den nächsten Versuch offen
      if (res.length > 0 && !res.some((x) => x.ok)) continue;
      if (res.some((x) => x.ok)) sent++;
    }
    r.lastRun = nowIso();
    r.lastTotal = rows.length;
    r.lastBytes = sumBytes(rows);
    r.lastNew = fresh.length;
    r.seen = rows.map((x) => x.id);
    dirty = true;
    audit('System', 'cleanup.rule.check', r.name, 'ok', { treffer: rows.length, neu: fresh.length });
  }
  if (dirty) saveRules(rules);
  return sent;
}

let started = false;

export function startCleanupScheduler(): void {
  if (started) return;
  started = true;
  const tick = (): void => {
    void runWeekly().catch(() => undefined);
  };
  setTimeout(tick, 5 * 60_000);
  setInterval(tick, 6 * 3600_000);
}
