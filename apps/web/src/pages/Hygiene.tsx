import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { api, type Me } from '../api';
import { fmtBytes } from '../util';
import { Icon, PageHero } from '../ui';
import { Glyph, Modal, toast } from './actions';
import { titleLink } from './shared';
import Cleanup from './Cleanup';
import './hygiene.css';
import './phase5.css';

interface SeerrItem {
  id: number;
  kind: string;
  title: string;
  tmdb: number | null;
  seerrId: number;
  seerrStatus: number | null;
  jfTitle?: string;
  jfYear?: number | null;
  jfTmdb?: number | null;
}
interface Group<T> {
  total: number;
  items: T[];
}
interface Data {
  generatedAt: string;
  lastSync: string | null;
  seerrMismatch: Group<SeerrItem>;
  seerrStale: Group<SeerrItem>;
  seerrEmpty: Group<SeerrItem>;
  seerrLegacy: Group<SeerrItem> & { deleted: number; unknown: number; ids: number[] };
  shells: Group<{ id: number; kind: string; title: string; year: number | null; sizeBytes: number | null }>;
  audio: Group<{ id: number; kind: string; title: string; year: number | null; missing: number; total: number }> & { checked: number; unknown: number };
}
interface Result {
  id: number;
  title: string;
  ok: boolean;
  detail: string;
}

export type Tab = 'befunde' | 'aufraeumen';

const STATUS: Record<number, string> = { 1: 'unbekannt', 2: 'offen', 3: 'in Bearbeitung', 4: 'teilweise verfügbar', 5: 'verfügbar', 6: 'blockiert', 7: 'gelöscht' };
const kindLabel = (k: string) => (k === 'movie' ? 'Film' : 'Serie');

function Section({ title, group, hint, children }: { title: string; group: { total: number; items: unknown[] }; hint: ReactNode; children: ReactNode }) {
  return (
    <section className='card hy'>
      <div className='hy-h'>
        <h3>{title}</h3>
        <span className={'ax-badge ' + (group.total > 0 ? 'run' : 'ok')}>{group.total > 0 ? group.total.toLocaleString('de-DE') : 'alles in Ordnung'}</span>
      </div>
      <p className='muted small'>{hint}</p>
      {group.total > 0 && children}
      {group.total > group.items.length && (
        <div className='muted small' style={{ marginTop: 8 }}>
          Gezeigt werden {group.items.length} von {group.total.toLocaleString('de-DE')}.
        </div>
      )}
    </section>
  );
}

function SeerrList({ items, admin, sel, toggle, all, detail }: { items: SeerrItem[]; admin: boolean; sel: Set<number>; toggle: (id: number) => void; all: (ids: number[], on: boolean) => void; detail: (i: SeerrItem) => string }) {
  const every = items.length > 0 && items.every((i) => sel.has(i.id));
  return (
    <>
      {admin && (
        <label className='hy-sel small muted'>
          <input type='checkbox' checked={every} onChange={() => all(items.map((i) => i.id), !every)} /> Alle auswählen
        </label>
      )}
      <div className='hy-list'>
        {items.map((i) => (
          <div key={i.id} className='hy-row'>
            {admin && <input type='checkbox' checked={sel.has(i.id)} onChange={() => toggle(i.id)} aria-label={i.title + ' auswählen'} />}
            <div className='tx'>
              <b>{i.title}</b>
              <span className='muted small'>{detail(i)}</span>
            </div>
            <span className='ax-badge r'>{STATUS[i.seerrStatus ?? 0] ?? '—'}</span>
          </div>
        ))}
      </div>
    </>
  );
}

/**
 * Seerr-Altlasten: Seerr führt die Titel als „gelöscht“ oder „unbekannt“. Das ist kein Fehler und steht in keiner Warnung.
 * Zurücksetzen ist optional: erst Vorschau (prüft jeden Eintrag, ändert nichts), dann Bestätigung, dann in kleinen Schritten.
 */
