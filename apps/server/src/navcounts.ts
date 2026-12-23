import { api, isReady } from './connectors/index.js';
import { queueCount } from './sabstate.js';

/** Zahlen für die Navigation. `null` heißt: Quelle nicht lesbar. */
export async function navCounts(): Promise<{ requests: number | null; downloads: number | null }> {
  const requests = isReady('seerr')
    ? await api('seerr', '/api/v1/request/count', { timeoutMs: 8000 })
        .then((r) => Number((r.data as { pending?: unknown } | null)?.pending) || 0)
        .catch(() => null)
    : null;
  return { requests, downloads: await queueCount() };
}
