import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { audit } from './audit.js';
import { api, isReady, jellyfinItems } from './connectors/index.js';
import { ActionError, clearQueue, setMonitored, type MediaRef } from './actions.js';
import { busy, jobs, sleep, type ItemState, type Job, type Step } from './deleter.js';
import { localPath } from './adopt.js';
import { runSync } from './sync.js';
import { errMsg, nowIso } from './util.js';

/**
 * Teil-Löschen einer Serie: einzelne Staffeln oder Folgen.
 * Warteschlange, Überwachung aus, Dateien in Sonarr löschen, Jellyfin bereinigen, Seerr zurücksetzen, Prüfung.
 * Die Serie selbst bleibt in Sonarr, Jellyfin und Seerr bestehen.
 */

export interface PartialScope {
  seasons: number[];
  episodeIds: number[];
}

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export function startPartialDelete(ref: MediaRef, scope: PartialScope, opts: { unmonitor: boolean; resetSeerr: boolean }, actor: string): Job {
  for (const [k, j] of jobs) {
    if (j.done && j.finishedAt && Date.now() - Date.parse(j.finishedAt) > 2 * 3600_000) jobs.delete(k);
  }
  if (ref.kind !== 'series' || !ref.sonarr_id) throw new ActionError(400, 'Teil-Löschen gibt es nur für Serien, die Sonarr verwaltet');
  if (scope.seasons.length === 0 && scope.episodeIds.length === 0) throw new ActionError(400, 'Nichts ausgewählt');
  if (busy.has(ref.id)) throw new ActionError(409, `„${ref.title}“ wird gerade bearbeitet`);
  const parts: string[] = [];
  if (scope.seasons.length > 0) parts.push(scope.seasons.map((s) => (s === 0 ? 'Specials' : 'Staffel ' + s)).join(', '));
  if (scope.episodeIds.length > 0) parts.push(`${scope.episodeIds.length} Folge(n)`);
  const job: Job = {
    id: randomUUID(),
    actor,
    startedAt: nowIso(),
    exclude: false,
    direct: false,
    items: [{ mediaId: ref.id, title: `${ref.title}: ${parts.join(' + ')}`, kind: 'series', state: 'wait', steps: [] }],
    done: false,
    cancelled: false,
  };
  busy.add(ref.id);
  jobs.set(job.id, job);
  void runPartial(job, ref, scope, opts);
  return job;
}

async function runPartial(job: Job, ref: MediaRef, scope: PartialScope, opts: { unmonitor: boolean; resetSeerr: boolean }): Promise<void> {
  const it = job.items[0]!;
  it.state = 'run';
  try {
    it.state = await partialOne(ref, scope, opts, it.steps);
  } catch (e) {
    it.steps.push({ name: 'Fehler', ok: false, detail: errMsg(e).slice(0, 220) });
    it.state = 'error';
  }
  busy.delete(ref.id);
  audit(job.actor, 'media.delete.parts', it.title, it.state === 'ok' ? 'ok' : 'fehler', { state: it.state, scope, steps: it.steps });
  job.done = true;
  job.finishedAt = nowIso();
  setTimeout(() => void runSync(), 3000); // Größe und Zähler im Katalog aktualisieren
}

/** IDs, die Jellyfin noch kennt */
async function jfStill(ids: string[]): Promise<string[]> {
  const left: string[] = [];
  for (let i = 0; i < ids.length; i += 40) {
    const d = (await api('jellyfin', '/Items', { query: { ids: ids.slice(i, i + 40).join(',') }, timeoutMs: 30000 })).data;
    for (const x of (d?.Items ?? []) as any[]) left.push(String(x.Id));
  }
  return left;
}

const gb = (b: number): string => (b / 1024 ** 3).toFixed(2).replace('.', ',') + ' GB';

