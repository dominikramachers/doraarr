import { config } from './config.js';
import { backup, getSetting } from './db.js';
import { audit } from './audit.js';
import { compareSemver } from './semver.js';
import { errMsg } from './util.js';

export interface UpdateInfo {
  current: string;
  isDev: boolean;
  latest: { version: string; notes: string; url: string; publishedAt: string } | null;
  available: boolean;
  checkedAt: string | null;
  error?: string;
}

let cache: UpdateInfo = { current: config.version, isDev: config.isDev, latest: null, available: false, checkedAt: null };
let cachedAt = 0;

export function getUpdateInfo(): UpdateInfo {
  return cache;
}

export async function checkUpdate(force = false): Promise<UpdateInfo> {
  if (!force && Date.now() - cachedAt < 3600_000) return cache;
  cachedAt = Date.now();
  try {
    const res = await fetch(`https://api.github.com/repos/${config.repo}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'managarr' },
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 404) {
      cache = { ...cache, latest: null, available: false, checkedAt: new Date().toISOString(), error: 'Noch kein Release veröffentlicht' };
      return cache;
    }
    if (!res.ok) throw new Error(`GitHub: HTTP ${res.status}`);
    const j = (await res.json()) as { tag_name: string; body?: string; html_url: string; published_at: string };
    const version = j.tag_name.replace(/^v/, '');
    cache = {
      current: config.version,
      isDev: config.isDev,
      latest: { version, notes: j.body ?? '', url: j.html_url, publishedAt: j.published_at },
      available: !config.isDev && compareSemver(version, config.version) > 0,
      checkedAt: new Date().toISOString(),
    };
  } catch (e) {
    cache = { ...cache, checkedAt: new Date().toISOString(), error: errMsg(e) };
  }
  return cache;
}

export async function updaterStatus(): Promise<{ reachable: boolean; version?: string; phase?: string; message?: string; log?: string[]; error?: string }> {
  if (!config.updaterToken) return { reachable: false, error: 'UPDATER_TOKEN ist nicht gesetzt' };
  try {
    const r = await fetch(`${config.updaterUrl}/status`, {
      headers: { Authorization: `Bearer ${config.updaterToken}` },
      signal: AbortSignal.timeout(4000),
    });
    if (!r.ok) return { reachable: false, error: `HTTP ${r.status}` };
    const j = (await r.json()) as { version?: string; phase?: string; message?: string; log?: string[] };
    return { reachable: true, version: j.version, phase: j.phase, message: j.message, log: j.log };
  } catch (e) {
    return { reachable: false, error: errMsg(e) };
  }
}

/** Sichert die Datenbank und beauftragt den Updater, den Container gegen das neue Image zu tauschen. */
export async function triggerUpdate(actor: string | undefined): Promise<{ accepted: true; to: string }> {
  if (config.isDev) throw new Error('Entwicklungsstand: Selbst-Update ist nicht möglich');
  if (!config.updaterToken) throw new Error('UPDATER_TOKEN ist nicht gesetzt (Updater nicht eingerichtet)');
  const info = await checkUpdate(true);
  if (!info.latest || !info.available) throw new Error('Keine neuere Version verfügbar');
  const file = backup(`vor-update-${config.version}`);
  const r = await fetch(`${config.updaterUrl}/update`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.updaterToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ tag: info.latest.version }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!r.ok) {
    audit(actor, 'update.start', info.latest.version, 'fehler', { http: r.status, backup: file });
    throw new Error(`Updater: HTTP ${r.status}`);
  }
  audit(actor, 'update.start', info.latest.version, 'ok', { from: config.version, backup: file });
  return { accepted: true, to: info.latest.version };
}

export function startUpdateScheduler(): void {
  let lastAuto = '';
  const tick = async () => {
    const info = await checkUpdate(true);
    const mode = getSetting('update.mode', 'notify');
    const hour = new Date().getHours();
    if (mode === 'auto' && info.available && info.latest && hour >= 3 && hour < 5 && lastAuto !== info.latest.version) {
      lastAuto = info.latest.version;
      try {
        await triggerUpdate('automatisch');
      } catch (e) {
        audit('automatisch', 'update.start', info.latest.version, 'fehler', errMsg(e));
      }
    }
  };
  setTimeout(() => void tick(), 30_000);
  setInterval(() => void tick(), 30 * 60_000);
}
