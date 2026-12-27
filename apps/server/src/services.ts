import { api } from './connectors/index.js';
import { config } from './config.js';
import { audit } from './audit.js';
import { errMsg } from './util.js';

/** Dienste im Docker-Container, die Managarr über den Updater aktualisieren kann. */
export const INSTALLABLE = ['radarr', 'sonarr', 'prowlarr', 'sabnzbd', 'seerr'] as const;
export type Installable = (typeof INSTALLABLE)[number];

async function updater(path: string, body?: unknown): Promise<any> {
  if (!config.updaterToken) throw new Error('UPDATER_TOKEN ist nicht gesetzt (Updater nicht eingerichtet)');
  const r = await fetch(`${config.updaterUrl}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${config.updaterToken}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10_000),
  });
  if (r.status === 404 || (r.status === 400 && path === '/service')) throw new Error('Der Updater ist noch alt. Bitte den Container managarr-updater einmal neu erstellen.');
  if (!r.ok) throw new Error(`Updater: HTTP ${r.status}`);
  return r.json();
}

/** Sicherung über die Funktion des Dienstes selbst. */
async function backupService(id: Installable): Promise<void> {
  // Seerr hat keine Sicherungsfunktion: das übernimmt der Updater bei gestopptem Container
  if (id === 'seerr') return;
  if (id === 'sabnzbd') {
    const r = (await api(id, '/api', { query: { mode: 'config', name: 'create_backup' }, timeoutMs: 60_000 })).data;
    if (!r?.value?.result) throw new Error('SABnzbd hat keine Sicherung angelegt');
    return;
  }
  const base = `/api/${id === 'prowlarr' ? 'v1' : 'v3'}/command`;
  const cmd = (await api(id, base, { method: 'POST', body: { name: 'Backup' } })).data;
  for (let i = 0; i < 30; i++) {
    const st = String((await api(id, `${base}/${cmd.id}`)).data?.status ?? '');
    if (st === 'completed') return;
    if (st === 'failed' || st === 'aborted') break;
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error('Sicherung nicht abgeschlossen');
}

export async function installService(id: Installable, actor: string | undefined): Promise<void> {
  const state = await updater('/service/status');
  if (state.phase === 'running') throw new Error('Ein Update läuft schon');
  try {
    await backupService(id);
  } catch (e) {
    audit(actor, 'service.update', id, 'fehler', errMsg(e));
    throw new Error(`Sicherung fehlgeschlagen, nichts geändert: ${errMsg(e)}`);
  }
  await updater('/service', { name: id });
  audit(actor, 'service.update', id, 'ok');
}

export async function serviceStatus(): Promise<{ phase: string; message: string; target: string | null }> {
  const s = await updater('/service/status');
  return { phase: s.phase, message: s.message, target: s.target ?? null };
}
