import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { fmtDateTime } from '../util';
import { Icon } from '../ui';
import './audit.css';
import { FilterSheet } from '../sheet';

interface Row {
  id: number;
  ts: string;
  actor: string | null;
  action: string;
  target: string | null;
  result: string;
  detail: string | null;
}

const LABELS: Record<string, string> = {
  login: 'Anmeldung (lokal)',
  'login.jellyfin': 'Anmeldung (Jellyfin)',
  'login.microsoft': 'Anmeldung (Microsoft)',
  'passwort.aendern': 'Passwort geändert',
  'konnektor.speichern': 'Konnektor gespeichert',
  'benutzer.anlegen': 'Benutzer angelegt',
  'benutzer.aendern': 'Benutzer geändert',
  'benutzer.loeschen': 'Benutzer gelöscht',
  'token.anlegen': 'API-Token angelegt',
  'token.loeschen': 'API-Token widerrufen',
  'sso.jellyfin': 'Jellyfin-Anmeldung eingestellt',
  'sso.jellyfin.test': 'Jellyfin-Anmeldung getestet',
  'sso.jellyfin.adresse': 'Jellyfin-Adresse gespeichert',
  'sso.microsoft': 'Microsoft-Anmeldung eingestellt',
  'sso.microsoft.test': 'Microsoft-Anmeldung getestet',
  'sso.freigeben': 'Benutzer freigegeben',
  'sso.freigabe.entfernen': 'Freigabe entfernt',
  'einstellung.update-modus': 'Update-Modus geändert',
  'sync.start': 'Abgleich gestartet',
  'update.start': 'Update gestartet',
  'protokoll.frist': 'Aufbewahrung des Protokolls geändert',
  'media.delete': 'Titel gelöscht',
  'media.delete.parts': 'Staffeln/Folgen gelöscht',
  'media.search': 'Suche gestartet',
  'media.monitor': 'Überwachung eingeschaltet',
  'media.unmonitor': 'Überwachung ausgeschaltet',
  'media.bulk.search': 'Suche (mehrere Titel)',
  'media.bulk.monitor': 'Überwachung ein (mehrere Titel)',
  'media.bulk.unmonitor': 'Überwachung aus (mehrere Titel)',
  'media.releases': 'Interaktive Suche',
  'media.grab': 'Release geladen',
  'media.add': 'Titel hinzugefügt',
  'media.adopt': 'Titel übernommen',
  'queue.remove': 'Aus Downloads genommen',
  'request.approve': 'Anfrage genehmigt',
  'request.decline': 'Anfrage abgelehnt',
  'request.bulk.approve': 'Anfragen genehmigt',
  'request.bulk.decline': 'Anfragen abgelehnt',
  'notify.send': 'Benachrichtigung gesendet',
  'notify.test': 'Benachrichtigung getestet',
  'notify.settings': 'Benachrichtigungen eingestellt',
  'cleanup.rule.save': 'Aufräum-Regel gespeichert',
  'cleanup.rule.delete': 'Aufräum-Regel gelöscht',
  'cleanup.rule.check': 'Aufräum-Regel geprüft',
  'calendar.request': 'Titel aus dem Kalender angefragt',
  'download.stop': 'Download aufgegeben',
  'download.retry': 'Download erneut versucht',
  'download.dismiss': 'Aufgegebenen Download verworfen',
  'download.redownload': 'Automatisches Neuladen abgeschaltet',
  'service.update': 'Dienst-Update gestartet',
  'import.manual': 'Manuell importiert',
  'import.auto': 'Automatisch importiert',
  'import.einstellung': 'Automatischen Import geändert',
  'hygiene.seerr-reset': 'Seerr-Einträge zurückgesetzt',
  'mfa.anmeldung': 'Zweiter Faktor geprüft',
  'mfa.ein': 'MFA eingeschaltet',
  'mfa.aus': 'MFA abgeschaltet',
  'mfa.zuruecksetzen': 'MFA zurückgesetzt',
  'mfa.pflicht': 'MFA-Pflicht für Admins geändert',
  'download.einstellung': 'Download-Einstellungen geändert',
  'download.control': 'Warteschlange gesteuert',
  'sab.einstellung': 'SABnzbd eingestellt',
  'missing.search': 'Fehlende gesucht',
  'missing.nightly': 'Fehlende nachts gesucht',
  'blocklist.remove': 'Release freigegeben',
  'title.replace': 'Datei ersetzt',
  'title.rescan': 'Titel neu eingelesen',
  'title.rename': 'Dateien umbenannt',
  'title.settings': 'Profil oder Ordner geändert',
  'title.limit': 'Versuchsgrenze je Titel geändert',
};

const RESULT_LABEL: Record<string, string> = { ok: 'OK', fehler: 'Fehler', 'nicht freigegeben': 'Nicht freigegeben' };

const RETENTION: Array<[number, string]> = [
  [90, '90 Tage'],
  [180, '180 Tage'],
  [365, '1 Jahr'],
  [730, '2 Jahre'],
  [0, 'unbegrenzt'],
];

const label = (action: string): string => LABELS[action] ?? action;

function pretty(detail: string | null): string {
  if (!detail) return '';
  try {
    return JSON.stringify(JSON.parse(detail), null, 2);
  } catch {
    return detail;
  }
}

/** Zelle für CSV; Zeichen am Anfang, die Excel als Formel liest, werden entschärft. */
function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}

