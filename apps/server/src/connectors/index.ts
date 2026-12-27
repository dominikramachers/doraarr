import { config } from '../config.js';
import { get, run } from '../db.js';
import { decrypt, encrypt } from '../crypto.js';
import { errMsg, nowIso, stripSlash } from '../util.js';
import { requestJson } from './http.js';

export const IDS = ['radarr', 'sonarr', 'prowlarr', 'sabnzbd', 'seerr', 'jellyfin'] as const;
export type ConnectorId = (typeof IDS)[number];

export const META: Record<ConnectorId, { label: string; defaultUrl: string; keyHelp: string }> = {
  radarr: { label: 'Radarr', defaultUrl: 'http://127.0.0.1:7878', keyHelp: 'Einstellungen → Allgemein → API-Schlüssel' },
  sonarr: { label: 'Sonarr', defaultUrl: 'http://127.0.0.1:8989', keyHelp: 'Einstellungen → Allgemein → API-Schlüssel' },
  prowlarr: { label: 'Prowlarr', defaultUrl: 'http://127.0.0.1:9696', keyHelp: 'Einstellungen → Allgemein → API-Schlüssel' },
  sabnzbd: { label: 'SABnzbd', defaultUrl: 'http://127.0.0.1:8085', keyHelp: 'Konfiguration → Allgemein → API-Schlüssel' },
  seerr: { label: 'Seerr', defaultUrl: 'http://127.0.0.1:5055', keyHelp: 'Einstellungen → Allgemein → API-Schlüssel' },
  jellyfin: { label: 'Jellyfin', defaultUrl: 'http://127.0.0.1:32402', keyHelp: 'Dashboard → API-Schlüssel (eigenen Schlüssel für Managarr anlegen)' },
};

export function isConnectorId(v: string): v is ConnectorId {
  return (IDS as readonly string[]).includes(v);
}

export interface ConnectorConfig {
  id: ConnectorId;
  baseUrl: string;
  apiKey: string | null;
  enabled: boolean;
}

export function loadConnector(id: ConnectorId): ConnectorConfig | undefined {
  const r = get<{ base_url: string; api_key_enc: string | null; enabled: number }>(
    'SELECT base_url, api_key_enc, enabled FROM connectors WHERE id = ?',
    id,
  );
  if (!r) return undefined;
  let apiKey: string | null = null;
  if (r.api_key_enc) {
    try {
      apiKey = decrypt(r.api_key_enc, config.secretKey);
    } catch {
      apiKey = null;
    }
  }
  return { id, baseUrl: r.base_url, apiKey, enabled: r.enabled === 1 };
}

/** apiKey undefined = bestehenden Schlüssel behalten, leerer Text = löschen */
export function saveConnector(id: ConnectorId, v: { baseUrl: string; apiKey?: string; enabled: boolean }): void {
  const existing = get<{ api_key_enc: string | null }>('SELECT api_key_enc FROM connectors WHERE id = ?', id);
  let enc: string | null = existing?.api_key_enc ?? null;
  if (v.apiKey !== undefined) enc = v.apiKey === '' ? null : encrypt(v.apiKey, config.secretKey);
  run(
    'INSERT INTO connectors(id, base_url, api_key_enc, enabled, updated_at) VALUES(?, ?, ?, ?, ?) ' +
      'ON CONFLICT(id) DO UPDATE SET base_url = excluded.base_url, api_key_enc = excluded.api_key_enc, enabled = excluded.enabled, updated_at = excluded.updated_at',
    id,
    v.baseUrl,
    enc,
    v.enabled ? 1 : 0,
    nowIso(),
  );
}

/** Beim ersten Start Konnektoren aus ..._URL und ..._API_KEY vorbelegen (nur wenn noch nicht vorhanden). */
export function seedConnectorsFromEnv(): void {
  for (const id of IDS) {
    const prefix = id.toUpperCase();
    const url = process.env[`${prefix}_URL`];
    const key = process.env[`${prefix}_API_KEY`];
    if (!url && !key) continue;
    if (get('SELECT 1 FROM connectors WHERE id = ?', id)) continue;
    saveConnector(id, { baseUrl: stripSlash(url || META[id].defaultUrl), apiKey: key ?? '', enabled: true });
  }
}

export interface ApiOpts {
  method?: string;
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  timeoutMs?: number;
  noAuth?: boolean;
}

/** Aufruf an einen Dienst. Die Authentifizierung hängt vom Dienst ab. */
export async function api(id: ConnectorId, path: string, opts: ApiOpts = {}): Promise<{ data: any; ms: number }> {
  const c = loadConnector(id);
  if (!c || !c.enabled) throw new Error(`${META[id].label} ist nicht eingerichtet`);
  const url = new URL(stripSlash(c.baseUrl) + path);
  for (const [k, v] of Object.entries(opts.query ?? {})) {
    if (v !== undefined) url.searchParams.set(k, String(v));
  }
  const headers: Record<string, string> = {};
  if (!opts.noAuth && c.apiKey) {
    if (id === 'jellyfin') headers.Authorization = `MediaBrowser Token="${c.apiKey}"`;
    else if (id === 'sabnzbd') {
      url.searchParams.set('apikey', c.apiKey);
      url.searchParams.set('output', 'json');
    } else headers['X-Api-Key'] = c.apiKey;
  }
  const r = await requestJson(url.toString(), { method: opts.method, headers, body: opts.body, timeoutMs: opts.timeoutMs });
  if (id === 'sabnzbd' && r.data && typeof r.data === 'object' && r.data.status === false && r.data.error) {
    throw new Error(`SABnzbd: ${String(r.data.error)}`);
  }
  return { data: r.data, ms: r.ms };
}

