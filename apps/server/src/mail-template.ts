import { EVENTS, digest, type Cond, type EventId, type InlineImage, type RequestDetail } from './notify-util.js';

/** Die Benachrichtigungs-E-Mail als HTML und Text. Rein (keine Datenbank, kein Netz). Bewusst ohne Links, auch keiner zur Genehmigung. */

const C = { bg: '#09090d', card: '#14121a', line: '#2a2733', chip: '#3a3644', text: '#f4eee3', muted: '#a39bb0', soft: '#cfc7d6', faint: '#6f6879', gold: '#ffb547', red: '#ff5d6c', yellow: '#ffd166' };
const SERIF = 'Georgia,serif';
const SANS = "-apple-system,'Segoe UI',Arial,sans-serif";

export const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function when(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) + ' Uhr';
}

function day(s: string | null): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s ?? '');
  return m ? `${m[3]}.${m[2]}.${m[1]}` : '';
}

const runtime = (min: number | null): string => (!min ? '' : min < 60 ? `${min} Min.` : `${Math.floor(min / 60)} Std. ${min % 60} Min.`);
const stars = (r: number | null): string => (r ? `★ ${r.toFixed(1).replace('.', ',')}` : '');
const short = (s: string, n = 420): string => (s.length <= n ? s : s.slice(0, n).replace(/\s+\S*$/, '') + ' …');

function facts(d: RequestDetail): string {
  const extra = d.kind === 'movie' ? runtime(d.runtime) : d.seasons.length ? `Staffel ${d.seasons.join(', ')}` : '';
  return [d.kind === 'movie' ? 'Film' : 'Serie', d.year, extra].filter(Boolean).join(' · ');
}

function rows(d: RequestDetail): Array<[string, string]> {
  const all: Array<[string, string]> = [
    ['Angefragt von', d.by],
    ['Angefragt am', when(d.createdAt)],
    [d.kind === 'movie' ? 'Kinostart' : 'Erstausstrahlung', day(d.released)],
    ['Qualität', d.is4k ? '4K' : 'Standard'],
  ];
  return all.filter(([, v]) => v !== '');
}

const card = (inner: string, extra = ''): string =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:12px;background:${C.card};border:1px solid ${C.line};border-radius:12px;${extra}"><tr><td style="padding:16px">${inner}</td></tr></table>`;

const label = (s: string): string => `<div style="margin-bottom:10px;font-size:11px;letter-spacing:2px;color:${C.gold};font-weight:700;text-transform:uppercase">${esc(s)}</div>`;

function requestBlock(d: RequestDetail, single: boolean, images: InlineImage[]): string {
  const w = single ? 112 : 80;
  const h = single ? 168 : 120;
  let coverCell = '';
  if (d.cover) {
    const cid = `cover${images.length}@managarr`;
    images.push({ cid, type: d.cover.type, data: d.cover.data });
    coverCell = `<td width="${w}" valign="top" style="padding-right:14px"><img src="cid:${cid}" width="${w}" height="${h}" alt="Cover" style="display:block;border:0;border-radius:8px"></td>`;
  }
  const title = `<div style="font:700 ${single ? 19 : 17}px/1.3 ${SERIF};color:${C.text};word-break:break-word">${esc(d.title)}</div>`;
  const line = (s: string, color = C.muted): string => (s ? `<div style="margin-top:5px;font-size:13px;color:${color}">${s}</div>` : '');
  let info: string;
  if (single) {
    const rating = d.rating ? `<span style="color:${C.gold};font-weight:600">${stars(d.rating)}</span> TMDB` : '';
    const chips = d.genres
      .slice(0, 4)
      .map((g) => `<span style="display:inline-block;margin:0 4px 4px 0;border:1px solid ${C.chip};border-radius:20px;padding:2px 9px;font-size:12px;color:${C.text};white-space:nowrap">${esc(g)}</span>`)
      .join('');
    info = title + line(esc(facts(d))) + line(rating) + (chips ? `<div style="margin-top:8px">${chips}</div>` : '');
  } else {
    info =
      title +
      line(esc(facts(d))) +
      line(esc([d.rating ? `${stars(d.rating)} TMDB` : '', d.genres.slice(0, 2).join(', ')].filter(Boolean).join(' · '))) +
      line(`von <span style="color:${C.text}">${esc(d.by)}</span>${d.createdAt ? ' · ' + esc(when(d.createdAt)) : ''}`);
  }
  let html = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${coverCell}<td valign="top">${info}</td></tr></table>`;
  if (!single) return card(label('Neue Anfrage') + html);
  const trs = rows(d)
    .map(([k, v]) => `<tr><td width="40%" valign="top" style="padding-top:8px;color:${C.muted}">${esc(k)}</td><td style="padding-top:8px;color:${C.text}">${esc(v)}</td></tr>`)
    .join('');
  html += `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:16px;border-top:1px solid ${C.line};font-size:14px">${trs}</table>`;
  if (d.overview) html += `<div style="margin-top:14px;border-top:1px solid ${C.line};padding-top:12px;font-size:14px;line-height:1.6;color:${C.soft}">${esc(short(d.overview))}</div>`;
  return card(html);
}

