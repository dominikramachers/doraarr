/** Reine Hilfen für Benachrichtigungen (ohne Datenbank, damit sie sich testen lassen). */

export const EVENTS = {
  'request.pending': 'Neue Anfrage wartet auf Freigabe',
  'download.failed': 'Download fehlgeschlagen',
  'indexer.blocked': 'Indexer gesperrt',
  'storage.low': 'Speicher knapp',
  'component.down': 'Dienst nicht erreichbar',
  'sync.failed': 'Katalogabgleich fehlgeschlagen',
  'update.available': 'Neue Version verfügbar',
  'cleanup.found': 'Aufräum-Regel hat neue Treffer',
} as const;

export type EventId = keyof typeof EVENTS;
export const EVENT_IDS = Object.keys(EVENTS) as EventId[];
export const isEventId = (v: string): v is EventId => Object.hasOwn(EVENTS, v);

/** Ein Zustand, der eine Meldung auslösen kann. Der Schlüssel bleibt gleich, solange der Zustand besteht. */
export interface Cond {
  key: string;
  event: EventId;
  title: string;
  message: string;
}

/** Zustände, die im letzten Lauf noch nicht bekannt waren. */
export function pickFresh(conds: Cond[], prev: ReadonlySet<string>): Cond[] {
  return conds.filter((c) => !prev.has(c.key));
}

/** Bekannte Schlüssel für den nächsten Lauf: die aktuellen plus die der Quellen, die diesmal nicht lesbar waren. */
export function nextSeen(current: string[], prev: ReadonlySet<string>, failedPrefixes: string[]): string[] {
  const keep = [...prev].filter((k) => failedPrefixes.some((p) => k.startsWith(p)));
  return [...new Set([...current, ...keep])];
}

export function digest(items: Cond[]): { subject: string; text: string } {
  const first = items[0];
  const subject = items.length === 1 && first ? `DORAarr: ${first.title}` : `DORAarr: ${items.length} neue Meldungen`;
  const text = items.map((i) => `• ${i.title}${i.message ? '\n  ' + i.message : ''}`).join('\n\n');
  return { subject, text };
}

export function webhookPayload(d: { subject: string; text: string }, items: Cond[], at: string) {
  const text = `${d.subject}\n\n${d.text}`;
  return {
    app: 'DORAarr',
    title: d.subject,
    message: d.text,
    // text und content: gängige Felder für Slack, Mattermost, Google Chat und Discord
    text,
    content: text.slice(0, 1900),
    events: items.map((i) => ({ event: i.event, title: i.title, message: i.message })),
    time: at,
  };
}

export function fmtBytes(n: number): string {
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return v.toFixed(i === 0 ? 0 : 1).replace('.', ',') + ' ' + u[i];
}

// ---- E-Mail ----

const ADDR = /^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/;

export const cleanLine = (s: string): string => s.replace(/[\r\n]+/g, ' ').trim();

/** Die reine Adresse aus „Name <a@b.de>“ oder „a@b.de“. */
export function bareAddress(s: string): string {
  const m = /<([^>]+)>/.exec(s);
  return cleanLine(m?.[1] ?? s);
}

export const isAddress = (s: string): boolean => ADDR.test(s);

export function parseRecipients(s: string): string[] | null {
  const parts = s
    .split(/[,;\s]+/)
    .map((x) => x.trim())
    .filter(Boolean);
  if (parts.length === 0 || parts.length > 10 || !parts.every((p) => ADDR.test(p))) return null;
  return parts;
}

export function encodeSubject(s: string): string {
  const line = cleanLine(s);
  if (/^[\x20-\x7e]*$/.test(line)) return line;
  const words: string[] = [];
  let cur = '';
  for (const ch of line) {
    if (Buffer.byteLength(cur + ch) > 42) {
      words.push(cur);
      cur = '';
    }
    cur += ch;
  }
  if (cur) words.push(cur);
  return words.map((w) => `=?UTF-8?B?${Buffer.from(w, 'utf8').toString('base64')}?=`).join('\r\n ');
}

export function buildMessage(o: { from: string; to: string[]; subject: string; text: string; date: Date; id: string }): string {
  const body = Buffer.from(o.text.replace(/\r?\n/g, '\r\n'), 'utf8')
    .toString('base64')
    .replace(/(.{76})/g, '$1\r\n');
  const head = [
    `From: ${cleanLine(o.from)}`,
    `To: ${o.to.map(cleanLine).join(', ')}`,
    `Subject: ${encodeSubject(o.subject)}`,
    `Date: ${o.date.toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${cleanLine(o.id)}>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
  ];
  return head.join('\r\n') + '\r\n\r\n' + body + '\r\n';
}

/** Zeilen, die mit einem Punkt beginnen, bekommen einen zweiten (SMTP-Regel für den DATA-Teil). */
export const dotStuff = (msg: string): string => msg.replace(/^\./gm, '..');
