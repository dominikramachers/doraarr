import { randomUUID } from 'node:crypto';
import { run } from './db.js';
import { api, isReady } from './connectors/index.js';
import { HttpError } from './connectors/http.js';
import { audit } from './audit.js';
import { ActionError, clearQueue, mediaRef, type Arr, type MediaRef } from './actions.js';
import { errMsg, nowIso } from './util.js';

/**
 * Korrektes Löschen über alle Systeme (siehe docs/DELETION.md).
 * Reihenfolge: Warteschlange, Radarr/Sonarr (Dateien + Eintrag), Seerr, Jellyfin, Prüfung.
 * Die Schritte sind wiederholbar: ein zweiter Lauf räumt Reste auf.
 */

export interface Step {
  name: string;
  ok: boolean;
  detail: string;
}
export type ItemState = 'wait' | 'run' | 'ok' | 'partial' | 'error' | 'cancelled';
export interface JobItem {
  mediaId: number;
  title: string;
  kind: string;
  state: ItemState;
  steps: Step[];
}
export interface Job {
  id: string;
  actor: string;
  startedAt: string;
  finishedAt?: string;
  exclude: boolean;
  direct: boolean;
  items: JobItem[];
  done: boolean;
  cancelled: boolean;
}

/** Vorgangsliste und Sperre je Titel; das Teil-Löschen (partial.ts) nutzt dieselben. */
export const jobs = new Map<string, Job>();
export const busy = new Set<number>();
export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function getJob(id: string): Job | undefined {
  return jobs.get(id);
}

export function cancelJob(id: string): boolean {
  const j = jobs.get(id);
  if (!j || j.done) return false;
  j.cancelled = true;
  return true;
}

export function startDelete(ids: number[], opts: { exclude: boolean; direct: boolean }, actor: string): Job {
  for (const [k, j] of jobs) {
    if (j.done && j.finishedAt && Date.now() - Date.parse(j.finishedAt) > 2 * 3600_000) jobs.delete(k);
  }
  const refs = [...new Set(ids)].map((i) => mediaRef(i)).filter((r): r is MediaRef => !!r);
  if (refs.length === 0) throw new ActionError(404, 'Keiner der Titel ist (noch) im Katalog');
  const running = refs.find((r) => busy.has(r.id));
  if (running) throw new ActionError(409, `„${running.title}“ wird gerade gelöscht`);
  const job: Job = {
    id: randomUUID(),
    actor,
    startedAt: nowIso(),
    exclude: opts.exclude,
    direct: opts.direct,
    items: refs.map((r) => ({ mediaId: r.id, title: r.year ? `${r.title} (${r.year})` : r.title, kind: r.kind, state: 'wait', steps: [] })),
    done: false,
    cancelled: false,
  };
  for (const r of refs) busy.add(r.id);
  jobs.set(job.id, job);
  void runJob(job);
  return job;
}

async function runJob(job: Job): Promise<void> {
  for (const it of job.items) {
    if (job.cancelled) {
      it.state = 'cancelled';
      busy.delete(it.mediaId);
      continue;
    }
    it.state = 'run';
    const ref = mediaRef(it.mediaId);
    try {
      if (!ref) {
        it.steps.push({ name: 'Prüfung', ok: true, detail: 'Eintrag ist nicht mehr im Katalog' });
        it.state = 'ok';
      } else {
        it.state = await deleteOne(ref, job, it.steps);
      }
    } catch (e) {
      it.steps.push({ name: 'Fehler', ok: false, detail: errMsg(e).slice(0, 220) });
      it.state = 'error';
    }
    busy.delete(it.mediaId);
    audit(job.actor, 'media.delete', `${it.title} (#${it.mediaId})`, it.state === 'ok' ? 'ok' : 'fehler', { state: it.state, steps: it.steps });
  }
  job.done = true;
  job.finishedAt = nowIso();
}

async function arrGone(app: Arr, path: string): Promise<boolean> {
  try {
    await api(app, path);
    return false;
  } catch (e) {
    return e instanceof HttpError && e.status === 404;
  }
}

async function jfExists(id: string): Promise<boolean> {
  const d = (await api('jellyfin', '/Items', { query: { ids: id }, timeoutMs: 30000 })).data;
  return ((d?.Items ?? []) as unknown[]).length > 0;
}

/** true = Seerr kennt den Titel noch, false = nicht mehr, null = nicht prüfbar */
async function seerrHas(ref: MediaRef): Promise<boolean | null> {
  if (!ref.tmdb_id) return null;
  try {
    const d = (await api('seerr', `/api/v1/${ref.kind === 'movie' ? 'movie' : 'tv'}/${ref.tmdb_id}`, { timeoutMs: 20000 })).data;
    return !!d?.mediaInfo;
  } catch {
    return null;
  }
}

