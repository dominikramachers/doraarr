import { failedDownloads, pendingRequests } from './alerts.js';
import { audit } from './audit.js';
import { config } from './config.js';
import { decrypt, encrypt } from './crypto.js';
import { getSetting, setSetting } from './db.js';
import { api, isReady } from './connectors/index.js';
import { guardState } from './indexers.js';
import { enrich, latestRequestId } from './mail-detail.js';
import { renderMail } from './mail-template.js';
import { buildSummary } from './monitor.js';
import { sendMail } from './smtp.js';
import { errMsg, nowIso, str } from './util.js';
import {
  EVENTS,
  EVENT_IDS,
  bareAddress,
  digest,
  fmtBytes,
  isAddress,
  isEventId,
  nextSeen,
  parseRecipients,
  pickFresh,
  webhookPayload,
  type Cond,
  type EventId,
} from './notify-util.js';

/**
 * Benachrichtigungen (Phase 5, Schritt 5): E-Mail und Webhook. Alle fünf Minuten sammelt Managarr die aktuellen Zustände
 * (neue Anfrage, fehlgeschlagener Download, gesperrter Indexer, Speicher, Dienst, Abgleich, Update). Gemeldet wird nur,
 * was seit dem letzten Lauf neu ist; die Liste der bekannten Zustände liegt in der Datenbank und übersteht Neustarts.
 * Der erste Lauf merkt sich den Bestand nur und meldet nichts.
 */

type Channel = 'email' | 'webhook';
type Security = 'tls' | 'starttls' | 'none';

interface Stored {
  email: { enabled: boolean; host: string; port: number; security: Security; user: string; passEnc: string | null; from: string; to: string };
  webhook: { enabled: boolean; urlEnc: string | null };
  events: Partial<Record<EventId, boolean>>;
  storageThreshold: number;
}

const DEFAULTS: Stored = {
  email: { enabled: false, host: '', port: 587, security: 'starttls', user: '', passEnc: null, from: '', to: '' },
  webhook: { enabled: false, urlEnc: null },
  events: {},
  storageThreshold: 5,
};

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});

function load(): Stored {
  try {
    const j = obj(JSON.parse(getSetting('notify.config', '{}')));
    const th = Number(j.storageThreshold);
    return {
      email: { ...DEFAULTS.email, ...obj(j.email) } as Stored['email'],
      webhook: { ...DEFAULTS.webhook, ...obj(j.webhook) } as Stored['webhook'],
      events: obj(j.events) as Stored['events'],
      storageThreshold: Number.isFinite(th) && th >= 1 && th <= 50 ? th : DEFAULTS.storageThreshold,
    };
  } catch {
    return structuredClone(DEFAULTS);
  }
}

function open(enc: string | null): string {
  if (!enc) return '';
  try {
    return decrypt(enc, config.secretKey);
  } catch {
    return '';
  }
}

/** Einstellungen für die Oberfläche: Passwort und Webhook-Adresse (sie enthält oft ein Geheimnis) werden nie ausgegeben. */
export function publicConfig() {
  const c = load();
  let host = '';
  const url = open(c.webhook.urlEnc);
  if (url) {
    try {
      host = new URL(url).host;
    } catch {
      host = '';
    }
  }
  return {
    email: {
      enabled: c.email.enabled,
      host: c.email.host,
      port: c.email.port,
      security: c.email.security,
      user: c.email.user,
      from: c.email.from,
      to: c.email.to,
      hasPassword: !!c.email.passEnc,
    },
    webhook: { enabled: c.webhook.enabled, hasUrl: !!c.webhook.urlEnc, host },
    events: EVENT_IDS.map((id) => ({ id, label: EVENTS[id], enabled: c.events[id] !== false })),
    storageThreshold: c.storageThreshold,
  };
}

