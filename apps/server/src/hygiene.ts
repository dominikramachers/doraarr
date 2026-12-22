import { all, get, run } from './db.js';
import { api, isReady } from './connectors/index.js';
import { audit } from './audit.js';
import { syncState } from './sync.js';
import { errMsg } from './util.js';

/**
 * Hygiene: Unstimmigkeiten zwischen den Systemen finden und, wo es sicher ist, beheben.
 * Behoben wird nur in Seerr (Eintrag zurücksetzen); Radarr, Sonarr, Jellyfin und Dateien fasst dieses Modul nie an.
 */

const SEERR_ONLY = 'm.jf_id IS NULL AND m.radarr_id IS NULL AND m.sonarr_id IS NULL AND m.seerr_id IS NOT NULL';
/** Der Seerr-Eintrag zeigt auf einen Jellyfin-Titel, den der Katalog unter anderer TMDB-Nummer führt */
const MISMATCH_CORE = 'm.seerr_jf_id IS NOT NULL AND EXISTS (SELECT 1 FROM media j WHERE j.jf_id = m.seerr_jf_id AND j.kind = m.kind)';
const MISMATCH = `${SEERR_ONLY} AND ${MISMATCH_CORE}`;
const NOT_MISMATCH = `NOT (${MISMATCH_CORE})`;
const STALE = `${SEERR_ONLY} AND m.seerr_status IN (4, 5) AND ${NOT_MISMATCH}`;
/**
 * Altlasten: Seerr führt den Eintrag als „gelöscht“ (7) oder „unbekannt“ (1). Das ist der Normalzustand nach dem Löschen
 * in Jellyfin und kein Fehler; sie zählen deshalb in keiner Warnung.
 */
const LEGACY = `${SEERR_ONLY} AND m.seerr_status IN (1, 7) AND ${NOT_MISMATCH}`;
const EMPTY = `${SEERR_ONLY} AND (m.seerr_status IS NULL OR m.seerr_status NOT IN (1, 2, 3, 4, 5, 7)) AND ${NOT_MISMATCH}`;
const SHELLS = 'm.managed = 1 AND m.jf_id IS NULL AND COALESCE(m.has_file, 0) = 0 AND COALESCE(m.monitored, 0) = 0 AND (m.radarr_id IS NOT NULL OR m.sonarr_id IS NOT NULL)';
const LIMIT = 200;
const LEGACY_PREVIEW = 30;

const titleCache = new Map<string, string>();

interface SeerrInfo {
  label: string;
  requests: number | null;
  present: boolean;
}

/** Titel und Anzahl der Anfragen eines Seerr-Titels (Seerr kennt zur Medien-ID nur die TMDB-Nummer). */
async function seerrInfo(kind: string, tmdb: number | null): Promise<SeerrInfo> {
  const key = `${kind}:${tmdb}`;
  if (!tmdb) return { label: 'Unbekannt', requests: null, present: false };
  try {
    const d = (await api('seerr', `/api/v1/${kind === 'movie' ? 'movie' : 'tv'}/${tmdb}`, { timeoutMs: 15000 })).data;
    const name = String(d?.title ?? d?.name ?? '');
    const year = String(d?.releaseDate ?? d?.firstAirDate ?? '').slice(0, 4);
    const label = name ? (year ? `${name} (${year})` : name) : `TMDB ${tmdb}`;
    if (titleCache.size > 1500) titleCache.clear();
    titleCache.set(key, label);
    const reqs = d?.mediaInfo?.requests;
    return { label, requests: Array.isArray(reqs) ? reqs.length : null, present: !!d?.mediaInfo };
  } catch {
    return { label: titleCache.get(key) ?? `TMDB ${tmdb}`, requests: null, present: false };
  }
}

async function labelOf(kind: string, tmdb: number | null): Promise<string> {
  const hit = titleCache.get(`${kind}:${tmdb}`);
  return hit ?? (await seerrInfo(kind, tmdb)).label;
}

