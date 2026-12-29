import { useEffect, useState, type ReactNode } from 'react';
import { api } from '../api';
import { fmtDateTime } from '../util';
import { Modal, canWrite, toast } from './actions';
import './library.css';

/** Werkzeuge je Titel im Katalog: Versuchsgrenze, Verlauf, Profil und Ordner, Dateien. */

export function ReplaceDialog({ mediaId, label, episodeId, onClose, onDone }: { mediaId: number; label: string; episodeId?: number; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      const r = await api<{ blocked: boolean }>(`/media/${mediaId}/replace`, { method: 'POST', body: episodeId ? { episodeId } : {} });
      toast(r.blocked ? 'Datei gelöscht, Release gesperrt, Suche läuft' : 'Datei gelöscht, Suche läuft. Das Release ließ sich nicht sperren (nicht im Verlauf).');
      onDone();
      onClose();
    } catch (e) {
      toast((e as Error).message, true);
      setBusy(false);
    }
  };
  return (
    <Modal
      title='Datei ersetzen'
      onClose={onClose}
      footer={
        <>
          <button className='ghost' onClick={onClose}>
            Abbrechen
          </button>
          <button className='danger solid' disabled={busy} onClick={() => void go()}>
            {busy ? 'Läuft …' : 'Löschen und neu suchen'}
          </button>
        </>
      }
    >
      <p style={{ marginTop: 0 }}>
        <b>{label}</b>
      </p>
      <p className='muted small'>
        Die vorhandene Datei wird gelöscht, ihr Release gesperrt und ein anderes gesucht. Das lässt sich nicht rückgängig machen. Findet sich nichts Neues, bleibt der Titel ohne Datei.
      </p>
    </Modal>
  );
}

function Lazy<T>({ title, path, children }: { title: string; path: string; children: (data: T, reload: () => void) => ReactNode }) {
  const [data, setData] = useState<T | null>(null);
  const [err, setErr] = useState('');
  const load = () => {
    api<T>(path)
      .then((r) => {
        setData(r);
        setErr('');
      })
      .catch((e: Error) => setErr(e.message));
  };
  return (
    <details
      onToggle={(e) => {
        if (e.currentTarget.open && !data) load();
      }}
    >
      <summary>{title}</summary>
      <div>
        {err && <div className='err small'>{err}</div>}
        {!data && !err && <div className='muted small'>Lade …</div>}
        {data && children(data, load)}
      </div>
    </details>
  );
}

function Limit({ mediaId }: { mediaId: number }) {
  const [v, setV] = useState<{ max: number | null; fallback: number } | null>(null);
  const [own, setOwn] = useState('');
  useEffect(() => {
    api<{ max: number | null; fallback: number }>(`/media/${mediaId}/limit`)
      .then((r) => {
        setV(r);
        setOwn(r.max ? String(r.max) : '');
      })
      .catch(() => setV(null));
  }, [mediaId]);
  const [mode, setMode] = useState<'' | 'own'>('');
  if (!v) return null;
  const current = mode === 'own' || (v.max !== null && v.max > 0) ? 'own' : v.max === 0 ? 'none' : 'default';
  const save = (max: number | null) =>
    api(`/media/${mediaId}/limit`, { method: 'PUT', body: { max } })
      .then(() => {
        setV({ ...v, max });
        setMode('');
        toast('Versuchsgrenze gespeichert');
      })
      .catch((e: Error) => toast(e.message, true));
  return (
    <div className='lib-bar'>
      <span className='small'>Fehlversuche</span>
      <select
        aria-label='Versuchsgrenze'
        value={current}
        onChange={(e) => {
          if (e.target.value === 'own') {
            setMode('own');
            setOwn(String(v.fallback));
          } else void save(e.target.value === 'none' ? 0 : null);
        }}
      >
        <option value='default'>Standard ({v.fallback})</option>
        <option value='own'>Eigener Wert</option>
        <option value='none'>Unbegrenzt</option>
      </select>
      {current === 'own' && (
        <>
          <input type='number' min={1} max={50} value={own} onChange={(e) => setOwn(e.target.value)} style={{ width: 80 }} aria-label='Eigener Wert' />
          <button className='ghost' disabled={!(Number(own) >= 1 && Number(own) <= 50)} onClick={() => void save(Number(own))}>
            Speichern
          </button>
        </>
      )}
    </div>
  );
}

function History({ data }: { data: any }) {
  if (data.items.length === 0) return <div className='muted small'>Noch keine Einträge.</div>;
  return (
    <div>
      {data.items.map((h: any, i: number) => (
        <div className='lib-row' key={i}>
          <div className='tx small'>
            <b className={h.type === 'downloadFailed' ? 'err' : ''}>{h.label}</b> {h.episode}
            <div className='muted'>{[fmtDateTime(h.date), h.quality, h.indexer].filter(Boolean).join(' · ')}</div>
            <div className='lib-path muted'>{h.release}</div>
            {h.message && <div className={h.type === 'downloadFailed' ? 'err' : 'muted'}>{h.message}</div>}
          </div>
        </div>
      ))}
      {data.total > data.items.length && <div className='muted small'>Die neuesten {data.items.length} von {data.total}.</div>}
    </div>
  );
}

