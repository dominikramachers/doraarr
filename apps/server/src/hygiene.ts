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
const MISMATCH = `${SEERR_ONLY} AND m.seerr_jf_id IS NOT NULL AND EXISTS (SELECT 1 FROM media j WHERE j.jf_id = m.seerr_jf_id AND j.kind = m.kind)`;
const STALE = `${SEERR_ONLY} AND m.seerr_status IN (4, 5) AND NOT (${MISMATCH.replace(SEERR_ONLY + ' AND ', '')})`;
const EMPTY = `${SEERR_ONLY} AND (m.seerr_status IS NULL OR m.seerr_status NOT IN (2, 3, 4, 5)) AND NOT (${MISMATCH.replace(SEERR_ONLY + ' AND ', '')})`;
const SHELLS = 'm.managed = 1 AND m.jf_id IS NULL AND COALESCE(m.has_file, 0) = 0 AND COALESCE(m.monitored, 0) = 0 AND (m.radarr_id IS NOT NULL OR m.sonarr_id IS NOT NULL)';
const LIMIT = 200;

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
    if (titleCache.size > 500) titleCache.clear();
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

const count = (where: string): number => get<{ c: number }>(`SELECT COUNT(*) AS c FROM media m WHERE ${where}`)?.c ?? 0;

async function seerrOnlyItems(where: string) {
  const rows = all<{ id: number; kind: string; tmdb_id: number | null; seerr_id: number; seerr_status: number | null }>(
    `SELECT m.id, m.kind, m.tmdb_id, m.seerr_id, m.seerr_status FROM media m WHERE ${where} ORDER BY m.tmdb_id LIMIT ${LIMIT}`,
  );
  return Promise.all(
    rows.map(async (r) => ({ id: r.id, kind: r.kind, title: await labelOf(r.kind, r.tmdb_id), tmdb: r.tmdb_id, seerrId: r.seerr_id, seerrStatus: r.seerr_status })),
  );
}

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
    seerrStale: { total: count(STALE), items: await seerrOnlyItems(STALE) },
    seerrEmpty: { total: count(EMPTY), items: await seerrOnlyItems(EMPTY) },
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

/**
 * Seerr-Einträge zurücksetzen („Daten löschen“ in Seerr: DELETE /media/{id}). Das entfernt nur den Eintrag in Seerr,
 * nie Dateien. Erlaubt sind nur reine Seerr-Einträge (ohne Jellyfin, Radarr, Sonarr), die nicht offen oder in Bearbeitung
 * sind und zu denen keine Anfrage existiert.
 */
export async function resetSeerrEntries(ids: number[], actor: string): Promise<ResetResult[]> {
  const out: ResetResult[] = [];
  if (!isReady('seerr')) return ids.map((id) => ({ id, title: `#${id}`, ok: false, detail: 'Seerr ist nicht eingerichtet' }));
  for (const id of ids) {
    const r = get<{ id: number; kind: string; tmdb_id: number | null; seerr_id: number | null; seerr_status: number | null; jf_id: string | null; radarr_id: number | null; sonarr_id: number | null }>(
      'SELECT id, kind, tmdb_id, seerr_id, seerr_status, jf_id, radarr_id, sonarr_id FROM media WHERE id = ?',
      id,
    );
    if (!r) {
      out.push({ id, title: `#${id}`, ok: false, detail: 'Nicht mehr im Katalog' });
      continue;
    }
    const info = await seerrInfo(r.kind, r.tmdb_id);
    const fail = (detail: string) => out.push({ id, title: info.label, ok: false, detail });
    if (!r.seerr_id) fail('Kein Seerr-Eintrag');
    else if (r.jf_id || r.radarr_id || r.sonarr_id) fail('Der Titel kommt in Jellyfin, Radarr oder Sonarr vor, hier wird nichts zurückgesetzt');
    else if (r.seerr_status === 2 || r.seerr_status === 3) fail('Der Eintrag ist offen oder in Bearbeitung');
    else if (info.requests === null) fail('Anfragen zum Eintrag nicht prüfbar');
    else if (info.requests > 0) fail(`Es gibt ${info.requests} Anfrage(n) dazu, die beim Zurücksetzen verloren gingen`);
    else {
      try {
        await api('seerr', `/api/v1/media/${r.seerr_id}`, { method: 'DELETE', timeoutMs: 30000 });
        const after = await seerrInfo(r.kind, r.tmdb_id);
        if (after.present) fail('Seerr führt den Eintrag nach dem Zurücksetzen noch');
        else {
          run('DELETE FROM media WHERE id = ?', r.id);
          out.push({ id, title: info.label, ok: true, detail: 'Eintrag in Seerr zurückgesetzt' });
        }
      } catch (e) {
        fail(errMsg(e).slice(0, 200));
      }
    }
  }
  audit(actor, 'hygiene.seerr-reset', `${ids.length} Seerr-Einträge`, out.every((x) => x.ok) ? 'ok' : 'fehler', {
    ok: out.filter((x) => x.ok).map((x) => x.title).slice(0, 20),
    failed: out.filter((x) => !x.ok).map((x) => `${x.title}: ${x.detail}`).slice(0, 20),
  });
  return out;
}
