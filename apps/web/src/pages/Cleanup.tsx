import { useCallback, useEffect, useState } from 'react';
import { api, type Me } from '../api';
import { fmtBytes, fmtDate } from '../util';
import { DeleteDialog, Glyph, Switch, toast, type SelItem } from './actions';
import { titleLink } from './shared';
import './hygiene.css';
import './phase5.css';
import { FilterSheet } from '../sheet';

interface Item extends SelItem {
  addedAt: string | null;
  ageDays: number | null;
  rating: number | null;
  lastPlayed: string | null;
  monitored: boolean | null;
  versions: number | null;
  resolution: number | null;
}
interface Preview {
  summary: string;
  lastSync: string | null;
  total: number;
  totalBytes: number;
  limit: number;
  items: Item[];
}
interface Rule {
  id: string;
  name: string;
  filter: Record<string, unknown>;
  summary: string;
  weekly: boolean;
  lastRun: string | null;
  lastTotal: number;
  lastBytes: number;
  lastNew: number;
}

const KEYS = ['kind', 'minAgeDays', 'minSizeGb', 'maxRating', 'maxPlays', 'notPlayedDays', 'managed', 'monitored', 'maxRes', 'duplicates', 'ended'] as const;
type F = Record<(typeof KEYS)[number], string>;
const BLANK: F = { kind: '', minAgeDays: '', minSizeGb: '', maxRating: '', maxPlays: '', notPlayedDays: '', managed: '', monitored: '', maxRes: '', duplicates: '', ended: '' };

/** Vorlagen: Sie füllen nur den Filter, der danach frei verändert werden kann. */
const TEMPLATES: Array<{ id: string; name: string; text: string; f: Partial<F> }> = [
  { id: 'never', name: 'Nie gesehen und alt', text: 'Nie abgespielt und länger als 180 Tage im Bestand. Dieselbe Abfrage wie „Nie gesehen“ in Views.', f: { minAgeDays: '180', maxPlays: '0' } },
  { id: 'lowrated', name: 'Schlecht bewertet, nie gesehen', text: 'Bewertung höchstens 4,0, nie abgespielt, länger als 180 Tage im Bestand. Titel ohne Bewertung treffen nicht.', f: { minAgeDays: '180', maxRating: '4', maxPlays: '0' } },
  { id: 'big', name: 'Speicherfresser', text: 'Ab 20 GB und höchstens einmal abgespielt.', f: { minSizeGb: '20', maxPlays: '1' } },
  { id: 'idle', name: 'Serien, lange nicht gesehen', text: 'Serien, die nicht überwacht werden und seit einem Jahr niemand gesehen hat.', f: { kind: 'series', monitored: 'no', notPlayedDays: '365' } },
  { id: 'dupes', name: 'Duplikate', text: 'Filme, die mehrfach vorhanden sind. Nur zum Prüfen: Löschen würde den ganzen Film entfernen, überzählige Versionen bitte in Jellyfin entfernen.', f: { kind: 'movie', duplicates: 'yes' } },
  { id: 'lowq', name: 'Niedrige Qualität', text: 'Höchstens 720p und in Radarr/Sonarr verwaltet. Statt zu löschen kannst du eine Suche nach Besserem starten.', f: { maxRes: '720', managed: 'yes' } },
  { id: 'ended', name: 'Beendete Serien', text: 'Beendet und seit einem Jahr nicht gesehen.', f: { kind: 'series', ended: 'yes', notPlayedDays: '365' } },
  { id: 'custom', name: 'Eigener Filter', text: 'Alle Felder frei wählen.', f: {} },
];

const toStr = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
const fromServer = (f: Record<string, unknown> | undefined): F => Object.fromEntries(KEYS.map((k) => [k, toStr(f?.[k])])) as F;
const qs = (f: F): string => new URLSearchParams(Object.entries(f).filter(([, v]) => v !== '')).toString();
const de = (n: number): string => n.toFixed(1).replace('.', ',');
const since = (d: number | null): string => (d === null ? '–' : d < 400 ? `seit ${d} Tagen` : `seit ${(d / 365).toFixed(1).replace('.', ',')} Jahren`);

