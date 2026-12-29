import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { fmtBytes } from '../util';
import { Modal, toast } from './actions';

export interface ImportTarget {
  app: 'radarr' | 'sonarr';
  downloadId: string;
}

const NAME = { radarr: 'Radarr', sonarr: 'Sonarr' } as const;
const keyOf = (d: any, f: any) => `${d.app}:${d.downloadId}:${f.path}`;
const filesPath = (i: any, titleId?: number) => `/downloads/imports/files?app=${i.app}&downloadId=${encodeURIComponent(i.downloadId)}` + (titleId ? `&titleId=${titleId}` : '');
const preselect = (d: any): Record<string, boolean> => Object.fromEntries(d.files.map((f: any) => [keyOf(d, f), f.targetIds.length > 0 && !f.existing && f.rejections.length === 0]));

/** Film bzw. Serie selbst wählen, wenn die Erkennung nicht stimmt. */
function TitlePicker({ d, onPick }: { d: any; onPick: (id: number) => void }) {
  const [open, setOpen] = useState(!d.titleId && d.titleId !== undefined);
  const [list, setList] = useState<Array<{ id: number; label: string }> | null>(null);
  const [q, setQ] = useState('');
  useEffect(() => {
    if (!open || list) return;
    api<{ items: Array<{ id: number; label: string }> }>('/downloads/imports/targets?app=' + d.app)
      .then((r) => setList(r.items))
      .catch(() => setList([]));
  }, [open, list, d.app]);
  const what = d.app === 'radarr' ? 'Film' : 'Serie';
  if (!open) {
    return (
      <div className='small'>
        <a
          href='#'
          role='button'
          onClick={(e) => {
            e.preventDefault();
            setOpen(true);
          }}
        >
          {what} stimmt nicht?
        </a>
      </div>
    );
  }
  const shown = (list ?? []).filter((t) => t.id === d.titleId || t.label.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className='imp-title'>
      <input placeholder={what + ' suchen …'} value={q} onChange={(e) => setQ(e.target.value)} />
      <select aria-label={what} value={d.titleId || ''} onChange={(e) => e.target.value && onPick(Number(e.target.value))}>
        <option value=''>{list ? `${what} wählen … (${shown.length})` : 'Lade …'}</option>
        {shown.slice(0, 300).map((t) => (
          <option key={t.id} value={t.id}>
            {t.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Hängende Downloads mit allen Dateien: auswählen und von Radarr/Sonarr importieren lassen. */
export default function ImportDialog({ only, onClose }: { only?: ImportTarget; onClose: () => void }) {
  const [list, setList] = useState<any[] | null>(null);
  const [sel, setSel] = useState<Record<string, boolean>>({});
  const [eps, setEps] = useState<Record<string, number>>({});
  /** Von Hand gewählter Film bzw. Serie je Download */
  const [titles, setTitles] = useState<Record<string, number>>({});
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await api<{ items: any[] }>('/downloads/imports');
      const items = r.items.filter((i) => !only || (i.app === only.app && i.downloadId === only.downloadId));
      const full = await Promise.all(items.map((i) => api<any>(filesPath(i)).catch((e: Error) => ({ ...i, files: [], choices: [], error: e.message }))));
      setSel(Object.assign({}, ...full.map(preselect)));
      setTitles({});
      setList(full);
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [only?.app, only?.downloadId]);
  useEffect(() => void load(), [load]);

  const pickTitle = async (d: any, id: number) => {
    setErr('');
    try {
      const next = await api<any>(filesPath(d, id));
      setTitles((t) => ({ ...t, [d.app + d.downloadId]: id }));
      setEps({});
      setSel((s) => ({ ...s, ...preselect(next) }));
      setList((l) => (l ?? []).map((x) => (x.app === d.app && x.downloadId === d.downloadId ? next : x)));
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const idsOf = (d: any, f: any): number[] => {
    const chosen = eps[keyOf(d, f)];
    if (chosen === undefined) return f.targetIds;
    return chosen ? [chosen] : [];
  };
  const all = (list ?? []).flatMap((d) => d.files.map((f: any) => ({ d, f, key: keyOf(d, f), ids: idsOf(d, f) })));
  const usable = all.filter((x) => x.ids.length > 0);
  const chosen = usable.filter((x) => sel[x.key]);

  const run = async () => {
    setBusy(true);
    setErr('');
    let failed = false;
    for (const d of list ?? []) {
      const files = chosen.filter((x) => x.d === d).map((x) => ({ path: x.f.path, episodeIds: d.app === 'sonarr' ? x.ids : undefined }));
      if (files.length === 0) continue;
      try {
        const r = await api<{ done: boolean; message: string }>('/downloads/imports', { method: 'POST', body: { app: d.app, downloadId: d.downloadId, files, titleId: titles[d.app + d.downloadId] } });
        toast(r.message);
      } catch (e) {
        failed = true;
        setErr(`${d.title}: ${(e as Error).message}`);
      }
    }
    setBusy(false);
    if (failed) await load();
    else onClose();
  };

  return (
    <Modal
      title='Manuell importieren'
      onClose={onClose}
      footer={
        <>
          <label className='ax-chk inline imp-all'>
            <input
              type='checkbox'
              disabled={usable.length === 0}
              checked={usable.length > 0 && chosen.length === usable.length}
              onChange={(e) => setSel(Object.fromEntries(usable.map((x) => [x.key, e.target.checked])))}
            />
            <span>Alle auswählen</span>
          </label>
          <button className='ghost' onClick={onClose}>
            Abbrechen
          </button>
          <button disabled={chosen.length === 0 || busy} onClick={() => void run()}>
            {busy ? 'Importiert …' : `${chosen.length} ${chosen.length === 1 ? 'Datei' : 'Dateien'} importieren`}
          </button>
        </>
      }
    >
      {err && <div className='err small'>{err}</div>}
      {!list && !err && <div className='muted small'>Lese die Dateien …</div>}
      {list?.length === 0 && <div className='muted small'>Gerade wartet kein Download auf einen Import.</div>}
      {list?.map((d) => (
        <section className='imp' key={d.app + d.downloadId}>
          <div>
            <b>{d.title}</b> <span className='muted small'>{d.app === 'radarr' ? 'Film' : 'Serie'}</span>
            <div className='imp-name muted'>{d.release}</div>
          </div>
          <div className='imp-note'>
            {d.idOnly ? `${NAME[d.app as 'radarr' | 'sonarr']} hat das Release nur über die ID zugeordnet und importiert es deshalb nicht selbst.` : d.messages.join(' · ')}
          </div>
          {d.error && <div className='imp-note bad'>{d.error}</div>}
          {!d.error && <TitlePicker d={d} onPick={(id) => void pickTitle(d, id)} />}
          {d.files.map((f: any) => {
            const key = keyOf(d, f);
            const ids = idsOf(d, f);
            const existing = d.app === 'sonarr' ? d.choices.some((c: any) => ids.includes(c.id) && c.existing) : f.existing;
            return (
              <div className='ax-li' key={key}>
                <label className='ax-chk inline'>
                  <input type='checkbox' disabled={ids.length === 0} checked={ids.length > 0 && !!sel[key]} onChange={(e) => setSel({ ...sel, [key]: e.target.checked })} />
                  <span className='imp-name'>{f.name}</span>
                </label>
                {d.app === 'sonarr' && f.targetIds.length <= 1 ? (
                  <select
                    aria-label='Folge'
                    value={ids[0] ?? ''}
                    onChange={(e) => {
                      setEps({ ...eps, [key]: Number(e.target.value) });
                      setSel({ ...sel, [key]: !!e.target.value });
                    }}
                  >
                    <option value=''>Folge wählen …</option>
                    {d.choices.map((c: any) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                        {c.existing ? ' (Datei vorhanden)' : ''}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className='small'>{f.targets.join(', ') || 'Nicht erkannt'}</div>
                )}
                <div className='imp-facts small muted'>
                  <span>{f.quality ?? 'Qualität unbekannt'}</span>
                  <span>{f.languages.join(', ') || 'Sprache unbekannt'}</span>
                  <span>{fmtBytes(f.size)}</span>
                  {f.releaseGroup && <span>{f.releaseGroup}</span>}
                </div>
                {existing && <div className='imp-note'>Es gibt schon eine Datei, sie wird ersetzt.</div>}
                {f.rejections.map((r: string) => (
                  <div className='imp-note bad' key={r}>
                    {r}
                  </div>
                ))}
              </div>
            );
          })}
        </section>
      ))}
    </Modal>
  );
}
