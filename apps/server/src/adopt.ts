import { existsSync } from 'node:fs';
import { posix } from 'node:path';
import { all, run } from './db.js';
import { api, isReady } from './connectors/index.js';
import { config } from './config.js';
import { ActionError, type Arr, type MediaRef } from './actions.js';
import { runSync } from './sync.js';

/**
 * „Übernehmen“: Ein Titel, der nur in Jellyfin liegt, wird in Radarr/Sonarr angelegt und zeigt auf den bestehenden Ordner.
 * Dateien werden nicht verschoben, umbenannt oder neu geladen (live geprüft, siehe docs/PHASE3.md).
 * Der Pfad in Jellyfin (/jellyfin/media/…) entspricht dem in Radarr/Sonarr (/data/…). Beide Anfänge lassen sich per Umgebung ändern.
 */

const JF_ROOT = (process.env.ADOPT_JELLYFIN_ROOT ?? '/jellyfin/media').replace(/\/+$/, '');
const ARR_ROOT = (process.env.ADOPT_ARR_ROOT ?? '/data').replace(/\/+$/, '');

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Pfad eines Jellyfin-Titels, wie ihn dieser Container lesen kann (nur wenn der Medienordner eingebunden ist). */
export function localPath(jfPath: string): string | null {
  if (!existsSync(config.mediaDir) || !jfPath.startsWith(JF_ROOT + '/')) return null;
  return config.mediaDir + jfPath.slice(JF_ROOT.length);
}

/** Titelordner so, wie Radarr/Sonarr ihn sehen. Wirft einen Fehler, wenn der Titel sich nicht übernehmen lässt. */
export function arrFolderFor(ref: MediaRef): string {
  if (!ref.jf_id || !ref.path) throw new ActionError(400, 'Dieser Titel liegt nicht in Jellyfin (kein Pfad bekannt)');
  const dir = ref.kind === 'movie' ? posix.dirname(ref.path) : ref.path.replace(/\/+$/, '');
  if (!dir.startsWith(JF_ROOT + '/')) throw new ActionError(400, `Der Pfad liegt nicht unter ${JF_ROOT} und lässt sich nicht zuordnen (${dir})`);
  const rel = dir.slice(JF_ROOT.length + 1);
  if (rel.split('/').filter(Boolean).length < 2) {
    throw new ActionError(400, 'Die Datei liegt direkt im Bibliotheksordner und nicht in einem eigenen Titelordner. Radarr braucht einen Ordner je Film.');
  }
  if (ref.kind === 'movie') {
    const shared = all<{ path: string }>("SELECT path FROM media WHERE kind = 'movie' AND jf_id IS NOT NULL AND path IS NOT NULL AND id != ?", ref.id).some(
      (r) => posix.dirname(r.path) === dir,
    );
    if (shared) throw new ActionError(400, 'In diesem Ordner liegen mehrere Filme. Radarr verwaltet je Film einen eigenen Ordner.');
  }
  const local = localPath(dir);
  if (local && !existsSync(local)) throw new ActionError(404, `Ordner nicht gefunden: ${dir}`);
  return ARR_ROOT + '/' + rel;
}

let syncTimer: ReturnType<typeof setTimeout> | undefined;
/** Sonarr braucht für den Import vieler Folgen etwa eine Viertelminute; danach den Katalog abgleichen. */
function syncLater(): void {
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => void runSync(), 45_000);
}

async function waitFor(check: () => Promise<boolean>, tries: number, ms: number): Promise<boolean> {
  for (let i = 0; i < tries; i++) {
    await sleep(ms);
    try {
      if (await check()) return true;
    } catch {
      /* noch nicht lesbar: weiter warten */
    }
  }
  return false;
}