/** Übernimmt Änderungen. Gibt eine Fehlermeldung zurück oder null. Ohne Passwort/Adresse im Body bleibt der gespeicherte Wert. */
export function updateConfig(body: unknown): string | null {
  const b = obj(body);
  const c = load();

  if (b.email !== undefined) {
    const e = obj(b.email);
    if (typeof e.enabled === 'boolean') c.email.enabled = e.enabled;
    if (e.host !== undefined) {
      const v = str(e.host, 200);
      if (v === undefined) return 'Ungültiger Server';
      c.email.host = v.trim();
    }
    if (e.port !== undefined) {
      const p = Number(e.port);
      if (!Number.isInteger(p) || p < 1 || p > 65535) return 'Ungültiger Port';
      c.email.port = p;
    }
    if (e.security !== undefined) {
      if (e.security !== 'tls' && e.security !== 'starttls' && e.security !== 'none') return 'Ungültige Verschlüsselung';
      c.email.security = e.security;
    }
    if (e.user !== undefined) {
      const v = str(e.user, 200);
      if (v === undefined) return 'Ungültiger Benutzername';
      c.email.user = v.trim();
    }
    if (e.password !== undefined) {
      const v = str(e.password, 300);
      if (v === undefined) return 'Ungültiges Passwort';
      c.email.passEnc = v === '' ? null : encrypt(v, config.secretKey);
    }
    if (e.from !== undefined) {
      const v = str(e.from, 200);
      if (v === undefined) return 'Ungültiger Absender';
      c.email.from = v.trim();
    }
    if (e.to !== undefined) {
      const v = str(e.to, 500);
      if (v === undefined) return 'Ungültige Empfänger';
      c.email.to = v.trim();
    }
    if (c.email.enabled) {
      if (!c.email.host) return 'E-Mail: Server fehlt';
      if (!isAddress(bareAddress(c.email.from))) return 'E-Mail: Absender ist keine gültige Adresse';
      if (!parseRecipients(c.email.to)) return 'E-Mail: Empfänger fehlen oder sind ungültig (mehrere mit Komma trennen)';
    }
  }

  if (b.webhook !== undefined) {
    const w = obj(b.webhook);
    if (typeof w.enabled === 'boolean') c.webhook.enabled = w.enabled;
    if (w.url !== undefined) {
      const v = str(w.url, 1000);
      if (v === undefined) return 'Ungültige Webhook-Adresse';
      if (v.trim() === '') c.webhook.urlEnc = null;
      else {
        try {
          const u = new URL(v.trim());
          if (u.protocol !== 'http:' && u.protocol !== 'https:') return 'Die Webhook-Adresse muss mit http:// oder https:// beginnen';
        } catch {
          return 'Ungültige Webhook-Adresse';
        }
        c.webhook.urlEnc = encrypt(v.trim(), config.secretKey);
      }
    }
    if (c.webhook.enabled && !c.webhook.urlEnc) return 'Webhook: Adresse fehlt';
  }

  if (b.events !== undefined) {
    for (const [k, v] of Object.entries(obj(b.events))) {
      if (isEventId(k) && typeof v === 'boolean') c.events[k] = v;
    }
  }
  if (b.storageThreshold !== undefined) {
    const t = Number(b.storageThreshold);
    if (!Number.isFinite(t) || t < 1 || t > 50) return 'Die Speichergrenze liegt zwischen 1 und 50 Prozent';
    c.storageThreshold = t;
  }

  setSetting('notify.config', JSON.stringify(c));
  return null;
}

// ---- Versand ----

export interface SendResult {
  channel: Channel;
  ok: boolean;
  error?: string;
}

async function sendEmail(c: Stored, items: Cond[]): Promise<void> {
  const to = parseRecipients(c.email.to);
  if (!c.email.host || !to) throw new Error('E-Mail ist nicht vollständig eingerichtet');
  const mail = renderMail(await enrich(items));
  await sendMail({ host: c.email.host, port: c.email.port, security: c.email.security, user: c.email.user, pass: open(c.email.passEnc), from: c.email.from, to, subject: mail.subject, text: mail.text, html: mail.html, images: mail.images });
}