export function isReady(id: ConnectorId): boolean {
  const c = loadConnector(id);
  return !!c && c.enabled;
}

// ---- Zustand einer Komponente (für Verbindungstest und Monitoring) ----

export interface ComponentStatus {
  id: ConnectorId;
  label: string;
  configured: boolean;
  enabled: boolean;
  ok: boolean;
  version?: string;
  responseMs?: number;
  error?: string;
  warnings: number;
  errors: number;
  messages: string[];
  extra: Record<string, unknown>;
}

function applyHealth(s: ComponentStatus, list: unknown): void {
  if (!Array.isArray(list)) return;
  for (const h of list as Array<{ type?: string; source?: string; message?: string }>) {
    // Ein verfügbares Update ist keine Störung; es wird als Update gemeldet (service-updates.ts)
    if (h.source === 'UpdateCheck') {
      s.messages.push(`${h.source}: ${h.message ?? ''}`.slice(0, 300));
      continue;
    }
    if (h.type === 'error') s.errors++;
    else if (h.type === 'warning') s.warnings++;
    else continue;
    s.messages.push(`${h.source ?? ''}: ${h.message ?? ''}`.slice(0, 300));
  }
}

export async function probe(id: ConnectorId): Promise<ComponentStatus> {
  const c = loadConnector(id);
  const s: ComponentStatus = {
    id,
    label: META[id].label,
    configured: !!c,
    enabled: !!c?.enabled,
    ok: false,
    warnings: 0,
    errors: 0,
    messages: [],
    extra: {},
  };
  if (!c || !c.enabled) return s;
  try {
    switch (id) {
      case 'radarr':
      case 'sonarr': {
        const st = await api(id, '/api/v3/system/status');
        s.version = st.data?.version;
        s.responseMs = st.ms;
        applyHealth(s, (await api(id, '/api/v3/health')).data);
        const q = (await api(id, '/api/v3/queue/status')).data ?? {};
        s.extra.queue = { total: q.totalCount ?? 0, errors: q.errors ?? 0, warnings: q.warnings ?? 0, unknown: q.unknownCount ?? 0 };
        break;
      }
      case 'prowlarr': {
        const st = await api(id, '/api/v1/system/status');
        s.version = st.data?.version;
        s.responseMs = st.ms;
        applyHealth(s, (await api(id, '/api/v1/health')).data);
        const indexers = ((await api(id, '/api/v1/indexer')).data ?? []) as Array<{ enable?: boolean }>;
        const status = ((await api(id, '/api/v1/indexerstatus')).data ?? []) as Array<{ disabledTill?: string }>;
        const now = Date.now();
        const blocked = status.filter((x) => x.disabledTill && Date.parse(x.disabledTill) > now).length;
        s.extra.indexers = { total: indexers.length, enabled: indexers.filter((i) => i.enable).length, blocked };
        break;
      }
      case 'sabnzbd': {
        const v = await api(id, '/api', { query: { mode: 'version' } });
        s.version = v.data?.version;
        s.responseMs = v.ms;
        const q = (await api(id, '/api', { query: { mode: 'queue' } })).data?.queue ?? {};
        s.extra.queue = {
          slots: Number(q.noofslots_total ?? q.noofslots ?? 0),
          paused: !!q.paused,
          speedKBs: Number(q.kbpersec ?? 0),
          mbLeft: Number(q.mbleft ?? 0),
        };
        break;
      }
      case 'seerr': {
        const st = await api(id, '/api/v1/status', { noAuth: true });
        s.version = st.data?.version;
        s.responseMs = st.ms;
        const cnt = (await api(id, '/api/v1/request/count')).data ?? {};
        s.extra.requests = { total: cnt.total ?? 0, pending: cnt.pending ?? 0, processing: cnt.processing ?? 0, approved: cnt.approved ?? 0 };
        break;
      }
      case 'jellyfin': {
        const pub = await api(id, '/System/Info/Public', { noAuth: true });
        s.version = pub.data?.Version;
        s.responseMs = pub.ms;
        s.extra.serverName = pub.data?.ServerName;
        await api(id, '/System/Info');
        break;
      }
    }
    s.ok = true;
  } catch (e) {
    s.ok = false;
    s.error = errMsg(e).slice(0, 300);
  }
  return s;
}

// ---- Häufige Abrufe ----

/**
 * Alle Jellyfin-Einträge einer Abfrage seitenweise holen.
 * collapseBoxSetItems=false: Sonst blendet Jellyfin Filme, die in einer Sammlung liegen, aus
 * und liefert nur die Sammlung (z. B. "Insidious Filmreihe"). Die Filme fehlten dann im Katalog.
 */
export async function jellyfinItems(query: Record<string, string | number | boolean>): Promise<any[]> {
  const out: any[] = [];
  const limit = 300;
  let start = 0;
  for (;;) {
    const { data } = await api('jellyfin', '/Items', {
      query: { collapseBoxSetItems: false, ...query, Recursive: true, startIndex: start, limit },
      timeoutMs: 60000,
    });
    const items: any[] = data?.Items ?? [];
    out.push(...items);
    start += items.length;
    if (items.length < limit || start >= (data?.TotalRecordCount ?? 0)) break;
  }
  return out;
}

/** Alle Seerr-Medieneinträge seitenweise holen. */
export async function seerrAllMedia(): Promise<any[]> {
  const out: any[] = [];
  const take = 100;
  let skip = 0;
  for (;;) {
    const { data } = await api('seerr', '/api/v1/media', { query: { take, skip, sort: 'added' }, timeoutMs: 60000 });
    const rs: any[] = data?.results ?? [];
    out.push(...rs);
    skip += rs.length;
    if (rs.length < take) break;
  }
  return out;
}