const BAR: Partial<Record<EventId, string>> = { 'download.failed': C.red, 'component.down': C.red, 'sync.failed': C.red, 'storage.low': C.yellow, 'indexer.blocked': C.yellow };

function barBlock(c: Cond): string {
  const color = c.test ? C.gold : (BAR[c.event] ?? C.gold);
  const msg = c.message ? `<div style="margin-top:4px;font-size:13px;color:${C.muted};word-break:break-word">${esc(c.message)}</div>` : '';
  return card(`<div style="font-size:14px;font-weight:700;color:${C.text};word-break:break-word">${esc(c.title)}</div>${msg}`, `border-left:4px solid ${color};`);
}

function textBlock(c: Cond): string {
  const d = c.detail;
  if (!d) return `• ${c.title}${c.message ? '\n  ' + c.message : ''}`;
  const lines = [
    c.test ? `${c.title}: ${d.title}` : c.title,
    [facts(d), d.rating ? `${stars(d.rating)} TMDB` : ''].filter(Boolean).join(' · '),
    d.genres.length ? `Genres: ${d.genres.join(', ')}` : '',
    ...rows(d).map(([k, v]) => `${k}: ${v}`),
    d.overview ? short(d.overview) : '',
  ].filter(Boolean);
  return '• ' + lines.join('\n  ');
}

export function renderMail(items: Cond[]): { subject: string; text: string; html: string; images: InlineImage[] } {
  const { subject } = digest(items);
  const images: InlineImage[] = [];
  const single = items.length === 1;
  const blocks = items.map((c) => (c.detail ? requestBlock(c.detail, single, images) : barBlock(c))).join('');
  const first = items[0];
  let eyebrow = '';
  let head = `${items.length} neue Meldungen`;
  let sub = '';
  if (single && first) {
    if (first.test) {
      eyebrow = 'Testnachricht';
      head = first.detail ? 'Beispiel mit der neuesten Anfrage' : 'Der Versand funktioniert';
      if (first.detail) sub = first.message;
    } else if (first.event === 'request.pending') {
      eyebrow = 'Neue Anfrage';
      head = 'Eine Anfrage wartet auf Freigabe';
    } else head = EVENTS[first.event];
  }
  const hint = items.some((c) => c.event === 'request.pending') ? 'Genehmigen oder ablehnen kannst du in Managarr unter „Anfragen“.' : '';
  const html = `<!doctype html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:${C.bg}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${C.bg}" style="background:${C.bg};font-family:${SANS}"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;text-align:left">
<tr><td style="height:4px;background:${C.gold};font-size:0;line-height:0">&nbsp;</td></tr>
<tr><td style="padding:24px 20px">
<div style="font:700 22px ${SERIF};color:${C.text}">Manag<span style="color:${C.gold}">arr</span></div>
<div style="margin-top:18px">${eyebrow ? label(eyebrow) : ''}</div>
<div style="margin-bottom:6px;font:400 22px/1.3 ${SERIF};color:${C.text}">${esc(head)}</div>
${sub ? `<div style="font-size:13px;color:${C.muted}">${esc(sub)}</div>` : ''}
${blocks}
${hint ? `<div style="margin-top:16px;font-size:13px;color:${C.muted}">${hint}</div>` : ''}
<div style="margin-top:20px;font-size:11px;color:${C.faint}">Automatische Nachricht von Managarr · Einstellungen → Benachrichtigungen</div>
</td></tr></table>
</td></tr></table>
</body></html>`;
  const text = items.map(textBlock).join('\n\n') + (hint ? '\n\n' + hint : '');
  return { subject, text, html, images };
}