async function sendWebhook(c: Stored, d: { subject: string; text: string }, items: Cond[]): Promise<void> {
  const url = open(c.webhook.urlEnc);
  if (!url) throw new Error('Keine Webhook-Adresse hinterlegt');
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(webhookPayload(d, items, nowIso())),
    signal: AbortSignal.timeout(10_000),
    redirect: 'error',
  });
  if (!res.ok) throw new Error(`Der Webhook antwortete mit HTTP ${res.status}`);
}

/** Sendet über die eingeschalteten Kanäle (oder nur über `only`, für den Test). */
export async function deliver(items: Cond[], only?: Channel): Promise<SendResult[]> {
  const c = load();
  const d = digest(items);
  const channels: Channel[] = only ? [only] : [...(c.email.enabled ? (['email'] as Channel[]) : []), ...(c.webhook.enabled ? (['webhook'] as Channel[]) : [])];
  const out: SendResult[] = [];
  for (const ch of channels) {
    try {
      if (ch === 'email') await sendEmail(c, items);
      else await sendWebhook(c, d, items);
      out.push({ channel: ch, ok: true });
    } catch (e) {
      out.push({ channel: ch, ok: false, error: errMsg(e).slice(0, 200) });
    }
  }
  return out;
}

export async function sendTest(channel: Channel): Promise<SendResult> {
  const test: Cond = { key: 'test', event: 'sync.failed', title: 'Testnachricht', message: 'Wenn du das liest, funktioniert dieser Kanal.', test: true };
  // Die Test-Mail zeigt die neueste echte Anfrage, damit man das Design sofort sieht
  const id = channel === 'email' ? await latestRequestId() : null;
  const items: Cond[] = [id ? { ...test, key: `req:${id}`, event: 'request.pending' } : test];
  const [r] = await deliver(items, channel);
  return r ?? { channel, ok: false, error: 'Kein Ergebnis' };
}

// ---- Zustände sammeln ----

const downStreak = new Map<string, number>();
async function collectSummary(prev: ReadonlySet<string>, cfg: Stored): Promise<Cond[]> {
  const s = await buildSummary();
  const out: Cond[] = [];
  for (const c of s.components as any[]) {
    if (!c.configured || !c.enabled || c.ok) {
      downStreak.delete(c.id);
      continue;
    }
    // Erst beim zweiten Fehlschlag in Folge melden, damit ein einzelner Aussetzer keine Meldung auslöst
    const n = (downStreak.get(c.id) ?? 0) + 1;
    downStreak.set(c.id, n);
    if (n >= 2 || prev.has(`down:${c.id}`)) out.push({ key: `down:${c.id}`, event: 'component.down', title: `${c.label} nicht erreichbar`, message: String(c.error ?? '') });
  }
  const st = s.storage;
  // Wer einmal gemeldet wurde, wird erst wieder frei, wenn ein Prozentpunkt über der Grenze liegt (kein Flattern)
  if (st && st.freePercent < cfg.storageThreshold + (prev.has('storage') ? 1 : 0)) {
    out.push({
      key: 'storage',
      event: 'storage.low',
      title: 'Speicher knapp',
      message: `Nur noch ${String(st.freePercent).replace('.', ',')} % frei (${fmtBytes(st.freeBytes)} von ${fmtBytes(st.totalBytes)}).`,
    });
  }
  if (s.hub.sync.ok === false && !s.hub.sync.running) out.push({ key: 'sync', event: 'sync.failed', title: 'Katalogabgleich fehlgeschlagen', message: String(s.hub.sync.error ?? '') });
  if (s.hub.update.available && s.hub.update.latest) {
    out.push({ key: `update:${s.hub.update.latest}`, event: 'update.available', title: `Managarr ${s.hub.update.latest} ist verfügbar`, message: `Installiert ist ${s.hub.version}.` });
  }
  return out;
}