export async function adopt(ref: MediaRef, o: { monitored: boolean; qualityProfileId?: number; wait: boolean }): Promise<{ detail: string }> {
  if (ref.radarr_id || ref.sonarr_id) throw new ActionError(409, 'Wird schon von Radarr/Sonarr verwaltet');
  const movie = ref.kind === 'movie';
  const app: Arr = movie ? 'radarr' : 'sonarr';
  if (!isReady(app)) throw new ActionError(503, `${movie ? 'Radarr' : 'Sonarr'} ist nicht eingerichtet`);
  const folder = arrFolderFor(ref);
  const wantId = movie ? ref.tmdb_id : ref.tvdb_id;
  if (!wantId) throw new ActionError(400, movie ? 'TMDB-ID fehlt' : 'TVDB-ID fehlt');
  const base = movie ? '/api/v3/movie' : '/api/v3/series';

  const found = ((await api(app, base + '/lookup', { query: { term: `${movie ? 'tmdb' : 'tvdb'}:${wantId}` }, timeoutMs: 30000 })).data ?? []) as any[];
  const item = found.find((r) => num(movie ? r.tmdbId : r.tvdbId) === wantId);
  if (!item) throw new ActionError(404, 'Titel bei Radarr/Sonarr nicht gefunden');
  if (num(item.id) > 0) throw new ActionError(409, 'Ist schon in Radarr/Sonarr vorhanden. Bitte den Katalog abgleichen (Einstellungen → System).');

  const profiles = ((await api(app, '/api/v3/qualityprofile')).data ?? []) as any[];
  const profile = o.qualityProfileId ?? num(profiles[0]?.id);
  if (!profiles.some((p) => num(p.id) === profile)) throw new ActionError(400, 'Unbekanntes Qualitätsprofil');

  const body = movie
    ? { ...item, path: folder, qualityProfileId: profile, monitored: o.monitored, minimumAvailability: 'released', addOptions: { searchForMovie: false } }
    : {
        ...item,
        path: folder,
        qualityProfileId: profile,
        monitored: o.monitored,
        seasonFolder: true,
        addOptions: { monitor: o.monitored ? 'existing' : 'none', searchForMissingEpisodes: false, searchForCutoffUnmetEpisodes: false },
      };
  const created = (await api(app, base, { method: 'POST', body, timeoutMs: 60000 })).data;
  const arrId = num(created?.id);
  if (!arrId) throw new ActionError(502, 'Radarr/Sonarr hat keine ID geliefert');
  const col = movie ? 'radarr_id' : 'sonarr_id';
  run(`UPDATE media SET ${col} = ?, managed = 1, monitored = ? WHERE id = ?`, arrId, o.monitored ? 1 : 0, ref.id);
  syncLater();

  if (movie) {
    if (!o.wait) return { detail: 'In Radarr angelegt, die Datei wird gerade erkannt' };
    const seen = await waitFor(async () => !!(await api('radarr', `/api/v3/movie/${arrId}`)).data?.hasFile, 4, 3000);
    if (!seen) {
      // Wirkt die Pfadzuordnung nicht, lieber zurückrollen als einen leeren Eintrag stehen lassen (Dateien bleiben unberührt)
      await api('radarr', `/api/v3/movie/${arrId}`, { method: 'DELETE', query: { deleteFiles: false, addImportExclusion: false } }).catch(() => undefined);
      run('UPDATE media SET radarr_id = NULL, managed = 0, monitored = NULL WHERE id = ?', ref.id);
      throw new ActionError(502, `Radarr hat in ${folder} keine Datei erkannt. Der Eintrag wurde wieder entfernt, die Dateien sind unverändert. Pfadzuordnung prüfen.`);
    }
    return { detail: 'In Radarr übernommen, die Datei wurde erkannt' };
  }
  if (!o.wait) return { detail: 'In Sonarr angelegt, der Import der Folgen läuft im Hintergrund' };
  let files = 0;
  const seen = await waitFor(async () => {
    files = num(((await api('sonarr', `/api/v3/series/${arrId}`)).data?.statistics ?? {}).episodeFileCount);
    return files > 0;
  }, 8, 4000);
  return { detail: seen ? `In Sonarr übernommen, ${files} Folge(n) erkannt` : 'In Sonarr angelegt, der Import der Folgen läuft noch im Hintergrund' };
}