/** Nur aus dem Zwischenspeicher, ohne Abruf bei Seerr (für lange Listen). */
const cachedLabel = (kind: string, tmdb: number | null): string => titleCache.get(`${kind}:${tmdb}`) ?? `${kind === 'movie' ? 'Film' : 'Serie'} · TMDB ${tmdb ?? '?'}`;

/** Führt fn für alle Einträge mit höchstens n gleichzeitigen Aufrufen aus; die Reihenfolge der Ergebnisse bleibt erhalten. */
async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const k = next++;
        out[k] = await fn(items[k] as T);
      }
    }),
  );
  return out;
}

const count = (where: string): number => get<{ c: number }>(`SELECT COUNT(*) AS c FROM media m WHERE ${where}`)?.c ?? 0;

async function seerrOnlyItems(where: string, resolve: boolean, limit = LIMIT) {
  const rows = all<{ id: number; kind: string; tmdb_id: number | null; seerr_id: number; seerr_status: number | null }>(
    `SELECT m.id, m.kind, m.tmdb_id, m.seerr_id, m.seerr_status FROM media m WHERE ${where} ORDER BY m.tmdb_id LIMIT ${limit}`,
  );
  return Promise.all(
    rows.map(async (r) => ({
      id: r.id,
      kind: r.kind,
      title: resolve ? await labelOf(r.kind, r.tmdb_id) : cachedLabel(r.kind, r.tmdb_id),
      tmdb: r.tmdb_id,
      seerrId: r.seerr_id,
      seerrStatus: r.seerr_status,
    })),
  );
}

/** Nur die Anzahlen, ohne Abrufe bei Seerr (für Zabbix) */
export const hygieneCounts = () => ({
  seerrMismatch: count(MISMATCH),
  seerrStale: count(STALE),
  seerrEmpty: count(EMPTY),
  seerrLegacy: count(LEGACY),
  shells: count(SHELLS),
  audioMissing: count('m.audio_de = 0'),
});

export async function buildHygiene() {
  const mismatchRows = all<any>(
    `SELECT m.id, m.kind, m.tmdb_id AS tmdb, m.seerr_id AS seerrId, m.seerr_status AS seerrStatus,
            j.title AS jfTitle, j.year AS jfYear, j.tmdb_id AS jfTmdb
     FROM media m JOIN media j ON j.jf_id = m.seerr_jf_id AND j.kind = m.kind
     WHERE ${MISMATCH} ORDER BY j.title COLLATE NOCASE LIMIT ${LIMIT}`,
  );
  const mismatch = await Promise.all(mismatchRows.map(async (r) => ({ ...r, title: await labelOf(r.kind, r.tmdb) })));

  const shells = all<any>(
    `SELECT m.id, m.kind, m.title, m.year, m.size_bytes AS sizeBytes FROM media m WHERE ${SHELLS} ORDER BY m.title COLLATE NOCASE LIMIT ${LIMIT}`,
  );
  const audio = all<any>(
    `SELECT m.id, m.kind, m.title, m.year, m.audio_missing AS missing, m.audio_total AS total
     FROM media m WHERE m.audio_de = 0 ORDER BY m.title COLLATE NOCASE LIMIT ${LIMIT}`,
  );

  return {
    generatedAt: new Date().toISOString(),
    lastSync: syncState.finishedAt ?? null,
    seerrMismatch: { total: count(MISMATCH), items: mismatch },
    seerrStale: { total: count(STALE), items: await seerrOnlyItems(STALE, true) },
    seerrEmpty: { total: count(EMPTY), items: await seerrOnlyItems(EMPTY, true) },
    seerrLegacy: {
      total: count(LEGACY),
      deleted: count(`${LEGACY} AND m.seerr_status = 7`),
      unknown: count(`${LEGACY} AND m.seerr_status = 1`),
      ids: all<{ id: number }>(`SELECT m.id FROM media m WHERE ${LEGACY} ORDER BY m.id`).map((r) => r.id),
      items: await seerrOnlyItems(LEGACY, false, LEGACY_PREVIEW),
    },
    shells: { total: count(SHELLS), items: shells },
    audio: {
      total: count('m.audio_de = 0'),
      checked: count('m.audio_total > 0'),
      unknown: count('m.audio_total > 0 AND m.audio_de IS NULL'),
      items: audio,
    },
  };
}

