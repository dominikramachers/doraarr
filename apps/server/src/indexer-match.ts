export interface IndexerView {
  id: number;
  name: string;
  blocked: boolean;
  until: string | null;
}

/**
 * Welche Indexer sind gesperrt? Quellen: die Health-Meldungen des Dienstes (sie nennen die Namen)
 * und der Status in Prowlarr (mit dem Ende der Sperre). Radarr und Sonarr haben dafür keinen eigenen Endpunkt.
 */
export function markBlocked(
  indexers: Array<{ id: number; name: string }>,
  healthMessages: string[],
  prowlarr: Array<{ name: string; until: string }>,
): IndexerView[] {
  const msgs = healthMessages.map((m) => m.toLowerCase());
  return indexers.map((i) => {
    const low = i.name.toLowerCase();
    const via = low === '' ? undefined : prowlarr.find((p) => p.name !== '' && low.includes(p.name.toLowerCase()));
    const viaHealth = low !== '' && msgs.some((m) => m.includes(low));
    return { id: i.id, name: i.name, blocked: !!via || viaHealth, until: via?.until ?? null };
  });
}

export const allBlocked = (v: IndexerView[]): boolean => v.length > 0 && v.every((i) => i.blocked);