function TitleSettings({ mediaId, data, reload, onChanged }: { mediaId: number; data: any; reload: () => void; onChanged: () => void }) {
  const [v, setV] = useState<any>(data);
  const [move, setMove] = useState(true);
  const [busy, setBusy] = useState(false);
  useEffect(() => setV(data), [data]);
  const save = async () => {
    if (v.root !== data.root && !window.confirm(move ? 'Ordner ändern und die Dateien dorthin verschieben?' : 'Ordner ändern, ohne die Dateien zu verschieben?')) return;
    setBusy(true);
    try {
      const r = await api<{ changed: string[] }>(`/media/${mediaId}/settings`, {
        method: 'PUT',
        body: { profileId: v.profileId, root: v.root, moveFiles: move, ...(v.app === 'sonarr' ? { seriesType: v.seriesType, monitorNewItems: v.monitorNewItems } : {}) },
      });
      toast(r.changed.length ? 'Geändert: ' + r.changed.join(', ') : 'Nichts zu ändern');
      reload();
      onChanged();
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className='lib-grid'>
        <label className='f'>
          Qualitätsprofil
          <select value={v.profileId} onChange={(e) => setV({ ...v, profileId: Number(e.target.value) })}>
            {v.profiles.map((p: any) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className='f'>
          Medienordner
          <select value={v.root} onChange={(e) => setV({ ...v, root: e.target.value })}>
            {[...new Set<string>([v.root, ...v.roots])].map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>
        {v.app === 'sonarr' && (
          <label className='f'>
            Serientyp
            <select value={v.seriesType} onChange={(e) => setV({ ...v, seriesType: e.target.value })}>
              <option value='standard'>Standard</option>
              <option value='anime'>Anime</option>
              <option value='daily'>Täglich</option>
            </select>
          </label>
        )}
      </div>
      {v.app === 'sonarr' && (
        <label className='ax-chk inline'>
          <input type='checkbox' checked={v.monitorNewItems} onChange={(e) => setV({ ...v, monitorNewItems: e.target.checked })} />
          <span>Neue Staffeln überwachen</span>
        </label>
      )}
      {v.root !== data.root && (
        <label className='ax-chk inline'>
          <input type='checkbox' checked={move} onChange={(e) => setMove(e.target.checked)} />
          <span>Dateien verschieben</span>
        </label>
      )}
      <div style={{ marginTop: 10 }}>
        <button disabled={busy} onClick={() => void save()}>
          Speichern
        </button>
      </div>
    </>
  );
}

function Rename({ mediaId, data, reload }: { mediaId: number; data: any; reload: () => void }) {
  const [busy, setBusy] = useState(false);
  if (data.items.length === 0) return <div className='muted small'>Alle Dateinamen passen. Ist das Umbenennen in Radarr/Sonarr abgeschaltet, wird hier nie etwas angezeigt.</div>;
  const go = async () => {
    if (!window.confirm(data.items.length + ' Datei(en) umbenennen?')) return;
    setBusy(true);
    try {
      await api(`/media/${mediaId}/rename`, { method: 'POST', body: { files: data.items.map((i: any) => i.fileId) } });
      toast('Umbenennen gestartet');
      setTimeout(reload, 4000);
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {data.items.map((i: any) => (
        <div className='lib-row' key={i.fileId}>
          <div className='tx lib-path'>
            <div className='muted'>{i.from}</div>
            <div>→ {i.to}</div>
          </div>
        </div>
      ))}
      <button disabled={busy} onClick={() => void go()}>
        {data.items.length} umbenennen
      </button>
    </>
  );
}

export default function TitleTools({ mediaId, title, role, app, hasFile, onChanged }: { mediaId: number; title: string; role: string; app: 'radarr' | 'sonarr'; hasFile: boolean; onChanged: () => void }) {
  const write = canWrite(role);
  const admin = role === 'admin';
  const [repl, setRepl] = useState(false);
  const rescan = () =>
    api(`/media/${mediaId}/rescan`, { method: 'POST' })
      .then(() => toast('Wird neu eingelesen'))
      .catch((e: Error) => toast(e.message, true));
  return (
    <div className='lib-tools' style={{ marginTop: 14 }}>
      {write && <Limit mediaId={mediaId} />}
      {write && (
        <div className='lib-bar'>
          <button className='ghost' onClick={() => void rescan()}>
            Neu einlesen
          </button>
          {admin && app === 'radarr' && hasFile && (
            <button className='ghost' onClick={() => setRepl(true)}>
              Datei ersetzen …
            </button>
          )}
        </div>
      )}
      <Lazy<any> title='Verlauf' path={`/media/${mediaId}/history`}>
        {(data) => <History data={data} />}
      </Lazy>
      {admin && (
        <Lazy<any> title='Profil und Ordner' path={`/media/${mediaId}/settings`}>
          {(data, reload) => <TitleSettings mediaId={mediaId} data={data} reload={reload} onChanged={onChanged} />}
        </Lazy>
      )}
      {admin && (
        <Lazy<any> title='Dateien umbenennen' path={`/media/${mediaId}/rename`}>
          {(data, reload) => <Rename mediaId={mediaId} data={data} reload={reload} />}
        </Lazy>
      )}
      {repl && <ReplaceDialog mediaId={mediaId} label={title} onClose={() => setRepl(false)} onDone={onChanged} />}
    </div>
  );
}
