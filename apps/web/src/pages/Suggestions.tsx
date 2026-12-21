import { useCallback, useEffect, useState } from 'react';
import { api, type Me } from '../api';
import { fmtBytes, fmtDate } from '../util';
import { Icon, PageHero } from '../ui';
import { DeleteDialog, Glyph, type SelItem } from './actions';
import { titleLink } from './shared';
import './hygiene.css';
import './phase5.css';

interface Item extends SelItem {
  addedAt: string | null;
  ageDays: number | null;
  monitored: boolean | null;
}
interface Data {
  minAgeDays: number;
  ageChoices: number[];
  total: number;
  totalBytes: number;
  lastSync: string | null;
  items: Item[];
}

const ageLabel = (d: number): string => (d === 365 ? '1 Jahr' : d === 730 ? '2 Jahre' : d + ' Tage');
const since = (d: number | null): string => (d === null ? '–' : d < 400 ? `seit ${d} Tagen` : `seit ${(d / 365).toFixed(1).replace('.', ',')} Jahren`);

/** Löschvorschläge: nie gesehene, ältere Titel, größte zuerst. Gelöscht wird nur nach Auswahl und Bestätigung im bekannten Lösch-Popup. */
export default function Suggestions({ me }: { me: Me }) {
  const [age, setAge] = useState(180);
  const [kind, setKind] = useState('');
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState('');
  const [sel, setSel] = useState<Map<number, Item>>(new Map());
  const [dlg, setDlg] = useState(false);
  const admin = me.role === 'admin';

  const load = useCallback(() => {
    const p = new URLSearchParams({ minAgeDays: String(age) });
    if (kind) p.set('kind', kind);
    api<Data>('/suggestions?' + p.toString())
      .then((d) => {
        setData(d);
        setErr('');
      })
      .catch((e: Error) => setErr(e.message));
  }, [age, kind]);

  useEffect(() => {
    setData(null);
    setSel(new Map());
    load();
  }, [load]);

  const toggle = (it: Item) =>
    setSel((m) => {
      const n = new Map(m);
      if (n.has(it.id)) n.delete(it.id);
      else n.set(it.id, it);
      return n;
    });
  const items = data?.items ?? [];
  const every = items.length > 0 && items.every((i) => sel.has(i.id));
  const toggleAll = () => setSel(every ? new Map() : new Map(items.map((i) => [i.id, i])));
  const chosen = [...sel.values()];
  const chosenBytes = chosen.reduce((a, i) => a + (i.sizeBytes ?? 0), 0);

  return (
    <div>
      <PageHero
        eyebrow='Aufräumen'
        title={
          <>
            Was <em>Platz</em> frisst
          </>
        }
        lead={data ? `${data.total.toLocaleString('de-DE')} Titel wurden nie gesehen und liegen seit mehr als ${ageLabel(age)} im Bestand. Zusammen sind das ${fmtBytes(data.totalBytes)}.` : 'Lade …'}
        aside={
          <button className='ghost' onClick={load}>
            <Icon name='refresh' size={16} /> Neu laden
          </button>
        }
      />
      <p className='muted small sg-note'>
        Vorschläge, keine Automatik: Gelistet sind Titel in Jellyfin, die niemand abgespielt hat und die vor der gewählten Zeit hinzugekommen sind, die größten zuerst. Titel mit offener oder laufender Seerr-Anfrage fehlen. Gelöscht wird nur, was du auswählst und im Popup bestätigst (nur Admins). Die Abrufe stammen aus dem letzten Katalogabgleich ({data?.lastSync ? new Date(data.lastSync).toLocaleString('de-DE') : 'noch keiner'}).
      </p>
      <div className='sg-tools'>
        <select value={age} onChange={(e) => setAge(Number(e.target.value))} aria-label='Mindestalter im Bestand'>
          {(data?.ageChoices ?? [90, 180, 365, 730]).map((d) => (
            <option key={d} value={d}>
              länger als {ageLabel(d)} im Bestand
            </option>
          ))}
        </select>
        <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label='Art'>
          <option value=''>Filme und Serien</option>
          <option value='movie'>Filme</option>
          <option value='series'>Serien</option>
        </select>
        {admin && items.length > 0 && (
          <label className='hy-sel small muted' style={{ margin: 0 }}>
            <input type='checkbox' checked={every} onChange={toggleAll} /> Alle gezeigten auswählen
          </label>
        )}
      </div>
      {err && <div className='err'>{err}</div>}
      {!data && !err && <div className='muted'>Lade …</div>}
      {data && data.items.length === 0 && <div className='card'>Nichts gefunden: Es gibt keine nie gesehenen Titel, die so lange im Bestand liegen.</div>}
      <div className='sg-list'>
        {items.map((i) => (
          <div key={i.id} className='sg-row'>
            {admin && <input type='checkbox' checked={sel.has(i.id)} onChange={() => toggle(i)} aria-label={i.title + ' auswählen'} />}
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
                {i.monitored ? ' · überwacht' : ''}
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
          Gezeigt werden die {items.length} größten von {data.total.toLocaleString('de-DE')}.
        </div>
      )}

      {admin && chosen.length > 0 && !dlg && (
        <div className='hy-bar'>
          <span>
            <b>{chosen.length}</b> {chosen.length === 1 ? 'Titel' : 'Titel'} ausgewählt · {fmtBytes(chosenBytes)} würden frei
          </span>
          <span style={{ display: 'flex', gap: 10 }}>
            <button className='ghost' onClick={() => setSel(new Map())}>
              Auswahl aufheben
            </button>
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
            load();
          }}
        />
      )}
    </div>
  );
}
