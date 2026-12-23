/** Reine Regeln für hängende Importe (ohne Netz und Datenbank). */

/** Meldung von Sonarr bzw. Radarr, wenn ein Release nur über die ID zugeordnet wurde. */
export const ID_MATCH = /release was matched to (series|movie) by ID/i;

export function queueMessages(r: any): string[] {
  const out: string[] = [];
  if (r.errorMessage) out.push(String(r.errorMessage));
  for (const m of (r.statusMessages ?? []) as any[]) {
    const lines = ((m?.messages ?? []) as unknown[]).map(String);
    if (lines.length > 0) out.push(...lines);
    else if (m?.title) out.push(String(m.title));
  }
  return [...new Set(out.map((x) => x.slice(0, 400)))];
}

/** Fertig geladen, aber Radarr/Sonarr importiert nicht von selbst. */
export function isStuck(r: any): boolean {
  if (r.status !== 'completed') return false;
  const state = String(r.trackedDownloadState ?? '');
  if (state === 'importBlocked' || state === 'importFailed') return true;
  return state === 'importPending' && (r.trackedDownloadStatus === 'warning' || r.trackedDownloadStatus === 'error');
}

/** Die Zuordnung über die ID ist die einzige Meldung des Downloads. */
export function onlyIdMessage(records: any[]): boolean {
  const all = records.flatMap(queueMessages);
  return all.length > 0 && all.every((m) => ID_MATCH.test(m));
}

export interface Candidate {
  targetIds: number[];
  existing: boolean;
  rejections: string[];
}

/** Warum nicht automatisch importiert wird; null = alle Bedingungen erfüllt. */
export function blockReason(v: { idOnly: boolean; expected: number[]; files: Candidate[] }): string | null {
  if (!v.idOnly) return 'andere Meldung als die Zuordnung über die ID';
  if (v.expected.length === 0) return 'Download steht nicht als geladen im Verlauf';
  if (v.files.length === 0) return 'keine Datei gefunden';
  const seen = new Set<number>();
  for (const f of v.files) {
    if (f.rejections.length > 0) return 'Ablehnungsgrund: ' + f.rejections[0];
    if (f.targetIds.length === 0) return 'Folge bzw. Film nicht erkannt';
    for (const id of f.targetIds) {
      if (!v.expected.includes(id)) return 'erkannt wurde etwas anderes als geladen';
      if (seen.has(id)) return 'mehrere Dateien für dasselbe Ziel';
      seen.add(id);
    }
    if (f.existing) return 'es gibt schon eine Datei';
  }
  return null;
}
