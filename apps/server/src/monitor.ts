import { statfs } from 'node:fs/promises';
import { config } from './config.js';
import { get } from './db.js';
import { IDS, probe, type ComponentStatus } from './connectors/index.js';
import { mediaCount, syncState } from './sync.js';
import { getUpdateInfo } from './update.js';
import { hygieneCounts } from './hygiene.js';
import { serviceUpdate } from './service-updates.js';

const startedAt = Date.now();
let cache: { at: number; data: any } | null = null;

function state(c: ComponentStatus): 'unconfigured' | 'ok' | 'warning' | 'error' {
  if (!c.configured || !c.enabled) return 'unconfigured';
  if (!c.ok || c.errors > 0) return 'error';
  if (c.warnings > 0) return 'warning';
  return 'ok';
}

async function storage(): Promise<{ path: string; totalBytes: number; freeBytes: number; freePercent: number } | null> {
  try {
    const s = await statfs(config.mediaDir);
    const total = Number(s.blocks) * Number(s.bsize);
    const free = Number(s.bavail) * Number(s.bsize);
    return { path: config.mediaDir, totalBytes: total, freeBytes: free, freePercent: total > 0 ? Math.round((free / total) * 1000) / 10 : 0 };
  } catch {
    return null;
  }
}

function count(sql: string): number {
  return get<{ c: number }>(sql)?.c ?? 0;
}

/** Gesamtbild für Oberfläche, Zabbix und Prometheus. Wird 15 s zwischengespeichert, damit häufiges Abfragen die Dienste nicht belastet. */
export async function buildSummary(force = false): Promise<any> {
  if (!force && cache && Date.now() - cache.at < 15_000) return cache.data;
  const comps = await Promise.all(IDS.map((id) => probe(id)));
  const components = await Promise.all(
    comps.map(async (c) => ({ ...c, state: state(c), update: c.ok ? await serviceUpdate(c.id, c.version) : null })),
  );
  const byId = (id: string) => components.find((c) => c.id === id);
  const syncAge = syncState.finishedAt ? Math.round((Date.now() - Date.parse(syncState.finishedAt)) / 1000) : null;
  const upd = getUpdateInfo();

  const data = {
    generatedAt: new Date().toISOString(),
    hub: {
      version: config.version,
      uptimeSec: Math.round((Date.now() - startedAt) / 1000),
      sync: { running: syncState.running, ok: syncState.ok ?? null, ageSec: syncAge, error: syncState.error ?? null, durationMs: syncState.durationMs ?? null },
      update: { available: upd.available, latest: upd.latest?.version ?? null },
    },
    components,
    queue: {
      radarr: byId('radarr')?.extra.queue ?? null,
      sonarr: byId('sonarr')?.extra.queue ?? null,
      sabnzbd: byId('sabnzbd')?.extra.queue ?? null,
    },
    indexers: byId('prowlarr')?.extra.indexers ?? null,
    requests: byId('seerr')?.extra.requests ?? null,
    storage: await storage(),
    issues:
      mediaCount() === 0
        ? null
        : {
            /** In Jellyfin, aber nicht in Radarr/Sonarr (Bestand von vor dem Arr-Stack) */
            unmanaged: count('SELECT COUNT(*) AS c FROM media WHERE jf_id IS NOT NULL AND managed = 0'),
            /** In Radarr/Sonarr mit Datei, aber nicht in Jellyfin */
            missingInJellyfin: count('SELECT COUNT(*) AS c FROM media WHERE jf_id IS NULL AND managed = 1 AND has_file = 1'),
            /** Seerr kennt den Titel, sonst kein System (Anlass der Frage "bleibt Verfügbar") */
            seerrOnly: count('SELECT COUNT(*) AS c FROM media WHERE jf_id IS NULL AND radarr_id IS NULL AND sonarr_id IS NULL'),
            /** Seerr meldet verfügbar, aber weder Jellyfin noch Radarr/Sonarr haben eine Datei */
            seerrStale: count('SELECT COUNT(*) AS c FROM media WHERE seerr_status IN (4, 5) AND jf_id IS NULL AND COALESCE(has_file, 0) = 0'),
          },
    hygiene: mediaCount() === 0 ? null : hygieneCounts(),
    problems: {
      warnings: components.reduce((n, c) => n + c.warnings, 0),
      errors: components.reduce((n, c) => n + c.errors + (c.configured && c.enabled && !c.ok ? 1 : 0), 0),
    },
  };
  cache = { at: Date.now(), data };
  return data;
}