function Legacy({ group, admin, reload }: { group: Data['seerrLegacy']; admin: boolean; reload: () => void }) {
  const [phase, setPhase] = useState<'idle' | 'check' | 'checked' | 'reset' | 'done'>('idle');
  const [done, setDone] = useState(0);
  const [res, setRes] = useState<Result[]>([]);
  const [dlg, setDlg] = useState(false);

  const walk = async (ids: number[], dryRun: boolean): Promise<Result[]> => {
    const out: Result[] = [];
    const step = dryRun ? 40 : 25;
    for (let i = 0; i < ids.length; i += step) {
      const r = await api<{ results: Result[] }>('/hygiene/seerr-reset', { method: 'POST', body: { ids: ids.slice(i, i + step), dryRun } });
      out.push(...r.results);
      setDone(out.length);
    }
    return out;
  };

  const check = async () => {
    setPhase('check');
    setDone(0);
    try {
      setRes(await walk(group.ids, true));
      setPhase('checked');
    } catch (e) {
      toast((e as Error).message, true);
      setPhase('idle');
    }
  };

  const reset = async () => {
    setDlg(false);
    setPhase('reset');
    setDone(0);
    try {
      const out = await walk(res.filter((x) => x.ok).map((x) => x.id), false);
      setRes(out);
      setPhase('done');
      const bad = out.filter((x) => !x.ok).length;
      toast(bad === 0 ? `${out.length} Seerr-Einträge zurückgesetzt` : `${out.length - bad} zurückgesetzt, ${bad} nicht`, bad > 0);
      reload();
    } catch (e) {
      toast((e as Error).message, true);
      setPhase('checked');
    }
  };

  const okList = res.filter((x) => x.ok);
  const skipped = new Map<string, number>();
  for (const r of res.filter((x) => !x.ok)) skipped.set(r.detail, (skipped.get(r.detail) ?? 0) + 1);
  const total = phase === 'reset' ? okList.length : group.ids.length;

  if (group.total === 0 && phase !== 'done') return null;

  return (
    <section className='card hy'>
      <div className='hy-h'>
        <h3>Seerr-Altlasten</h3>
        <span className='ax-badge r'>{group.total.toLocaleString('de-DE')}</span>
      </div>
      <p className='muted small'>
        Seerr führt {group.deleted.toLocaleString('de-DE')} Titel als „gelöscht“ und {group.unknown.toLocaleString('de-DE')} als „unbekannt“, ohne Gegenstück in Jellyfin, Radarr und Sonarr. Das ist der Normalzustand, wenn Titel aus Jellyfin verschwinden, und kein Fehler: Sie zählen in keiner Warnung. Zurücksetzen räumt nur Seerr auf („Daten löschen“ dort), Dateien, Radarr, Sonarr und Jellyfin bleiben unberührt. Titel mit Anfragen werden übersprungen.
      </p>
      {admin && (phase === 'idle' || phase === 'done') && (
        <button className='ghost' onClick={() => void check()}>
          <Icon name='search' size={16} /> Vorschau prüfen
        </button>
      )}
      {(phase === 'check' || phase === 'reset') && (
        <div className='muted small'>
          {phase === 'check' ? 'Prüfe' : 'Setze zurück'} … {done.toLocaleString('de-DE')} von {total.toLocaleString('de-DE')}. Das kann einige Minuten dauern; die Seite bitte offen lassen.
        </div>
      )}
      {phase === 'checked' && (
        <>
          <p style={{ margin: '4px 0 8px' }}>
            <b>{okList.length.toLocaleString('de-DE')}</b> von {res.length.toLocaleString('de-DE')} können zurückgesetzt werden.
            {skipped.size > 0 && ' Übersprungen: ' + [...skipped].map(([d, n]) => `${n} × ${d}`).join('; ') + '.'}
          </p>
          <details>
            <summary className='small muted' style={{ cursor: 'pointer' }}>
              Vorschau: die ersten {Math.min(100, okList.length)} Einträge
            </summary>
            <div className='hy-list' style={{ marginTop: 8 }}>
              {okList.slice(0, 100).map((r) => (
                <div key={r.id} className='hy-row'>
                  <div className='tx'>
                    <b>{r.title}</b>
                  </div>
                </div>
              ))}
            </div>
          </details>
          <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
            <button className='ghost' onClick={() => setPhase('idle')}>
              Verwerfen
            </button>
            <button className='danger solid' disabled={okList.length === 0} onClick={() => setDlg(true)}>
              <Glyph n='trash' /> {okList.length.toLocaleString('de-DE')} in Seerr zurücksetzen …
            </button>
          </div>
        </>
      )}
      {phase === 'done' && (
        <p className='small' style={{ marginTop: 8 }}>
          Fertig: {res.filter((x) => x.ok).length.toLocaleString('de-DE')} zurückgesetzt{res.some((x) => !x.ok) ? `, ${res.filter((x) => !x.ok).length} nicht (${[...new Set(res.filter((x) => !x.ok).map((x) => x.detail))].slice(0, 3).join('; ')})` : ''}.
        </p>
      )}
      {!admin && <div className='muted small'>Zurücksetzen können nur Admins.</div>}
      {group.items.length > 0 && phase !== 'checked' && (
        <details style={{ marginTop: 10 }}>
          <summary className='small muted' style={{ cursor: 'pointer' }}>
            Beispiele ansehen
          </summary>
          <div className='hy-list' style={{ marginTop: 8 }}>
            {group.items.map((i) => (
              <div key={i.id} className='hy-row'>
                <div className='tx'>
                  <b>{i.title}</b>
                  <span className='muted small'>Seerr-ID {i.seerrId}</span>
                </div>
                <span className='ax-badge r'>{STATUS[i.seerrStatus ?? 0] ?? '—'}</span>
              </div>
            ))}
          </div>
        </details>
      )}
      {dlg && (
        <Modal
          title={`${okList.length.toLocaleString('de-DE')} Seerr-Einträge zurücksetzen`}
          onClose={() => setDlg(false)}
          footer={
            <>
              <button className='ghost' onClick={() => setDlg(false)}>
                Abbrechen
              </button>
              <button className='danger solid' onClick={() => void reset()}>
                Zurücksetzen
              </button>
            </>
          }
        >
          <p className='muted' style={{ marginTop: 0 }}>
            In Seerr werden nur diese Einträge zurückgesetzt, wie „Daten löschen“ dort. Dateien, Radarr, Sonarr und Jellyfin bleiben unberührt. Jeder Eintrag wird unmittelbar vor dem Zurücksetzen noch einmal geprüft; Titel mit Anfragen werden übersprungen. Das Zurücksetzen läuft in kleinen Schritten und wird im Protokoll festgehalten.
          </p>
        </Modal>
      )}
    </section>
  );
}

