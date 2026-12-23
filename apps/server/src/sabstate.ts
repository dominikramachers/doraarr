import { api, isReady } from './connectors/index.js';

/** Stand direkt aus SABnzbd. Radarr/Sonarr holen ihn nur etwa einmal pro Minute, deshalb wird er hier darübergelegt. */
interface SabState {
  slots: Map<string, { pct: number; timeLeft: string; status: string }>;
  history: Map<string, string>;
}

let cache: { at: number; data: Promise<SabState | null> } | null = null;
let lastRefresh = 0;

async function load(): Promise<SabState | null> {
  if (!isReady('sabnzbd')) return null;
  try {
    const q = (await api('sabnzbd', '/api', { query: { mode: 'queue' } })).data?.queue;
    const h = (await api('sabnzbd', '/api', { query: { mode: 'history', limit: 200 } })).data?.history;
    if (!q || !h) return null;
    return {
      slots: new Map(((q.slots ?? []) as any[]).map((s) => [String(s.nzo_id), { pct: Number(s.percentage) || 0, timeLeft: String(s.timeleft ?? ''), status: String(s.status ?? '') }])),
      history: new Map(((h.slots ?? []) as any[]).map((s) => [String(s.nzo_id), String(s.status ?? '')])),
    };
  } catch {
    return null;
  }
}

function state(): Promise<SabState | null> {
  if (!cache || Date.now() - cache.at > 3000) cache = { at: Date.now(), data: load() };
  return cache.data;
}

/** Ergänzt die Warteschlange von Radarr/Sonarr um den Live-Stand und lässt abgebrochene Downloads weg. */
export async function applyLive(app: 'radarr' | 'sonarr', recs: any[]): Promise<any[]> {
  const sab = await state();
  if (!sab) return recs;
  const out: any[] = [];
  let gone = false;
  for (const r of recs) {
    const id = String(r.downloadId ?? '');
    if (r.protocol !== 'usenet' || !id) {
      out.push(r);
      continue;
    }
    const slot = sab.slots.get(id);
    if (slot) {
      out.push({
        ...r,
        sizeleft: (Number(r.size) || 0) * (1 - slot.pct / 100),
        timeleft: slot.timeLeft,
        status: slot.status === 'Paused' ? 'paused' : r.status,
      });
      continue;
    }
    const h = sab.history.get(id);
    if (h) {
      out.push(h === 'Failed' ? { ...r, status: 'failed' } : { ...r, sizeleft: 0, timeleft: null });
      continue;
    }
    // Weder in der Warteschlange noch im Verlauf von SABnzbd: abgebrochen
    const old = !r.added || Date.now() - Date.parse(r.added) > 90_000;
    if (old && ['downloading', 'queued', 'paused'].includes(String(r.status))) gone = true;
    else out.push(r);
  }
  if (gone && Date.now() - lastRefresh > 30_000) {
    lastRefresh = Date.now();
    void api(app, '/api/v3/command', { method: 'POST', body: { name: 'RefreshMonitoredDownloads' } }).catch(() => undefined);
  }
  return out;
}

/** Zahl der Downloads, die SABnzbd noch in der Warteschlange hat. */
export async function queueCount(): Promise<number | null> {
  return (await state())?.slots.size ?? null;
}
