import type { FastifyInstance } from 'fastify';
import { all } from './db.js';
import { api, isReady } from './connectors/index.js';
import { allBlocked, markBlocked, type IndexerView } from './indexer-match.js';
import { errMsg } from './util.js';

/**
 * Indexer-Limit-Wächter (Phase 5, Schritt 4). Ist jeder Indexer eines Dienstes gesperrt (z. B. wegen des Abruflimits, HTTP 429),
 * lehnt Managarr Suchen für diesen Dienst ab. Sonst würde jede Suche nur weitere Anfragen verbrauchen und nichts finden.
 */

export type Arr = 'radarr' | 'sonarr';

export interface GuardState {
  app: Arr;
  indexers: IndexerView[];
  total: number;
  blocked: number;
  allBlocked: boolean;
  checkedAt: string;
}

const LABEL: Record<Arr, string> = { radarr: 'Radarr', sonarr: 'Sonarr' };
const TTL = 60_000;
const cache = new Map<Arr, { at: number; data: GuardState }>();

async function prowlarrBlocked(): Promise<Array<{ name: string; until: string }>> {
  if (!isReady('prowlarr')) return [];
  try {
    const idx = ((await api('prowlarr', '/api/v1/indexer')).data ?? []) as any[];
    const st = ((await api('prowlarr', '/api/v1/indexerstatus')).data ?? []) as any[];
    const now = Date.now();
    return st
      .filter((s) => s.disabledTill && Date.parse(s.disabledTill) > now)
      .map((s) => ({ name: String(idx.find((i) => i.id === s.indexerId)?.name ?? ''), until: String(s.disabledTill) }));
  } catch {
    return [];
  }
}

/** Zustand der Indexer eines Dienstes (eine Minute zwischengespeichert). null, wenn der Dienst nicht eingerichtet ist. */
export async function guardState(app: Arr, force = false): Promise<GuardState | null> {
  if (!isReady(app)) return null;
  const hit = cache.get(app);
  if (!force && hit && Date.now() - hit.at < TTL) return hit.data;
  const [list, health, pb] = await Promise.all([
    api(app, '/api/v3/indexer').then((r) => (r.data ?? []) as any[]),
    api(app, '/api/v3/health')
      .then((r) => (r.data ?? []) as any[])
      .catch(() => [] as any[]),
    prowlarrBlocked(),
  ]);
  const msgs = health.filter((h) => /^Indexer(LongTerm)?StatusCheck$/.test(String(h.source ?? ''))).map((h) => String(h.message ?? ''));
  const usable = list.filter((i) => i.enableAutomaticSearch || i.enableInteractiveSearch).map((i) => ({ id: Number(i.id), name: String(i.name ?? '') }));
  const indexers = markBlocked(usable, msgs, pb);
  const data: GuardState = {
    app,
    indexers,
    total: indexers.length,
    blocked: indexers.filter((i) => i.blocked).length,
    allBlocked: allBlocked(indexers),
    checkedAt: new Date().toISOString(),
  };
  cache.set(app, { at: Date.now(), data });
  return data;
}

const fmtUntil = (s: string): string =>
  new Date(s).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

function blockedText(g: GuardState): string {
  const names = g.indexers.map((i) => (i.until ? `${i.name} (bis ${fmtUntil(i.until)} Uhr)` : i.name)).join(', ');
  return `Alle Indexer von ${LABEL[g.app]} sind gerade gesperrt: ${names}. Eine Suche würde nur weitere Anfragen verbrauchen und nichts finden. Bitte nach Ablauf der Sperre erneut suchen.`;
}

const appOf = (kind: string): Arr => (kind === 'movie' ? 'radarr' : 'sonarr');

/** Hängt den Wächter vor die Such-Endpunkte (einzeln, interaktiv, Mehrfachsuche). Fällt die Prüfung aus, wird nicht blockiert. */
export function registerIndexerGuard(app: FastifyInstance): void {
  app.addHook('preHandler', async (req, reply) => {
    const url = req.routeOptions?.url ?? '';
    const single = (req.method === 'POST' && url === '/api/v1/media/:id/search') || (req.method === 'GET' && url === '/api/v1/media/:id/releases');
    const bulkBody = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const bulk = req.method === 'POST' && url === '/api/v1/media/bulk' && bulkBody.action === 'search';
    if (!single && !bulk) return;

    let ids: number[] = [];
    if (single) ids = [Number((req.params as { id?: string }).id)];
    else if (Array.isArray(bulkBody.ids)) ids = bulkBody.ids.filter((x): x is number => typeof x === 'number' && Number.isInteger(x)).slice(0, 200);
    ids = ids.filter((x) => Number.isInteger(x));
    if (ids.length === 0) return;

    const rows = all<{ kind: string }>(`SELECT DISTINCT kind FROM media WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids);
    for (const app2 of new Set(rows.map((r) => appOf(r.kind)))) {
      const g = await guardState(app2).catch(() => null);
      if (g?.allBlocked) return reply.code(429).send({ error: blockedText(g) });
    }
    return;
  });
}

export async function indexerRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/indexers', { config: { perm: 'read' } }, async () => {
    const out: Record<string, GuardState | { error: string } | null> = {};
    for (const a of ['radarr', 'sonarr'] as const) {
      try {
        out[a] = await guardState(a);
      } catch (e) {
        out[a] = { error: errMsg(e).slice(0, 200) };
      }
    }
    return out;
  });
}
