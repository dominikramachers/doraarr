export function fmtBytes(n: number | null | undefined): string {
  if (n === null || n === undefined) return '–';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return v.toFixed(i === 0 ? 0 : 1).replace('.', ',') + ' ' + u[i];
}

export function fmtDate(s: string | null | undefined): string {
  if (!s) return '–';
  const d = new Date(s);
  return isNaN(d.getTime()) ? '–' : d.toLocaleDateString('de-DE');
}

export function fmtDateTime(s: string | null | undefined): string {
  if (!s) return '–';
  const d = new Date(s);
  return isNaN(d.getTime()) ? '–' : d.toLocaleString('de-DE');
}

export const SEERR_STATUS: Record<number, string> = {
  1: 'Unbekannt',
  2: 'Ausstehend',
  3: 'In Bearbeitung',
  4: 'Teilweise verfügbar',
  5: 'Verfügbar',
};

export function seerrLabel(n: number | null | undefined): string {
  if (n === null || n === undefined) return 'nicht angefragt';
  return SEERR_STATUS[n] ?? 'Status ' + n;
}