export interface ResetResult {
  id: number;
  title: string;
  ok: boolean;
  detail: string;
}

interface Checked extends ResetResult {
  seerrId: number | null;
  kind: string;
  tmdb: number | null;
}

/**
 * Prüft, ob ein Eintrag zurückgesetzt werden darf. Erlaubt sind nur reine Seerr-Einträge (ohne Jellyfin, Radarr, Sonarr),
 * die nicht offen oder in Bearbeitung sind und zu denen keine Anfrage existiert.
 */
async function checkEntry(id: number): Promise<Checked> {
  const r = get<{ id: number; kind: string; tmdb_id: number | null; seerr_id: number | null; seerr_status: number | null; jf_id: string | null; radarr_id: number | null; sonarr_id: number | null }>(
    'SELECT id, kind, tmdb_id, seerr_id, seerr_status, jf_id, radarr_id, sonarr_id FROM media WHERE id = ?',
    id,
  );
  if (!r) return { id, title: `#${id}`, ok: false, detail: 'Nicht mehr im Katalog', seerrId: null, kind: '', tmdb: null };
  const info = await seerrInfo(r.kind, r.tmdb_id);
  const base = { id, title: info.label, seerrId: r.seerr_id, kind: r.kind, tmdb: r.tmdb_id };
  const no = (detail: string): Checked => ({ ...base, ok: false, detail });
  if (!r.seerr_id) return no('Kein Seerr-Eintrag');
  if (r.jf_id || r.radarr_id || r.sonarr_id) return no('Der Titel kommt in Jellyfin, Radarr oder Sonarr vor, hier wird nichts zurückgesetzt');
  if (r.seerr_status === 2 || r.seerr_status === 3) return no('Der Eintrag ist offen oder in Bearbeitung');
  if (info.requests === null) return no('Anfragen zum Eintrag nicht prüfbar');
  if (info.requests > 0) return no(`Es gibt ${info.requests} Anfrage(n) dazu, die beim Zurücksetzen verloren gingen`);
  return { ...base, ok: true, detail: 'Kann zurückgesetzt werden' };
}

/**
 * Seerr-Einträge zurücksetzen („Daten löschen“ in Seerr: DELETE /media/{id}). Das entfernt nur den Eintrag in Seerr,
 * nie Dateien. Mit dryRun wird nur geprüft (Vorschau), nichts verändert.
 */
export async function resetSeerrEntries(ids: number[], actor: string, dryRun = false): Promise<ResetResult[]> {
  if (!isReady('seerr')) return ids.map((id) => ({ id, title: `#${id}`, ok: false, detail: 'Seerr ist nicht eingerichtet' }));
  const out = await pool(ids, dryRun ? 4 : 3, async (id): Promise<ResetResult> => {
    const c = await checkEntry(id);
    const plain = (ok: boolean, detail: string): ResetResult => ({ id, title: c.title, ok, detail });
    if (dryRun || !c.ok) return plain(c.ok, c.detail);
    try {
      await api('seerr', `/api/v1/media/${c.seerrId}`, { method: 'DELETE', timeoutMs: 30000 });
      const after = await seerrInfo(c.kind, c.tmdb);
      if (after.present) return plain(false, 'Seerr führt den Eintrag nach dem Zurücksetzen noch');
      run('DELETE FROM media WHERE id = ?', id);
      return plain(true, 'Eintrag in Seerr zurückgesetzt');
    } catch (e) {
      return plain(false, errMsg(e).slice(0, 200));
    }
  });
  if (!dryRun) {
    audit(actor, 'hygiene.seerr-reset', `${ids.length} Seerr-Einträge`, out.every((x) => x.ok) ? 'ok' : 'fehler', {
      ok: out.filter((x) => x.ok).map((x) => x.title).slice(0, 20),
      failed: out.filter((x) => !x.ok).map((x) => `${x.title}: ${x.detail}`).slice(0, 20),
    });
  }
  return out;
}
