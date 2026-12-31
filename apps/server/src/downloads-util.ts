/** Reine Auswertung der Historie von Radarr/Sonarr (ohne Netz und Datenbank). */
export interface Ev {
  date: string;
  type: string;
  mediaId: number;
  seriesId: number | null;
  season?: number;
  title: string;
  group: string;
  downloadId: string;
  release: string;
  message: string;
  indexer: string;
  quality: string;
}

export const FAILED = 'downloadFailed';
export const IMPORTED = ['downloadFolderImported', 'movieFileImported', 'seriesFolderImported'];

export function byMedia(events: Ev[]): Map<number, Ev[]> {
  const out = new Map<number, Ev[]>();
  for (const e of [...events].sort((a, b) => a.date.localeCompare(b.date))) {
    const list = out.get(e.mediaId);
    if (list) list.push(e);
    else out.set(e.mediaId, [e]);
  }
  return out;
}

/** Fehlschläge seit dem letzten Import und seit `since`, je Download einmal (älteste zuerst). */
export function failuresSince(list: Ev[], since: string): Ev[] {
  let from = since;
  for (const e of list) if (IMPORTED.includes(e.type) && e.date > from) from = e.date;
  const seen = new Map<string, Ev>();
  for (const e of list) if (e.type === FAILED && e.date > from) seen.set(e.downloadId || e.date, e);
  return [...seen.values()];
}

export function importedAfter(list: Ev[], since: string): boolean {
  return list.some((e) => IMPORTED.includes(e.type) && e.date > since);
}

export interface Done {
  mediaId: number;
  title: string;
  group: string;
  downloadId: string;
  ok: boolean;
  again: boolean;
  attempts: number;
  date: string;
  quality: string;
  message: string;
}

/** Je Titel ein Eintrag: letzter Abschluss und wie viele Versuche dafür nötig waren. */
export function finished(events: Ev[]): Done[] {
  const out: Done[] = [];
  for (const list of byMedia(events).values()) {
    let tries = new Set<string>();
    let last: Done | null = null;
    for (const e of list) {
      const ok = IMPORTED.includes(e.type);
      if (e.type === 'grabbed') {
        tries.add(e.downloadId || e.date);
        if (last && !last.ok) last.again = true;
      }
      if (!ok && e.type !== FAILED) continue;
      tries.add(e.downloadId || e.date);
      last = { mediaId: e.mediaId, title: e.title, group: e.group, downloadId: e.downloadId, ok, again: false, attempts: tries.size, date: e.date, quality: e.quality, message: ok ? '' : e.message };
      if (ok) tries = new Set();
    }
    if (last) out.push(last);
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

export type LiveState = 'active' | 'waiting' | 'paused';

/**
 * Was SABnzbd mit jedem Eintrag der Warteschlange gerade tut. Es meldet auch Wartende als „Downloading“,
 * geladen wird aber der Reihe nach: nur der erste, der nicht angehalten ist.
 */
export function liveStates(slots: Array<{ status?: unknown; priority?: unknown }>, allPaused: boolean): LiveState[] {
  let busy = false;
  return slots.map((s) => {
    if (s.status === 'Paused' || (allPaused && s.priority !== 'Force')) return 'paused';
    if (busy || (s.status !== 'Downloading' && s.status !== 'Fetching')) return 'waiting';
    busy = true;
    return 'active';
  });
}
