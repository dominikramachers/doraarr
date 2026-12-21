import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { api, type Me } from '../api';
import { fmtBytes } from '../util';
import { Icon, PageHero } from '../ui';
import { Glyph, Modal, toast } from './actions';
import { titleLink } from './shared';
import './hygiene.css';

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
  shells: Group<{ id: number; kind: string; title: string; year: number | null; sizeBytes: number | null }>;
  audio: Group<{ id: number; kind: string; title: string; year: number | null; missing: number; total: number }> & { checked: number; unknown: number };
}
interface Result {
  id: number;
  title: string;
  ok: boolean;
  detail: string;
}

const STATUS: Record<number, string> = { 1: 'unbekannt', 2: 'offen', 3: 'in Bearbeitung', 4: 'teilweise verfügbar', 5: 'verfügbar', 6: 'gelöscht' };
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

export default function Hygiene({ me }: { me: Me }) {
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState('');
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [dlg, setDlg] = useState(false);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<Result[] | null>(null);
  const admin = me.role === 'admin';

  const load = useCallback(() => {
    api<Data>('/hygiene')
      .then((d) => {
        setData(d);
        setErr('');
      })
      .catch((e) => setErr(e.message));
  }, []);
  useEffect(load, [load]);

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
      load();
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
    <div>
      <PageHero
        eyebrow='Hygiene'
        title={
          <>
            Ordnung im <em>Bestand</em>
          </>
        }
        lead='Unstimmigkeiten zwischen Jellyfin, Radarr, Sonarr und Seerr. Beheben lässt sich nur in Seerr, nur durch Admins und nur nach Bestätigung. Dateien fasst diese Seite nie an.'
        aside={
          <button className='ghost' onClick={load}>
            <Icon name='refresh' size={16} /> Neu laden
          </button>
        }
      />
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
            title='Leere Seerr-Einträge'
            group={data.seerrEmpty}
            hint='Einträge in Seerr ohne Gegenstück in Jellyfin, Radarr und Sonarr, die weder verfügbar noch offen sind.'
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
    </div>
  );
}