/** Aufräumen: Filter mit Vorschau und gespeicherte Regeln. Gelöscht wird nur, was du auswählst und im Popup bestätigst (nur Admins). */
export default function Cleanup({ me, initialTemplate, nonce }: { me: Me; initialTemplate?: string; nonce: number }) {
  const start = TEMPLATES.find((t) => t.id === initialTemplate) ?? TEMPLATES[0]!;
  const [tpl, setTpl] = useState(start.id);
  const [f, setF] = useState<F>({ ...BLANK, ...start.f });
  const [data, setData] = useState<Preview | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [sel, setSel] = useState<Map<number, Item>>(new Map());
  const [dlg, setDlg] = useState(false);
  const [rules, setRules] = useState<Rule[]>([]);
  const [name, setName] = useState('');
  const [weekly, setWeekly] = useState(true);
  const [again, setAgain] = useState(0);
  const admin = me.role === 'admin';

  const loadRules = useCallback(() => {
    api<{ rules: Rule[] }>('/cleanup/rules')
      .then((r) => setRules(r.rules))
      .catch(() => undefined);
  }, []);
  useEffect(loadRules, [loadRules, nonce]);

  useEffect(() => {
    let alive = true;
    setBusy(true);
    const t = setTimeout(() => {
      api<Preview>('/cleanup/preview?' + qs(f))
        .then((d) => {
          if (!alive) return;
          setData(d);
          setErr('');
          setSel(new Map());
        })
        .catch((e: Error) => alive && setErr(e.message))
        .finally(() => alive && setBusy(false));
    }, 350);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [f, nonce, again]);

  const set = (k: keyof F, v: string) => {
    setF((o) => ({ ...o, [k]: v }));
    setTpl('custom');
  };
  const pick = (id: string) => {
    const t = TEMPLATES.find((x) => x.id === id);
    if (!t) return;
    setTpl(id);
    setF({ ...BLANK, ...t.f });
  };

  const items = data?.items ?? [];
  const every = items.length > 0 && items.every((i) => sel.has(i.id));
  const chosen = [...sel.values()];
  const chosenBytes = chosen.reduce((a, i) => a + (i.sizeBytes ?? 0), 0);
  const toggle = (it: Item) =>
    setSel((m) => {
      const n = new Map(m);
      if (n.has(it.id)) n.delete(it.id);
      else n.set(it.id, it);
      return n;
    });

  const save = async (id?: string, over?: { weekly?: boolean; name?: string; filter?: F }) => {
    try {
      await api('/cleanup/rules', { method: 'POST', body: { id, name: over?.name ?? name, filter: over?.filter ?? f, weekly: over?.weekly ?? weekly } });
      toast(id ? 'Regel gespeichert' : 'Regel angelegt');
      if (!id) setName('');
      loadRules();
    } catch (e) {
      toast((e as Error).message, true);
    }
  };
  const drop = async (r: Rule) => {
    if (!window.confirm(`Regel „${r.name}“ löschen? Titel und Dateien bleiben unberührt.`)) return;
    try {
      await api('/cleanup/rules/' + encodeURIComponent(r.id), { method: 'DELETE' });
      loadRules();
    } catch (e) {
      toast((e as Error).message, true);
    }
  };

  const current = TEMPLATES.find((t) => t.id === tpl);
  const dupes = f.duplicates === 'yes';
  const search = async () => {
    const ids = chosen.map((i) => i.id);
    if (!window.confirm(`Für ${ids.length} Titel eine Suche starten? Das zählt gegen die Limits der Indexer.`)) return;
    try {
      await api('/media/bulk', { method: 'POST', body: { action: 'search', ids } });
      toast('Suche gestartet');
      setSel(new Map());
    } catch (e) {
      toast((e as Error).message, true);
    }
  };

  return (
    <div>
      <p className='muted small sg-note'>
        Vorschläge, keine Automatik: Gelistet sind Titel in Jellyfin mit bekannter Größe, ohne offene oder laufende Seerr-Anfrage. Gelöscht wird nur, was du auswählst und im Popup bestätigst (nur Admins). Abrufe und Bewertungen stammen aus dem letzten Katalogabgleich ({data?.lastSync ? new Date(data.lastSync).toLocaleString('de-DE') : 'noch keiner'}). Eine Liste der nie gesehenen Titel ohne Aktion steht auch unter <a href='#/views'>Views</a>.
      </p>

      <div className='cl-tpl'>
        {TEMPLATES.map((t) => (
          <button key={t.id} className={'ghost' + (tpl === t.id ? ' on' : '')} onClick={() => pick(t.id)} title={t.text}>
            {t.name}
          </button>
        ))}
      </div>
      {current && <p className='muted small' style={{ margin: '0 0 12px' }}>{current.text}</p>}

      <FilterSheet count={Object.values(f).filter((v) => v !== '').length}>
      <div className='cl-grid'>
        <label className='f'>
          Art
          <select value={f.kind} onChange={(e) => set('kind', e.target.value)}>
            <option value=''>Filme und Serien</option>
            <option value='movie'>Filme</option>
            <option value='series'>Serien</option>
          </select>
        </label>
        <label className='f'>
          Tage im Bestand (mind.)
          <input type='number' min={0} value={f.minAgeDays} placeholder='egal' onChange={(e) => set('minAgeDays', e.target.value)} />
        </label>
        <label className='f'>
          Größe in GB (mind.)
          <input type='number' min={0} step='0.5' value={f.minSizeGb} placeholder='egal' onChange={(e) => set('minSizeGb', e.target.value)} />
        </label>
        <label className='f'>
          Bewertung (höchstens)
          <input type='number' min={0} max={10} step='0.1' value={f.maxRating} placeholder='egal' onChange={(e) => set('maxRating', e.target.value)} />
        </label>
        <label className='f'>
          Abrufe (höchstens)
          <input type='number' min={0} value={f.maxPlays} placeholder='egal (0 = nie)' onChange={(e) => set('maxPlays', e.target.value)} />
        </label>
        <label className='f'>
          Nicht gesehen seit (Tage)
          <input type='number' min={0} value={f.notPlayedDays} placeholder='egal' onChange={(e) => set('notPlayedDays', e.target.value)} />
        </label>
        <label className='f'>
          Radarr/Sonarr
          <select value={f.managed} onChange={(e) => set('managed', e.target.value)}>
            <option value=''>egal</option>
            <option value='yes'>verwaltet</option>
            <option value='no'>nicht verwaltet</option>
          </select>
        </label>
        <label className='f'>
          Auflösung (höchstens)
          <select value={f.maxRes} onChange={(e) => set('maxRes', e.target.value)}>
            <option value=''>egal</option>
            <option value='480'>SD</option>
            <option value='720'>720p</option>
            <option value='1080'>1080p</option>
          </select>
        </label>
        <label className='f'>
          Mehrfach vorhanden
          <select value={f.duplicates} onChange={(e) => set('duplicates', e.target.value)}>
            <option value=''>egal</option>
            <option value='yes'>nur Duplikate</option>
          </select>
        </label>
        <label className='f'>
          Serienstatus
          <select value={f.ended} onChange={(e) => set('ended', e.target.value)}>
            <option value=''>egal</option>
            <option value='yes'>beendet</option>
            <option value='no'>läuft noch</option>
          </select>
        </label>
        <label className='f'>
          Überwacht
          <select value={f.monitored} onChange={(e) => set('monitored', e.target.value)}>
            <option value=''>egal</option>
            <option value='yes'>überwacht</option>
            <option value='no'>nicht überwacht</option>
          </select>
        </label>
      </div>

      </FilterSheet>

      {admin && (
        <div className='cl-save'>
          <input type='text' value={name} maxLength={60} placeholder='Name, um den Filter als Regel zu speichern' onChange={(e) => setName(e.target.value)} />
          <label className='hy-sel small muted' style={{ margin: 0 }}>
            <input type='checkbox' checked={weekly} onChange={(e) => setWeekly(e.target.checked)} /> wöchentlich prüfen und Neues melden
          </label>
          <button className='ghost' disabled={name.trim() === ''} onClick={() => void save()}>
            Als Regel speichern
          </button>
        </div>
      )}

      <section className='card hy'>
        <div className='hy-h'>
          <h3>Vorschau</h3>
          <span className={'ax-badge ' + (data && data.total > 0 ? 'run' : 'ok')}>{busy && !data ? 'lädt …' : data ? `${data.total.toLocaleString('de-DE')} Treffer · ${fmtBytes(data.totalBytes)}` : ''}</span>
        </div>
        <p className='muted small'>{data?.summary ?? ''}</p>
        {err && <div className='err'>{err}</div>}
        {data && data.total === 0 && !busy && <div className='muted'>Keine Treffer.</div>}
        {admin && !dupes && items.length > 0 && (
          <label className='hy-sel small muted'>
            <input type='checkbox' checked={every} onChange={() => setSel(every ? new Map() : new Map(items.map((i) => [i.id, i])))} /> Alle gezeigten auswählen
          </label>
        )}
        <div className='sg-list' style={{ opacity: busy ? 0.6 : 1 }}>
          {items.map((i) => (
            <div key={i.id} className='sg-row'>
              {admin && !dupes && <input type='checkbox' checked={sel.has(i.id)} onChange={() => toggle(i)} aria-label={i.title + ' auswählen'} />}
              <span className='ph'>
                <img
                  loading='lazy'
                  src={'/api/v1/media/' + i.id + '/image?w=80'}
                  alt=''
                  onError={(e) => {
                    e.currentTarget.style.visibility = 'hidden';
                  }}
                />
              </span>
              <div className='tx'>
                <a href={titleLink(i.title)}>
                  <b>{i.title}</b>
                </a>
                <span className='muted small'>
                  {i.kind === 'movie' ? 'Film' : 'Serie'}
                  {i.year ? ' · ' + i.year : ''} · hinzugefügt {fmtDate(i.addedAt)} ({since(i.ageDays)})
                  {i.rating !== null ? ' · ★ ' + de(i.rating) : ''} · {i.playCount} Abruf{i.playCount === 1 ? '' : 'e'}
                  {i.monitored ? ' · überwacht' : ''}
                  {i.resolution ? ' · ' + (i.resolution === 480 ? 'SD' : i.resolution + 'p') : ''}
                  {i.versions && i.versions > 1 ? ` · ${i.versions} Versionen` : ''}
                </span>
              </div>
              <span className='r'>
                <b>{fmtBytes(i.sizeBytes)}</b>
              </span>
            </div>
          ))}
        </div>
        {data && data.total > items.length && (
          <div className='muted small' style={{ marginTop: 8 }}>
            Gezeigt werden die {items.length} größten von {data.total.toLocaleString('de-DE')}. Engere Filter zeigen den Rest.
          </div>
        )}
      </section>

      <section className='card hy'>
        <div className='hy-h'>
          <h3>Gespeicherte Regeln</h3>
          <span className='ax-badge r'>{rules.length}</span>
        </div>
        <p className='muted small'>Eine Regel merkt sich den Filter. Mit „wöchentlich“ prüft DORAarr einmal pro Woche und meldet über die Benachrichtigungen nur Titel, die seit der letzten Prüfung neu zu den Treffern gehören (Ereignis „Aufräum-Regel hat neue Treffer“). Gelöscht wird dabei nichts.</p>
        {rules.length === 0 && <div className='muted small'>Noch keine Regel gespeichert.</div>}
        <div className='hy-list'>
          {rules.map((r) => (
            <div key={r.id} className='cl-rule'>
              <div className='tx'>
                <b>{r.name}</b>
                <span className='muted small'>{r.summary}</span>
                <span className='muted small'>
                  Letzte Prüfung: {r.lastRun ? new Date(r.lastRun).toLocaleString('de-DE') : 'noch keine'} · {r.lastTotal} Treffer · {fmtBytes(r.lastBytes)}
                  {r.lastNew > 0 ? ` · ${r.lastNew} neu` : ''}
                </span>
              </div>
              <div className='acts'>
                {admin && <Switch on={r.weekly} label='Wöchentlich prüfen' onChange={(v) => void save(r.id, { weekly: v, name: r.name, filter: fromServer(r.filter) })} />}
                <span className='small muted'>wöchentlich</span>
                <button
                  className='ghost'
                  onClick={() => {
                    setTpl('custom');
                    setF(fromServer(r.filter));
                    setName(r.name);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                >
                  Laden
                </button>
                {admin && (
                  <button className='danger' onClick={() => void drop(r)} aria-label={r.name + ' löschen'}>
                    <Glyph n='trash' />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      {admin && !dupes && chosen.length > 0 && !dlg && (
        <div className='hy-bar'>
          <span>
            <b>{chosen.length}</b> Titel ausgewählt · {fmtBytes(chosenBytes)} würden frei
          </span>
          <span style={{ display: 'flex', gap: 10 }}>
            <button className='ghost' onClick={() => setSel(new Map())}>
              Auswahl aufheben
            </button>
            {f.maxRes !== '' && (
              <button onClick={() => void search()}>Suche nach Besserem</button>
            )}
            <button className='danger solid' onClick={() => setDlg(true)}>
              <Glyph n='trash' /> Löschen …
            </button>
          </span>
        </div>
      )}

      {dlg && (
        <DeleteDialog
          items={chosen}
          onClose={() => setDlg(false)}
          onDone={() => {
            setSel(new Map());
            setAgain((n) => n + 1);
          }}
        />
      )}
    </div>
  );
}
