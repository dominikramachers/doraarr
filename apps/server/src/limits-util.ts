import { FAILED, IMPORTED, failuresSince, type Ev } from './downloads-util.js';

/** Reine Regeln für Versuchsgrenzen, Tagesbremse, Zeitfenster und Auswahllisten (ohne Netz und Datenbank). */

export interface SpeedPlan {
  on: boolean;
  from: string;
  to: string;
  mbs: number;
}

export interface DlSettings {
  maxMovie: number;
  maxEpisode: number;
  /** So oft wird eine Staffel nach einem gescheiterten Paket wieder als Paket gesucht; 0 = gleich Einzelfolgen */
  maxPack: number;
  /** 0 = unbegrenzt */
  dailyRetries: number;
  /** 0 = nie */
  retryAfterDays: number;
  nightly: boolean;
  nightlyCount: number;
  /** Dauerhaftes Tempolimit in MB/s; 0 = unbegrenzt */
  speed: number;
  plan: SpeedPlan;
}

export const DEFAULTS: DlSettings = {
  maxMovie: 10,
  maxEpisode: 10,
  maxPack: 3,
  dailyRetries: 100,
  retryAfterDays: 14,
  nightly: false,
  nightlyCount: 20,
  speed: 0,
  plan: { on: false, from: '18:00', to: '23:00', mbs: 5 },
};

const int = (v: unknown, min: number, max: number, fallback: number): number => (typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : fallback);
const clock = (v: unknown, fallback: string): string => (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : fallback);
const mbs = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1000 ? Math.round(v * 10) / 10 : fallback);

/** Nur gültige Werte übernehmen, alles andere bleibt wie bisher. */
export function cleanSettings(input: unknown, cur: DlSettings = DEFAULTS): DlSettings {
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const p = (i.plan && typeof i.plan === 'object' ? i.plan : {}) as Record<string, unknown>;
  return {
    maxMovie: int(i.maxMovie, 1, 50, cur.maxMovie),
    maxEpisode: int(i.maxEpisode, 1, 50, cur.maxEpisode),
    maxPack: int(i.maxPack, 0, 20, cur.maxPack),
    dailyRetries: int(i.dailyRetries, 0, 1000, cur.dailyRetries),
    retryAfterDays: int(i.retryAfterDays, 0, 365, cur.retryAfterDays),
    nightly: typeof i.nightly === 'boolean' ? i.nightly : cur.nightly,
    nightlyCount: int(i.nightlyCount, 1, 100, cur.nightlyCount),
    speed: mbs(i.speed, cur.speed),
    plan: {
      on: typeof p.on === 'boolean' ? p.on : cur.plan.on,
      from: clock(p.from, cur.plan.from),
      to: clock(p.to, cur.plan.to),
      mbs: mbs(p.mbs, cur.plan.mbs),
    },
  };
}

/** Abweichung je Titel: undefined = Standard, 0 = unbegrenzt. */
export const limitFor = (override: number | undefined, fallback: number): number => (override === undefined ? fallback : override === 0 ? Infinity : override);

export interface Budget {
  date: string;
  used: number;
}

/** Tagesbremse: wie viele von `want` Suchen heute noch erlaubt sind (cap 0 = unbegrenzt). */
export function takeBudget(state: Budget, today: string, cap: number, want: number): { granted: number; state: Budget } {
  const used = state.date === today ? state.used : 0;
  const granted = cap === 0 ? want : Math.max(0, Math.min(want, cap - used));
  return { granted, state: { date: today, used: used + granted } };
}

/** Uhrzeit in einem Fenster, auch über Mitternacht. */
export function inWindow(time: string, from: string, to: string): boolean {
  if (from === to) return false;
  return from < to ? time >= from && time < to : time >= from || time < to;
}

export function berlin(d = new Date()): { date: string; time: string; hour: number } {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d);
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, hour: Number(p.hour) };
}

/** Downloads, die mehrere Folgen einer Staffel enthalten. */
export function packIds(events: Ev[]): Set<string> {
  const by = new Map<string, Set<number>>();
  for (const e of events) {
    if (!e.downloadId || e.seriesId === null) continue;
    const k = `${e.downloadId}|${e.season ?? ''}`;
    const s = by.get(k);
    if (s) s.add(e.mediaId);
    else by.set(k, new Set([e.mediaId]));
  }
  return new Set([...by].filter(([, s]) => s.size > 1).map(([k]) => k.slice(0, k.lastIndexOf('|'))));
}