export function toPrometheus(s: any): string {
  const out: string[] = [];
  const g = (name: string, help: string, rows: Array<[string, number]>) => {
    out.push(`# HELP ${name} ${help}`, `# TYPE ${name} gauge`);
    for (const [labels, v] of rows) out.push(`${name}${labels} ${v}`);
  };
  const comps = (s.components as any[]).filter((c) => c.configured && c.enabled);
  g('managarr_component_up', '1 wenn die Komponente erreichbar ist', comps.map((c) => [`{component="${c.id}"}`, c.ok ? 1 : 0]));
  g('managarr_component_response_ms', 'Antwortzeit der Komponente', comps.filter((c) => c.responseMs !== undefined).map((c) => [`{component="${c.id}"}`, c.responseMs]));
  g('managarr_component_warnings', 'Health-Warnungen der Komponente', comps.map((c) => [`{component="${c.id}"}`, c.warnings]));
  g('managarr_component_errors', 'Health-Fehler der Komponente', comps.map((c) => [`{component="${c.id}"}`, c.errors]));
  const q = s.queue ?? {};
  if (q.radarr) g('managarr_queue_items', 'Einträge in der Warteschlange', [['{service="radarr"}', q.radarr.total], ['{service="sonarr"}', q.sonarr?.total ?? 0], ['{service="sabnzbd"}', q.sabnzbd?.slots ?? 0]]);
  if (q.radarr) g('managarr_queue_errors', 'Fehlerhafte Einträge in der Warteschlange', [['{service="radarr"}', q.radarr.errors], ['{service="sonarr"}', q.sonarr?.errors ?? 0]]);
  if (q.sabnzbd) {
    g('managarr_sabnzbd_speed_kbps', 'Download-Geschwindigkeit in KB/s', [['', q.sabnzbd.speedKBs]]);
    g('managarr_sabnzbd_paused', '1 wenn SABnzbd pausiert ist', [['', q.sabnzbd.paused ? 1 : 0]]);
  }
  if (s.indexers) g('managarr_indexers', 'Indexer nach Zustand', [['{state="enabled"}', s.indexers.enabled], ['{state="blocked"}', s.indexers.blocked]]);
  if (s.requests) g('managarr_requests_pending', 'Offene Seerr-Anfragen', [['', s.requests.pending]]);
  if (s.storage) {
    g('managarr_storage_free_bytes', 'Freier Platz im Medienordner', [['', s.storage.freeBytes]]);
    g('managarr_storage_total_bytes', 'Gesamtgröße des Medienordners', [['', s.storage.totalBytes]]);
  }
  if (s.issues) g('managarr_issues', 'Unstimmigkeiten zwischen den Systemen', Object.entries(s.issues).map(([k, v]) => [`{type="${k}"}`, Number(v)] as [string, number]));
  g('managarr_sync_age_seconds', 'Alter des letzten Katalogabgleichs', [['', s.hub.sync.ageSec ?? -1]]);
  g('managarr_update_available', '1 wenn eine neuere Managarr-Version existiert', [['', s.hub.update.available ? 1 : 0]]);
  g('managarr_uptime_seconds', 'Laufzeit von Managarr', [['', s.hub.uptimeSec]]);
  return out.join('\n') + '\n';
}