async function collectIndexers(): Promise<Cond[]> {
  const out: Cond[] = [];
  for (const app of ['radarr', 'sonarr'] as const) {
    const g = await guardState(app, true);
    if (!g) continue;
    for (const i of g.indexers.filter((x) => x.blocked)) {
      const until = i.until ? ' bis ' + new Date(i.until).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) + ' Uhr' : '';
      out.push({
        key: `idx:${app}:${i.name}`,
        event: 'indexer.blocked',
        title: `Indexer gesperrt: ${i.name}`,
        message: `In ${app === 'radarr' ? 'Radarr' : 'Sonarr'}${until}. Suchen über diesen Indexer bringen bis dahin nichts.`,
      });
    }
  }
  return out;
}

async function collectRequests(): Promise<Cond[]> {
  return (await pendingRequests()).map((r) => ({ key: `req:${r.id}`, event: 'request.pending' as const, title: `Neue Anfrage: ${r.title}`, message: `von ${r.by}` }));
}

async function collectDownloads(): Promise<Cond[]> {
  return (await failedDownloads()).map((d) => ({ key: `dl:${d.id}`, event: 'download.failed' as const, title: `Download fehlgeschlagen: ${d.title}`, message: d.message }));
}

interface Collector {
  prefixes: string[];
  run: (prev: ReadonlySet<string>, cfg: Stored) => Promise<Cond[]>;
}

const COLLECTORS: Collector[] = [
  { prefixes: ['down:', 'storage', 'sync', 'update:'], run: collectSummary },
  { prefixes: ['idx:'], run: () => collectIndexers() },
  { prefixes: ['req:'], run: () => collectRequests() },
  { prefixes: ['dl:'], run: () => collectDownloads() },
];

function parseSeen(raw: string): string[] {
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

let running = false;

/** Ein Durchlauf: Zustände sammeln, Neues melden, Bestand merken. Liest eine Quelle nicht, bleiben ihre bekannten Zustände erhalten. */
export async function runOnce(): Promise<{ sent: number }> {
  if (running) return { sent: 0 };
  running = true;
  try {
    const cfg = load();
    const raw = getSetting('notify.seen', '');
    const first = raw === '';
    const prev = new Set<string>(parseSeen(raw));
    const cur: Cond[] = [];
    const failed: string[] = [];
    const results = await Promise.allSettled(COLLECTORS.map((c) => c.run(prev, cfg)));
    results.forEach((r, i) => {
      if (r.status === 'fulfilled') cur.push(...r.value);
      else failed.push(...(COLLECTORS[i]?.prefixes ?? []));
    });
    const fresh = first ? [] : pickFresh(cur, prev).filter((c) => cfg.events[c.event] !== false);
    let keys = nextSeen(cur.map((c) => c.key), prev, failed);
    if (fresh.length > 0 && (cfg.email.enabled || cfg.webhook.enabled)) {
      const res = await deliver(fresh);
      const ok = res.some((r) => r.ok);
      audit('System', 'notify.send', `${fresh.length} Meldung(en)`, ok ? 'ok' : 'fehler', { meldungen: fresh.map((f) => f.title).slice(0, 10), kanaele: res });
      // Ging nichts hinaus, bleiben die Zustände unbekannt und werden im nächsten Lauf erneut versucht
      if (!ok) {
        const drop = new Set(fresh.map((f) => f.key));
        keys = keys.filter((k) => !drop.has(k));
      }
    }
    setSetting('notify.seen', JSON.stringify(keys));
    return { sent: fresh.length };
  } finally {
    running = false;
  }
}

export function startNotifier(): void {
  const tick = (): void => {
    void runOnce()
      .catch(() => undefined)
      .finally(() => setTimeout(tick, 5 * 60_000));
  };
  setTimeout(tick, 90_000);
}