async function deleteOne(ref: MediaRef, job: Job, steps: Step[]): Promise<ItemState> {
  const step = async (name: string, fn: () => Promise<string>): Promise<boolean> => {
    try {
      steps.push({ name, ok: true, detail: await fn() });
      return true;
    } catch (e) {
      steps.push({ name, ok: false, detail: errMsg(e).slice(0, 220) });
      return false;
    }
  };

  const app: Arr | null = ref.kind === 'movie' ? (ref.radarr_id ? 'radarr' : null) : ref.sonarr_id ? 'sonarr' : null;
  const arrId = ref.kind === 'movie' ? ref.radarr_id : ref.sonarr_id;
  const arrPath = arrId ? (ref.kind === 'movie' ? `/api/v3/movie/${arrId}` : `/api/v3/series/${arrId}`) : '';
  const label = app === 'radarr' ? 'Radarr' : 'Sonarr';
  const directJf = !app && !!ref.jf_id;

  if (directJf && !job.direct) {
    steps.push({ name: 'Jellyfin', ok: false, detail: 'Nicht in Radarr/Sonarr verwaltet. Löschen geht nur mit der Option „Direkt über Jellyfin“.' });
    return 'error';
  }

  let filesGone = true;
  if (app && arrId) {
    await step('Warteschlange', async () => {
      const n = await clearQueue(ref, {});
      return n > 0 ? `${n} Download(s) entfernt` : 'nichts in der Warteschlange';
    });
    const flag = ref.kind === 'movie' ? 'addImportExclusion' : 'addImportListExclusion';
    filesGone = await step(label, async () => {
      try {
        await api(app, arrPath, { method: 'DELETE', query: { deleteFiles: true, [flag]: job.exclude }, timeoutMs: 180000 });
        return 'Eintrag und Dateien gelöscht' + (job.exclude ? ', auf die Ausschlussliste gesetzt' : '');
      } catch (e) {
        // Sonarr antwortet bei unbekannter ID mit 500, Radarr mit 404: deshalb den Stand abfragen
        if (await arrGone(app, arrPath)) return 'war schon entfernt';
        throw e;
      }
    });
  } else if (directJf && ref.jf_id) {
    const id = ref.jf_id;
    filesGone = await step('Jellyfin', async () => {
      await api('jellyfin', `/Items/${id}`, { method: 'DELETE', timeoutMs: 180000 });
      return 'Titel und Dateien gelöscht';
    });
  }
  if (!filesGone) return 'error';

  if (ref.seerr_id && isReady('seerr')) {
    const sid = ref.seerr_id;
    await step('Seerr', async () => {
      await api('seerr', `/api/v1/media/${sid}`, { method: 'DELETE', timeoutMs: 30000 });
      return 'Eintrag gelöscht, der Titel ist wieder anfragbar';
    });
  }

  if (app && ref.jf_id && isReady('jellyfin')) {
    const jf = ref.jf_id;
    await step('Jellyfin', async () => {
      if (ref.path) await api('jellyfin', '/Library/Media/Updated', { method: 'POST', body: { Updates: [{ Path: ref.path, UpdateType: 'Deleted' }] } });
      for (let i = 0; i < 4; i++) {
        await sleep(3000);
        if (!(await jfExists(jf))) return 'Eintrag aus der Bibliothek entfernt';
      }
      // Die Dateien sind weg; den übrig gebliebenen Bibliothekseintrag entfernen
      await api('jellyfin', `/Items/${jf}`, { method: 'DELETE', timeoutMs: 120000 });
      return 'Eintrag entfernt (die Aktualisierung der Bibliothek war zu langsam)';
    });
  }

  // Prüfung: jedes System muss bestätigen, dass nichts mehr da ist
  const problems: string[] = [];
  const notes: string[] = [];
  if (app && arrId) {
    if (await arrGone(app, arrPath)) notes.push(`${label} ✓`);
    else problems.push(`${label} kennt den Titel noch`);
  }
  if (ref.seerr_id && isReady('seerr')) {
    const has = await seerrHas(ref);
    if (has === true) problems.push('Seerr führt den Titel noch');
    else notes.push(has === false ? 'Seerr ✓' : 'Seerr (nicht prüfbar)');
  }
  if (ref.jf_id && isReady('jellyfin')) {
    try {
      if (await jfExists(ref.jf_id)) problems.push('Jellyfin zeigt den Titel noch');
      else notes.push('Jellyfin ✓');
    } catch (e) {
      problems.push('Jellyfin nicht prüfbar: ' + errMsg(e).slice(0, 80));
    }
  }
  steps.push({ name: 'Prüfung', ok: problems.length === 0, detail: problems.length > 0 ? problems.join('; ') : notes.join(', ') || 'nichts zu prüfen' });

  if (steps.every((s) => s.ok)) {
    run('DELETE FROM media WHERE id = ?', ref.id);
    return 'ok';
  }
  return 'partial';
}