export interface SearchPlan {
  single: number[];
  seasons: Array<{ seriesId: number; season: number; ids: number[] }>;
}

/** Folgen, deren letztes Paket scheiterte, werden als Staffel gesucht, solange noch nicht zu viele Pakete gescheitert sind. */
export function planSearch(ids: number[], all: Ev[], maxPack: number): SearchPlan {
  const packs = packIds(all);
  const seasons = new Map<string, SearchPlan['seasons'][number]>();
  const single: number[] = [];
  for (const id of ids) {
    const last = all.filter((e) => e.mediaId === id && e.type === FAILED).sort((a, b) => a.date.localeCompare(b.date)).at(-1);
    if (last && last.seriesId !== null && last.season !== undefined && packs.has(last.downloadId)) {
      const same = all.filter((e) => e.seriesId === last.seriesId && e.season === last.season);
      const since = same.filter((e) => IMPORTED.includes(e.type)).reduce((a, e) => (e.date > a ? e.date : a), '');
      const failed = new Set(same.filter((e) => e.type === FAILED && e.date > since && packs.has(e.downloadId)).map((e) => e.downloadId)).size;
      if (failed < maxPack) {
        const k = `${last.seriesId}:${last.season}`;
        const z = seasons.get(k);
        if (z) z.ids.push(id);
        else seasons.set(k, { seriesId: last.seriesId, season: last.season, ids: [id] });
        continue;
      }
    }
    single.push(id);
  }
  return { single, seasons: [...seasons.values()] };
}

/** Je laufendem Download: der wievielte Versuch das ist (max 0 = unbegrenzt). */
export function attemptsByDownload(events: Map<number, Ev[]>, limitOf: (e: Ev) => number, resetOf: (mediaId: number) => string): Record<string, { attempt: number; max: number }> {
  const out: Record<string, { attempt: number; max: number }> = {};
  for (const [id, list] of events) {
    const g = [...list].reverse().find((e) => e.type === 'grabbed');
    if (!g?.downloadId) continue;
    if (list.some((e) => e.type !== 'grabbed' && e.downloadId === g.downloadId && e.date >= g.date)) continue;
    const attempt = failuresSince(list, resetOf(id)).filter((e) => e.downloadId !== g.downloadId).length + 1;
    const limit = limitOf(g);
    const prev = out[g.downloadId];
    if (!prev || attempt > prev.attempt) out[g.downloadId] = { attempt, max: Number.isFinite(limit) ? limit : 0 };
  }
  return out;
}

/** „10G“, „500M“ → Gigabyte. */
export function sizeToGb(v: unknown): number {
  const m = /^\s*([\d.]+)\s*([KMGT]?)/i.exec(String(v ?? ''));
  if (!m) return 0;
  const f: Record<string, number> = { '': 1 / 1024 ** 3, K: 1 / 1024 ** 2, M: 1 / 1024, G: 1, T: 1024 };
  return Math.round(Number(m[1]) * f[m[2]!.toUpperCase()]! * 10) / 10 || 0;
}

export const SEASON_CHOICES = ['all', 'firstSeason', 'lastSeason', 'future', 'none'] as const;
export const SERIES_TYPES = ['standard', 'anime', 'daily'] as const;

/** Felder für Sonarr beim Anlegen einer Serie. */
export function seriesAddFields(p: { monitor?: string; monitorNewItems?: boolean; seriesType?: string; search: boolean }) {
  return {
    monitorNewItems: p.monitorNewItems === false ? 'none' : 'all',
    seriesType: (SERIES_TYPES as readonly string[]).includes(p.seriesType ?? '') ? p.seriesType! : 'standard',
    addOptions: {
      monitor: (SEASON_CHOICES as readonly string[]).includes(p.monitor ?? '') ? p.monitor! : 'all',
      searchForMissingEpisodes: p.search,
      searchForCutoffUnmetEpisodes: false,
    },
  };
}

/** Die am längsten nicht gesuchten zuerst. */
export function pickOldest<T extends { key: string }>(list: T[], searched: Map<string, string>, n: number): T[] {
  return [...list].sort((a, b) => (searched.get(a.key) ?? '').localeCompare(searched.get(b.key) ?? '')).slice(0, n);
}
