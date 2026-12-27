import { api, type ConnectorId } from './connectors/index.js';
import { compareSemver } from './semver.js';

export interface ServiceUpdate {
  available: boolean;
  latest: string | null;
}

const ARR: Partial<Record<ConnectorId, string>> = { radarr: 'v3', sonarr: 'v3', prowlarr: 'v1' };
/** Seerr meldet bei Container-Images oft kein Update, Jellyfin gar keines: dort zählt das GitHub-Release. */
const REPOS: Partial<Record<ConnectorId, string>> = { seerr: 'seerr-team/seerr', jellyfin: 'jellyfin/jellyfin' };
const cache = new Map<ConnectorId, { at: number; version: string; data: ServiceUpdate | null }>();

/** "12.4" und "v12.4" auf drei Stellen bringen, damit der Vergleich greift. */
function three(v: string): string {
  const p = v.replace(/^v/, '').split('.');
  while (p.length < 3) p.push('0');
  return p.join('.');
}

async function lookup(id: ConnectorId, version: string): Promise<ServiceUpdate | null> {
  const arr = ARR[id];
  if (arr) {
    // Der Dienst kennt seinen eigenen Zweig (master, develop ...)
    const list = (await api(id, `/api/${arr}/update`)).data as Array<{ version: string; installed: boolean; latest: boolean }>;
    const top = list.find((u) => u.latest);
    return top ? { available: !top.installed, latest: top.version } : null;
  }
  if (id === 'sabnzbd') {
    const st = (await api(id, '/api', { query: { mode: 'fullstatus', skip_dashboard: 1 } })).data?.status;
    if (!st) return null;
    return { available: !!st.new_release, latest: st.new_release ? String(st.new_release) : version };
  }
  const repo = REPOS[id];
  if (!repo) return null;
  const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'managarr' },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`GitHub: HTTP ${res.status}`);
  const latest = String(((await res.json()) as { tag_name: string }).tag_name).replace(/^v/, '');
  return { available: compareSemver(three(latest), three(version)) > 0, latest };
}

/** GitHub höchstens alle 6 Stunden (Abruflimit), die Dienste selbst stündlich. Nach einem Update sofort neu. */
export async function serviceUpdate(id: ConnectorId, version: string | undefined): Promise<ServiceUpdate | null> {
  if (!version) return null;
  const hit = cache.get(id);
  const ttl = REPOS[id] ? 6 * 3600_000 : 3600_000;
  if (hit && hit.version === version && Date.now() - hit.at < ttl) return hit.data;
  let data = hit && hit.version === version ? hit.data : null;
  try {
    data = await lookup(id, version);
  } catch {
    // alten Stand behalten, beim nächsten Ablauf erneut versuchen
  }
  cache.set(id, { at: Date.now(), version, data });
  return data;
}