async function partialOne(ref: MediaRef, scope: PartialScope, opts: { unmonitor: boolean; resetSeerr: boolean }, steps: Step[]): Promise<ItemState> {
  const step = async (name: string, fn: () => Promise<string>): Promise<boolean> => {
    try {
      steps.push({ name, ok: true, detail: await fn() });
      return true;
    } catch (e) {
      steps.push({ name, ok: false, detail: errMsg(e).slice(0, 220) });
      return false;
    }
  };
  const sid = ref.sonarr_id!;
  const inScope = (e: any): boolean => scope.seasons.includes(num(e.seasonNumber)) || scope.episodeIds.includes(num(e.id));
  const readEpisodes = async (): Promise<any[]> =>
    ((await api('sonarr', '/api/v3/episode', { query: { seriesId: sid, includeEpisodeFile: true }, timeoutMs: 60000 })).data ?? []) as any[];

  const eps = (await readEpisodes()).filter(inScope);
  if (eps.length === 0) throw new ActionError(404, 'Keine passenden Folgen in Sonarr gefunden');
  const withFile = eps.filter((e) => e.hasFile && num(e.episodeFileId) > 0);
  const fileIds = [...new Set(withFile.map((e) => num(e.episodeFileId)))];
  const bytes = withFile.reduce((a, e) => a + num(e.episodeFile?.size), 0);
  // Einzelne Folgen, die nicht schon über ihre Staffel erfasst sind
  const extra = eps.filter((e) => !scope.seasons.includes(num(e.seasonNumber))).map((e) => num(e.id));

  // Jellyfin-Folgen vorab merken (nach dem Löschen sind die Dateien nicht mehr zuzuordnen)
  let jfEps: Array<{ id: string; path: string }> = [];
  if (ref.jf_id && isReady('jellyfin')) {
    const want = new Set(eps.map((e) => `${num(e.seasonNumber)}x${num(e.episodeNumber)}`));
    const items = await jellyfinItems({ ParentId: ref.jf_id, IncludeItemTypes: 'Episode', Fields: 'Path' });
    jfEps = items.filter((i) => want.has(`${num(i.ParentIndexNumber)}x${num(i.IndexNumber)}`)).map((i) => ({ id: String(i.Id), path: String(i.Path ?? '') }));
  }

  await step('Warteschlange', async () => {
    let n = 0;
    for (const s of scope.seasons) n += await clearQueue(ref, { seasonNumber: s });
    if (extra.length > 0) n += await clearQueue(ref, { episodeIds: extra });
    return n > 0 ? `${n} Download(s) entfernt` : 'nichts in der Warteschlange';
  });

  if (opts.unmonitor) {
    await step('Überwachung', async () => {
      for (const s of scope.seasons) await setMonitored(ref, false, { seasonNumber: s }, false);
      if (extra.length > 0) await setMonitored(ref, false, { episodeIds: extra }, false);
      return `${eps.length} Folge(n) nicht mehr überwacht, Sonarr lädt sie nicht neu`;
    });
  } else {
    steps.push({ name: 'Überwachung', ok: true, detail: 'unverändert. Sonarr kann gelöschte Folgen erneut suchen.' });
  }

  const filesGone = await step('Sonarr', async () => {
    if (fileIds.length === 0) return 'keine Dateien vorhanden';
    try {
      for (let i = 0; i < fileIds.length; i += 100) {
        await api('sonarr', '/api/v3/episodefile/bulk', { method: 'DELETE', body: { episodeFileIds: fileIds.slice(i, i + 100) }, timeoutMs: 180000 });
      }
    } catch {
      // Sammelaufruf liefert bei einer unbekannten ID 500: dann einzeln löschen (404 = schon weg)
      for (const id of fileIds) {
        try {
          await api('sonarr', `/api/v3/episodefile/${id}`, { method: 'DELETE', timeoutMs: 60000 });
        } catch (e) {
          if (!(e instanceof Error && /HTTP 404/.test(e.message))) throw e;
        }
      }
    }
    const rest = (await readEpisodes()).filter(inScope).filter((e) => e.hasFile).length;
    if (rest > 0) throw new Error(`${rest} Folge(n) haben noch eine Datei`);
    return `${fileIds.length} Datei(en) gelöscht (${gb(bytes)})`;
  });
  if (!filesGone) return 'error';

  if (jfEps.length > 0) {
    await step('Jellyfin', async () => {
      const ids = jfEps.map((x) => x.id);
      for (let i = 0; i < jfEps.length; i += 100) {
        await api('jellyfin', '/Library/Media/Updated', {
          method: 'POST',
          body: { Updates: jfEps.slice(i, i + 100).map((x) => ({ Path: x.path, UpdateType: 'Deleted' })) },
        }).catch(() => undefined);
      }
      await api('jellyfin', `/Items/${ref.jf_id}/Refresh`, {
        method: 'POST',
        query: { MetadataRefreshMode: 'ValidationOnly', ImageRefreshMode: 'None', ReplaceAllMetadata: false, ReplaceAllImages: false },
      }).catch(() => undefined);
      let left = ids;
      for (let i = 0; i < 5 && left.length > 0; i++) {
        await sleep(3000);
        left = await jfStill(left);
      }
      if (left.length === 0) return `${ids.length} Folge(n) aus der Bibliothek entfernt`;
      // Sonarr hat die Dateien gelöscht; die übrigen Bibliothekseinträge einzeln entfernen, nie bei vorhandener Datei
      const byId = new Map(jfEps.map((x) => [x.id, x.path]));
      for (const id of left) {
        const lp = localPath(byId.get(id) ?? '');
        if (lp && existsSync(lp)) throw new Error('Die Datei einer Folge ist noch vorhanden, der Eintrag bleibt: ' + lp);
        await api('jellyfin', `/Items/${id}`, { method: 'DELETE', timeoutMs: 60000 });
      }
      return `${ids.length} Folge(n) entfernt (${left.length} davon einzeln, die Aktualisierung war zu langsam)`;
    });
  }

  if (opts.resetSeerr && ref.seerr_id && isReady('seerr')) {
    const sid2 = ref.seerr_id;
    await step('Seerr', async () => {
      await api('seerr', `/api/v1/media/${sid2}`, { method: 'DELETE', timeoutMs: 30000 });
      return 'Eintrag zurückgesetzt. Seerr legt ihn beim nächsten Jellyfin-Abgleich mit dem aktuellen Stand neu an.';
    });
  }

  const problems: string[] = [];
  const notes: string[] = [];
  try {
    const rest = (await readEpisodes()).filter(inScope).filter((e) => e.hasFile).length;
    if (rest > 0) problems.push(`Sonarr: ${rest} Folge(n) mit Datei`);
    else notes.push('Sonarr ✓');
  } catch (e) {
    problems.push('Sonarr nicht prüfbar: ' + errMsg(e).slice(0, 80));
  }
  if (jfEps.length > 0) {
    try {
      const left = await jfStill(jfEps.map((x) => x.id));
      if (left.length > 0) problems.push(`Jellyfin zeigt noch ${left.length} Folge(n)`);
      else notes.push('Jellyfin ✓');
    } catch (e) {
      problems.push('Jellyfin nicht prüfbar: ' + errMsg(e).slice(0, 80));
    }
  }
  steps.push({ name: 'Prüfung', ok: problems.length === 0, detail: problems.length > 0 ? problems.join('; ') : notes.join(', ') });
  return steps.every((s) => s.ok) ? 'ok' : 'partial';
}