function exportCsv(rows: Row[]): void {
  const head = ['Zeit', 'Wer', 'Aktion', 'Code', 'Ziel', 'Ergebnis', 'Einzelheiten'];
  const lines = [head, ...rows.map((r) => [r.ts, r.actor, label(r.action), r.action, r.target, r.result, r.detail])].map((l) => l.map(csvCell).join(';'));
  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'managarr-protokoll.csv';
  a.click();
  URL.revokeObjectURL(url);
}

export default function Audit() {
  const [rows, setRows] = useState<Row[]>([]);
  const [more, setMore] = useState(false);
  const [total, setTotal] = useState(0);
  const [actors, setActors] = useState<string[]>([]);
  const [retention, setRetention] = useState(365);
  const [q, setQ] = useState('');
  const [result, setResult] = useState('');
  const [actor, setActor] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const seq = useRef(0);

  const load = useCallback(
    (append: boolean, before?: number) => {
      const n = ++seq.current;
      const p = new URLSearchParams({ limit: '100' });
      if (q.trim()) p.set('q', q.trim());
      if (result) p.set('result', result);
      if (actor) p.set('actor', actor);
      if (append && before !== undefined) p.set('before', String(before));
      setBusy(true);
      setErr('');
      api('/audit?' + p.toString())
        .then((r) => {
          if (n !== seq.current) return;
          setRows((prev) => (append ? [...prev, ...r.rows] : r.rows));
          setMore(!!r.hasMore);
          setTotal(r.total ?? 0);
          setActors(r.actors ?? []);
          setRetention(r.retentionDays ?? 365);
        })
        .catch((e) => {
          if (n === seq.current) setErr(e.message);
        })
        .finally(() => {
          if (n === seq.current) setBusy(false);
        });
    },
    [q, result, actor],
  );

  useEffect(() => {
    const t = setTimeout(() => load(false), q ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  const changeRetention = (days: number) => {
    api('/audit/retention', { method: 'PUT', body: { days } })
      .then(() => {
        setRetention(days);
        load(false);
      })
      .catch((e) => setErr(e.message));
  };

  return (
    <div className='stack'>
      <div className='card audit-bar'>
        <input className='audit-q' type='search' placeholder='Suchen: Person, Aktion, Titel …' value={q} onChange={(e) => setQ(e.target.value)} aria-label='Protokoll durchsuchen' />
        <FilterSheet count={Number(result !== '') + Number(actor !== '')}>
        <select value={result} onChange={(e) => setResult(e.target.value)} aria-label='Ergebnis'>
          <option value=''>Alle Ergebnisse</option>
          <option value='ok'>OK</option>
          <option value='fehler'>Fehler</option>
          <option value='nicht freigegeben'>Nicht freigegeben</option>
        </select>
        <select value={actor} onChange={(e) => setActor(e.target.value)} aria-label='Person'>
          <option value=''>Alle Personen</option>
          {actors.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
        </FilterSheet>
        <button className='ghost' onClick={() => load(false)} disabled={busy}>
          <Icon name='refresh' size={15} /> Aktualisieren
        </button>
        <button className='ghost' onClick={() => exportCsv(rows)} disabled={rows.length === 0} title='Die geladenen Einträge als CSV'>
          <Icon name='download' size={15} /> CSV
        </button>
      </div>

      {err && <div className='err small'>{err}</div>}

      <div className='card' style={{ padding: 6, overflowX: 'auto' }}>
        <table>
          <thead>
            <tr>
              <th>Zeit</th>
              <th>Wer</th>
              <th>Aktion</th>
              <th>Ziel</th>
              <th>Ergebnis</th>
              <th aria-label='Einzelheiten' />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <Fragment key={r.id}>
                <tr
                  className='audit-row'
                  tabIndex={0}
                  aria-expanded={open === r.id}
                  onClick={() => setOpen(open === r.id ? null : r.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setOpen(open === r.id ? null : r.id);
                    }
                  }}
                >
                  <td className='mono small'>{fmtDateTime(r.ts)}</td>
                  <td>{r.actor ?? <span className='muted'>–</span>}</td>
                  <td title={r.action}>{label(r.action)}</td>
                  <td className='muted'>{r.target ?? ''}</td>
                  <td>
                    <span className={'res ' + (r.result === 'ok' ? 'ok' : 'bad')}>{RESULT_LABEL[r.result] ?? r.result}</span>
                  </td>
                  <td className='tg'>{open === r.id ? '▾' : '▸'}</td>
                </tr>
                {open === r.id && (
                  <tr className='audit-detail'>
                    <td colSpan={6}>
                      <div className='small muted'>
                        {r.action} · Nr. {r.id}
                      </div>
                      {r.detail ? <pre>{pretty(r.detail)}</pre> : <div className='small muted'>Keine weiteren Angaben.</div>}
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && !busy && <div className='audit-empty muted'>Keine Einträge gefunden.</div>}
      </div>

      <div className='audit-foot small muted'>
        <span>
          {rows.length.toLocaleString('de-DE')} von {total.toLocaleString('de-DE')} Einträgen geladen
        </span>
        {more && (
          <button className='ghost' disabled={busy} onClick={() => load(true, rows[rows.length - 1]?.id)}>
            Mehr laden
          </button>
        )}
        <label>
          Einträge aufbewahren
          <select value={retention} onChange={(e) => changeRetention(Number(e.target.value))} aria-label='Aufbewahrung'>
            {RETENTION.map(([d, t]) => (
              <option key={d} value={d}>
                {t}
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}
