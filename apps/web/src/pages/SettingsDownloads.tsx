import { useEffect, useState } from 'react';
import { api } from '../api';
import { Switch, toast } from './actions';
import './library.css';

/** Einstellungen → Downloads: Versuchsgrenzen, nächtliche Suche, SABnzbd und automatischer Import. */

function Num({ label, hint, value, min, max, step, onChange }: { label: string; hint?: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void }) {
  return (
    <label className='f'>
      {label}
      <input type='number' inputMode='decimal' min={min} max={max} step={step ?? 1} value={Number.isNaN(value) ? '' : value} onChange={(e) => onChange(e.target.value === '' ? NaN : Number(e.target.value))} />
      {hint && <span className='hint'>{hint}</span>}
    </label>
  );
}

export default function SettingsDownloads() {
  const [data, setData] = useState<any>(null);
  const [s, setS] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const take = (r: any) => {
    setData(r);
    setS(r.settings);
  };
  useEffect(() => {
    api('/downloads/settings')
      .then(take)
      .catch((e: Error) => setErr(e.message));
  }, []);

  if (err) return <div className='err'>{err}</div>;
  if (!s) return <div className='muted'>Lade …</div>;

  const set = (patch: any) => setS({ ...s, ...patch });
  const plan = (patch: any) => set({ plan: { ...s.plan, ...patch } });
  const save = async () => {
    setBusy(true);
    try {
      const r = await api<{ settings: any }>('/downloads/settings', { method: 'PUT', body: s });
      setS(r.settings);
      toast('Gespeichert');
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };
  const sabSave = async (body: unknown) => {
    setBusy(true);
    try {
      const r = await api<any>('/downloads/sab', { method: 'PUT', body });
      setData(r);
      toast('In SABnzbd gespeichert');
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };
  const saveButton = (
    <button disabled={busy} onClick={() => void save()}>
      Speichern
    </button>
  );

  return (
    <div className='stack'>
      <div className='card'>
        <h3>Fehlversuche</h3>
        <div className='muted small' style={{ marginBottom: 12 }}>
          Nach so vielen gescheiterten Downloads wird ein Titel nicht mehr überwacht und unter Downloads aufgelistet. Abweichungen je Film oder Serie stellst du im Katalog beim Titel ein.
        </div>
        <div className='lib-grid'>
          <Num label='Versuche je Film' value={s.maxMovie} min={1} max={50} onChange={(v) => set({ maxMovie: v })} />
          <Num label='Versuche je Serienfolge' value={s.maxEpisode} min={1} max={50} onChange={(v) => set({ maxEpisode: v })} />
          <Num label='Staffelpakete' value={s.maxPack} min={0} max={20} onChange={(v) => set({ maxPack: v })} hint='Danach nur noch Einzelfolgen suchen.' />
          <Num label='Wiederholungen je Tag' value={s.dailyRetries} min={0} max={1000} onChange={(v) => set({ dailyRetries: v })} hint='Schont das Limit der Indexer. 0 = unbegrenzt.' />
          <Num label='Erneut versuchen nach Tagen' value={s.retryAfterDays} min={0} max={365} onChange={(v) => set({ retryAfterDays: v })} hint='Für aufgegebene Titel. 0 = nie.' />
        </div>
        {saveButton}
      </div>

      <div className='card'>
        <h3>Fehlende nachts suchen</h3>
        <div className='lib-switch'>
          <Switch on={s.nightly} label='Nachts suchen' onChange={(v) => set({ nightly: v })} />
          <div className='small'>Sucht zwischen 3 und 5 Uhr einen Teil der überwachten Titel ohne Datei, reihum die am längsten nicht gesuchten.</div>
        </div>
        <div className='lib-grid'>
          <Num label='Titel je Nacht' value={s.nightlyCount} min={1} max={100} onChange={(v) => set({ nightlyCount: v })} />
        </div>
        {saveButton}
      </div>

      <div className='card'>
        <h3>Tempolimit</h3>
        <div className='lib-grid'>
          <Num label='Dauerhaft (MB/s)' value={s.speed} min={0} max={1000} step={0.5} onChange={(v) => set({ speed: v })} hint='0 = unbegrenzt' />
        </div>
        <div className='lib-switch'>
          <Switch on={s.plan.on} label='Zeitgesteuertes Limit' onChange={(v) => plan({ on: v })} />
          <div className='small'>Zu bestimmten Zeiten drosseln, etwa abends beim Streamen.</div>
        </div>
        {s.plan.on && (
          <div className='lib-grid'>
            <label className='f'>
              Von
              <input type='time' value={s.plan.from} onChange={(e) => plan({ from: e.target.value })} />
            </label>
            <label className='f'>
              Bis
              <input type='time' value={s.plan.to} onChange={(e) => plan({ to: e.target.value })} />
            </label>
            <Num label='Limit in dieser Zeit (MB/s)' value={s.plan.mbs} min={0.5} max={1000} step={0.5} onChange={(v) => plan({ mbs: v })} />
          </div>
        )}
        {saveButton}
      </div>

      <div className='card'>
        <h3>SABnzbd</h3>
        {!data.sab && <div className='err small'>SABnzbd ist nicht erreichbar: {data.sabError}</div>}
        {data.sab && <Sab key={JSON.stringify(data.sab)} sab={data.sab} busy={busy} onSave={sabSave} />}
      </div>

      <AutoImport />
    </div>
  );
}

function Sab({ sab, busy, onSave }: { sab: any; busy: boolean; onSave: (body: unknown) => Promise<void> }) {
  const [conn, setConn] = useState<Record<string, number>>(() => Object.fromEntries(sab.servers.map((x: any) => [x.name, x.connections])));
  const [free, setFree] = useState<number>(sab.freeGb);
  return (
    <>
      {sab.servers.map((x: any) => (
        <div className='lib-bar' key={x.name}>
          <label className='f' style={{ minWidth: 200 }}>
            Verbindungen · {x.label}
            {!x.enabled && ' (aus)'}
            <input type='number' min={1} max={100} value={conn[x.name] || ''} onChange={(e) => setConn({ ...conn, [x.name]: Number(e.target.value) })} />
          </label>
          <button
            className='ghost'
            disabled={busy || !conn[x.name] || conn[x.name] === x.connections}
            onClick={() => {
              if (window.confirm('Verbindungen auf ' + conn[x.name] + ' ändern? Das Tempo bricht dabei etwa eine Minute lang ein.')) void onSave({ server: x.name, connections: conn[x.name] });
            }}
          >
            Übernehmen
          </button>
        </div>
      ))}
      <div className='lib-switch'>
        <Switch on={sab.preCheck} disabled={busy} label='Vor dem Laden prüfen' onChange={(v) => void onSave({ preCheck: v })} />
        <div className='small'>Vor dem Laden prüfen, ob alle Teile da sind. Unvollständige Releases scheitern dann früher, gute starten etwas später.</div>
      </div>
      <div className='lib-bar'>
        <label className='f' style={{ minWidth: 200 }}>
          Mindestens frei (GB)
          <input type='number' min={0} value={Number.isNaN(free) ? '' : free} onChange={(e) => setFree(e.target.value === '' ? NaN : Number(e.target.value))} />
        </label>
        <button className='ghost' disabled={busy || Number.isNaN(free) || free === sab.freeGb} onClick={() => void onSave({ freeGb: free })}>
          Übernehmen
        </button>
      </div>
    </>
  );
}

function AutoImport() {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    api<{ auto: boolean }>('/downloads/imports')
      .then((r) => setOn(r.auto))
      .catch(() => {});
  }, []);
  return (
    <div className='card'>
      <h3>Automatischer Import</h3>
      <div className='lib-switch'>
        <Switch
          on={on === true}
          disabled={on === null}
          label='Automatisch importieren'
          onChange={(v) =>
            api<{ auto: boolean }>('/downloads/imports/auto', { method: 'PUT', body: { auto: v } })
              .then((r) => setOn(r.auto))
              .catch((e: Error) => toast(e.message, true))
          }
        />
        <div className='small'>
          Importiert Downloads selbst, die Sonarr oder Radarr nur deshalb liegen lassen, weil das Release über die ID zugeordnet wurde. Nur wenn Folge bzw. Film zum Download passen, nichts abgelehnt wird und noch keine Datei
          vorhanden ist. Jeder Import steht im Protokoll.
        </div>
      </div>
    </div>
  );
}