function Befunde({ me, nonce, reload }: { me: Me; nonce: number; reload: () => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState('');
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [dlg, setDlg] = useState(false);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<Result[] | null>(null);
  const admin = me.role === 'admin';

  useEffect(() => {
    api<Data>('/hygiene')
      .then((d) => {
        setData(d);
        setErr('');
      })
      .catch((e) => setErr(e.message));
  }, [nonce]);

  const toggle = (id: number) =>
    setSel((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const setAll = (ids: number[], on: boolean) =>
    setSel((s) => {
      const n = new Set(s);
      for (const id of ids) {
        if (on) n.add(id);
        else n.delete(id);
      }
      return n;
    });

  const seerrItems = data ? [...data.seerrMismatch.items, ...data.seerrStale.items, ...data.seerrEmpty.items] : [];
  const chosen = seerrItems.filter((i) => sel.has(i.id));

  const closeDialog = () => {
    if (busy) return;
    setDlg(false);
    if (results) {
      setResults(null);
      setSel(new Set());
      reload();
    }
  };

  const reset = async () => {
    setBusy(true);
    try {
      const r = await api<{ results: Result[] }>('/hygiene/seerr-reset', { method: 'POST', body: { ids: chosen.map((c) => c.id) } });
      setResults(r.results);
      const bad = r.results.filter((x) => !x.ok).length;
      toast(bad === 0 ? `${r.results.length} Seerr-Einträge zurückgesetzt` : `${r.results.length - bad} zurückgesetzt, ${bad} nicht`, bad > 0);
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const listProps = { admin, sel, toggle, all: setAll };

  return (
    <>
      {err && <div className='err'>{err}</div>}
      {!data && !err && <div className='muted'>Lade …</div>}
      {data && (
        <>
          <div className='muted small' style={{ marginBottom: 14 }}>
            Stand des Katalogabgleichs: {data.lastSync ? new Date(data.lastSync).toLocaleString('de-DE') : 'noch keiner'}. Nach einer Korrektur in Jellyfin oder Seerr zeigt sich das Ergebnis erst nach dem nächsten Abgleich.
          </div>

          <Section
            title='Fehlzuordnung in Seerr'
            group={data.seerrMismatch}
            hint='Seerr führt zu einer Datei in Jellyfin einen Eintrag unter einer anderen TMDB-Nummer als Jellyfin heute (Rest einer früheren falschen Zuordnung). Der richtige Eintrag besteht daneben. Zurücksetzen entfernt nur den falschen.'
          >
            <SeerrList items={data.seerrMismatch.items} {...listProps} detail={(i) => `Seerr: TMDB ${i.tmdb ?? '?'} · Jellyfin: „${i.jfTitle ?? '?'}“${i.jfYear ? ' (' + i.jfYear + ')' : ''}, TMDB ${i.jfTmdb ?? '?'}`} />
          </Section>

          <Section
            title='Seerr „verfügbar“ ohne Datei'
            group={data.seerrStale}
            hint='Seerr meldet den Titel als verfügbar, in Jellyfin, Radarr und Sonarr gibt es ihn aber nicht (mehr). Meist wurde er von Hand gelöscht. Zurücksetzen macht ihn in Seerr wieder anfragbar.'
          >
            <SeerrList items={data.seerrStale.items} {...listProps} detail={(i) => `${kindLabel(i.kind)} · TMDB ${i.tmdb ?? '?'}`} />
          </Section>

          <Section
            title='Sonstige Seerr-Einträge'
            group={data.seerrEmpty}
            hint='Seerr-Einträge ohne Gegenstück in Jellyfin, Radarr und Sonarr mit einem seltenen Status (zum Beispiel blockiert). Die „gelöschten“ und „unbekannten“ stehen unten bei den Altlasten.'
          >
            <SeerrList items={data.seerrEmpty.items} {...listProps} detail={(i) => `${kindLabel(i.kind)} · TMDB ${i.tmdb ?? '?'}`} />
          </Section>

          <Section
            title='Leere Hüllen in Radarr und Sonarr'
            group={data.shells}
            hint='Titel, die Radarr oder Sonarr kennen, aber ohne Datei, nicht überwacht und nicht in Jellyfin. Sie tun nichts und sind meist Reste. Löschen geht im Katalog mit dem üblichen Popup.'
          >
            <div className='hy-list'>
              {data.shells.items.map((i) => (
                <div key={i.id} className='hy-row'>
                  <div className='tx'>
                    <a href={titleLink(i.title)}>
                      <b>{i.title}</b>
                    </a>
                    <span className='muted small'>
                      {kindLabel(i.kind)}
                      {i.year ? ' · ' + i.year : ''}
                    </span>
                  </div>
                  <span className='small muted r'>{i.sizeBytes ? fmtBytes(i.sizeBytes) : ''}</span>
                </div>
              ))}
            </div>
          </Section>

          <Section
            title='Ohne deutsche Tonspur'
            group={data.audio}
            hint={
              <>
                Geprüft werden die Dateien in Radarr und Sonarr: zuerst nach der echten Tonspur der Datei, ersatzweise nach der Sprache im Release-Namen. {data.audio.checked.toLocaleString('de-DE')} Titel sind geprüft, bei{' '}
                {data.audio.unknown.toLocaleString('de-DE')} davon ist die Sprache nicht bestimmbar (kein Fehler). Titel nur in Jellyfin lassen sich nicht prüfen: Dort sind fast alle Tonspuren nur als „und“ (unbekannt) gekennzeichnet.
              </>
            }
          >
            <div className='hy-list'>
              {data.audio.items.map((i) => (
                <div key={i.id} className='hy-row'>
                  <div className='tx'>
                    <a href={titleLink(i.title)}>
                      <b>{i.title}</b>
                    </a>
                    <span className='muted small'>
                      {kindLabel(i.kind)}
                      {i.year ? ' · ' + i.year : ''}
                    </span>
                  </div>
                  <span className='small muted r'>{i.kind === 'movie' ? 'Datei ohne deutsche Tonspur' : `${i.missing} von ${i.total} Folgendateien ohne deutsche Tonspur`}</span>
                </div>
              ))}
            </div>
          </Section>

          <Legacy group={data.seerrLegacy} admin={admin} reload={reload} />
        </>
      )}

      {admin && chosen.length > 0 && !dlg && (
        <div className='hy-bar'>
          <span>
            <b>{chosen.length}</b> Seerr-{chosen.length === 1 ? 'Eintrag' : 'Einträge'} ausgewählt
          </span>
          <span style={{ display: 'flex', gap: 10 }}>
            <button className='ghost' onClick={() => setSel(new Set())}>
              Auswahl aufheben
            </button>
            <button onClick={() => setDlg(true)}>
              <Glyph n='trash' /> In Seerr zurücksetzen …
            </button>
          </span>
        </div>
      )}

      {dlg && (
        <Modal
          title={results ? 'Ergebnis' : chosen.length === 1 ? 'Seerr-Eintrag zurücksetzen' : chosen.length + ' Seerr-Einträge zurücksetzen'}
          onClose={closeDialog}
          footer={
            results ? (
              <button onClick={closeDialog}>Fertig</button>
            ) : (
              <>
                <button className='ghost' onClick={closeDialog} disabled={busy}>
                  Abbrechen
                </button>
                <button className='danger solid' onClick={() => void reset()} disabled={busy || chosen.length === 0}>
                  {busy ? 'Läuft …' : 'Zurücksetzen'}
                </button>
              </>
            )
          }
        >
          {!results ? (
            <>
              <p className='muted' style={{ marginTop: 0 }}>
                In Seerr wird nur der Eintrag zurückgesetzt, wie „Daten löschen“ dort. Dateien, Radarr, Sonarr und Jellyfin bleiben unberührt. Titel mit Anfragen, offene und laufende Einträge werden übersprungen.
              </p>
              <div className='ax-list'>
                {chosen.map((i) => (
                  <div key={i.id} className='ax-li'>
                    <b>{i.title}</b> <span className='muted small'>{kindLabel(i.kind)} · TMDB {i.tmdb ?? '?'} · Seerr-ID {i.seerrId}</span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className='ax-list'>
              {results.map((r) => (
                <div key={r.id} className={'ax-li ' + (r.ok ? 'st-ok' : 'st-error')}>
                  <div className='ax-lih'>
                    <b>{r.title}</b>
                    <span className={'ax-badge ' + (r.ok ? 'ok' : 'error')}>{r.ok ? 'zurückgesetzt' : 'übersprungen'}</span>
                  </div>
                  <div className='small muted'>{r.detail}</div>
                </div>
              ))}
            </div>
          )}
        </Modal>
      )}
    </>
  );
}

/** Hygiene: Befunde (Diagnose, Zurücksetzen in Seerr) und Aufräumen (Filter, Vorschau, Regeln). */
export default function Hygiene({ me, tab: initial }: { me: Me; tab?: Tab }) {
  const q = new URLSearchParams(location.hash.split('?')[1] ?? '');
  const [tab, setTab] = useState<Tab>(initial ?? (q.get('tab') === 'aufraeumen' ? 'aufraeumen' : 'befunde'));
  const [nonce, setNonce] = useState(0);
  const reload = useCallback(() => setNonce((n) => n + 1), []);

  return (
    <div>
      <PageHero
        eyebrow='Hygiene'
        title={
          <>
            Ordnung im <em>Bestand</em>
          </>
        }
        lead={
          tab === 'befunde'
            ? 'Unstimmigkeiten zwischen Jellyfin, Radarr, Sonarr und Seerr. Beheben lässt sich nur in Seerr, nur durch Admins und nur nach Bestätigung. Dateien fasst dieser Reiter nie an.'
            : 'Was frisst Platz und wird nicht gebraucht? Filter einstellen, Vorschau ansehen, Auswahl bewusst löschen. Nichts geschieht von selbst.'
        }
        aside={
          <button className='ghost' onClick={reload}>
            <Icon name='refresh' size={16} /> Neu laden
          </button>
        }
      />
      <div className='viewtoggle hy-tabs' role='tablist'>
        <button role='tab' aria-selected={tab === 'befunde'} className={tab === 'befunde' ? 'active' : ''} onClick={() => setTab('befunde')}>
          Befunde
        </button>
        <button role='tab' aria-selected={tab === 'aufraeumen'} className={tab === 'aufraeumen' ? 'active' : ''} onClick={() => setTab('aufraeumen')}>
          Aufräumen
        </button>
      </div>
      {tab === 'befunde' ? <Befunde me={me} nonce={nonce} reload={reload} /> : <Cleanup me={me} initialTemplate={q.get('t') ?? undefined} nonce={nonce} />}
    </div>
  );
}
