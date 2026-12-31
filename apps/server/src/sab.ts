import { api, isReady } from './connectors/index.js';
import { getSetting, setSetting } from './db.js';
import { dlSettings, saveDlSettings } from './dlsettings.js';
import { liveStates } from './downloads-util.js';
import { berlin, inWindow, sizeToGb } from './limits-util.js';
import { errMsg } from './util.js';

/** Einstellungen und Warteschlangen-Knöpfe in SABnzbd (Aufrufe im Quelltext von SABnzbd geprüft). */

async function sab(query: Record<string, string | number>): Promise<any> {
  return (await api('sabnzbd', '/api', { query, timeoutMs: 20000 })).data;
}

async function queue(): Promise<any> {
  return (await sab({ mode: 'queue' }))?.queue ?? {};
}

export async function controls() {
  if (!isReady('sabnzbd')) return null;
  const q = await queue();
  const slots = (q.slots ?? []) as any[];
  const live = liveStates(slots, !!q.paused);
  return {
    paused: !!q.paused,
    speedMbs: Math.round(((Number(q.speedlimit_abs) || 0) / 1048576) * 10) / 10,
    order: slots.map((s) => String(s.nzo_id)),
    jobs: slots.map((s, i) => ({ live: live[i], id: String(s.nzo_id), name: String(s.filename ?? ''), paused: s.status === 'Paused', labels: ((s.labels ?? []) as unknown[]).map(String) })),
  };
}

export async function sabSettings() {
  const misc = (await sab({ mode: 'get_config', section: 'misc' }))?.config?.misc ?? {};
  const servers = ((await sab({ mode: 'get_config', section: 'servers' }))?.config?.servers ?? []) as any[];
  return {
    preCheck: Number(misc.pre_check) === 1,
    freeGb: sizeToGb(misc.download_free),
    servers: servers.map((s) => ({ name: String(s.name), label: String(s.displayname || s.name), connections: Number(s.connections) || 0, enabled: Number(s.enable ?? 1) === 1 })),
  };
}

export async function setConnections(name: string, connections: number): Promise<void> {
  const s = (await sabSettings()).servers.find((x) => x.name === name);
  if (!s) throw new Error('Unbekannter Server');
  if (!Number.isInteger(connections) || connections < 1 || connections > 100) throw new Error('Verbindungen: 1 bis 100');
  if (s.connections !== connections) await sab({ mode: 'set_config', section: 'servers', keyword: name, connections });
}

export async function setMisc(keyword: 'pre_check' | 'download_free', value: string): Promise<void> {
  await sab({ mode: 'set_config', section: 'misc', keyword, value });
}

/** 0 = unbegrenzt. */
export async function setSpeed(mbs: number): Promise<void> {
  await sab({ mode: 'config', name: 'speedlimit', value: mbs > 0 ? `${Math.round(mbs * 1024)}K` : '0' });
}

export async function setPaused(paused: boolean): Promise<void> {
  await sab({ mode: paused ? 'pause' : 'resume' });
}

/** Einen einzelnen Download anhalten oder weiterladen. */
export async function setJobPaused(nzoId: string, paused: boolean): Promise<void> {
  const q = await queue();
  if (!((q.slots ?? []) as any[]).some((s) => String(s.nzo_id) === nzoId)) throw new Error('Der Download steht nicht mehr in der Warteschlange');
  await sab({ mode: 'queue', name: paused ? 'pause' : 'resume', value: nzoId });
}

/** Einen Download an die erste Stelle der Warteschlange setzen. */
export async function moveTop(nzoId: string): Promise<void> {
  const q = await queue();
  if (!((q.slots ?? []) as any[]).some((s) => String(s.nzo_id) === nzoId)) throw new Error('Der Download steht nicht mehr in der Warteschlange');
  await sab({ mode: 'switch', value: nzoId, value2: 0 });
}

/** Tempolimit von Hand: gilt als neues Dauerlimit. */
export async function chooseSpeed(mbs: number): Promise<void> {
  const s = saveDlSettings({ speed: mbs });
  await setSpeed(s.speed);
}

/**
 * Zeitplan für das Tempolimit. Ohne `force` wird nur beim Wechsel ins oder aus dem Zeitfenster etwas gesetzt,
 * damit eine Änderung von Hand nicht jede Minute überschrieben wird.
 */
export async function applySpeedPlan(force = false): Promise<void> {
  if (!isReady('sabnzbd')) return;
  const s = dlSettings();
  const inside = s.plan.on && inWindow(berlin().time, s.plan.from, s.plan.to);
  const state = inside ? 'in' : 'out';
  const before = getSetting('dl.speed.window', 'out');
  if (!force && state === before) return;
  try {
    await setSpeed(inside ? s.plan.mbs : s.speed);
    setSetting('dl.speed.window', state);
  } catch (e) {
    if (force) throw e;
    console.warn(`[sabnzbd] Tempolimit: ${errMsg(e)}`);
  }
}
