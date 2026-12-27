import { useEffect, useState } from 'react';
import { api, type Me } from '../api';
import qrcode from '../vendor/qrcode.mjs';
import { Switch, toast } from './actions';
import './mfa.css';

interface Status {
  enabled: boolean;
  recoveryLeft: number;
  requireAdmins: boolean;
}

/** QR-Code als SVG, erzeugt im Browser: Der Schlüssel verlässt Managarr nicht. */
function Qr({ text }: { text: string }) {
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
  return (
    <svg className='mfa-qr' viewBox={`0 0 ${n + 8} ${n + 8}`} role='img' aria-label='QR-Code für die Authenticator-App' shapeRendering='crispEdges'>
      <rect width={n + 8} height={n + 8} fill='#fff' />
      <path d={d} fill='#000' />
    </svg>
  );
}

export default function MfaCard({ me, onDone }: { me: Me; onDone?: () => void }) {
  const [st, setSt] = useState<Status | null>(null);
  const [setup, setSetup] = useState<{ secret: string; url: string } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');

  const load = () => {
    api<Status>('/auth/mfa')
      .then(setSt)
      .catch((e: Error) => setErr(e.message));
  };
  useEffect(load, []);

  const call = async <T,>(path: string, body?: unknown): Promise<T | null> => {
    setErr('');
    try {
      return await api<T>(path, { method: 'POST', body: body ?? {} });
    } catch (e) {
      setErr((e as Error).message);
      return null;
    }
  };
  const start = async () => setSetup(await call<{ secret: string; url: string }>('/auth/mfa/setup'));
  const confirm = async () => {
    const r = await call<{ codes: string[] }>('/auth/mfa/confirm', { code });
    if (!r) return;
    setCodes(r.codes);
    setSetup(null);
    setCode('');
    load();
  };
  const disable = async () => {
    if (!(await call('/auth/mfa/disable', { code }))) return;
    setCode('');
    toast('MFA abgeschaltet');
    load();
  };

  return (
    <div className='card form' style={{ maxWidth: 'none' }}>
      <h3>Zweiter Faktor (Authenticator-App)</h3>
      {codes ? (
        <>
          <div className='ok'>MFA ist eingeschaltet.</div>
          <p className='muted small'>Wiederherstellungscodes: Jeder gilt einmal, falls das Handy fehlt. Sie werden nur jetzt angezeigt, bitte sicher ablegen.</p>
          <pre className='mfa-codes'>{codes.join('\n')}</pre>
          <div className='row'>
            <button type='button' className='ghost' onClick={() => void navigator.clipboard?.writeText(codes.join('\n')).then(() => toast('Kopiert'))}>
              Kopieren
            </button>
            <button
              type='button'
              onClick={() => {
                setCodes(null);
                onDone?.();
              }}
            >
              Gespeichert, weiter
            </button>
          </div>
        </>
      ) : setup ? (
        <form
          className='form'
          onSubmit={(e) => {
            e.preventDefault();
            void confirm();
          }}
        >
          <p className='muted small'>QR-Code mit der Authenticator-App scannen, dann den angezeigten 6-stelligen Code eingeben.</p>
          <Qr text={setup.url} />
          <div className='small muted mfa-secret'>
            Manuell: <code>{setup.secret}</code>
          </div>
          <label className='f'>
            Code
            <input value={code} onChange={(e) => setCode(e.target.value)} inputMode='numeric' autoComplete='one-time-code' maxLength={7} autoFocus />
          </label>
          <div className='row'>
            <button disabled={code.replace(/\s/g, '').length !== 6}>Einschalten</button>
            <button type='button' className='ghost' onClick={() => setSetup(null)}>
              Abbrechen
            </button>
          </div>
        </form>
      ) : !st ? (
        <div className='muted'>Lade …</div>
      ) : st.enabled ? (
        <>
          <div>
            <span className='chip on'>Eingeschaltet</span> <span className='muted small'>{st.recoveryLeft} Wiederherstellungscodes übrig</span>
          </div>
          {me.role === 'admin' && st.requireAdmins ? (
            <p className='muted small'>Für Admins ist MFA Pflicht.</p>
          ) : (
            <form
              className='form'
              onSubmit={(e) => {
                e.preventDefault();
                void disable();
              }}
            >
              <label className='f'>
                Code aus der App oder Wiederherstellungscode
                <input value={code} onChange={(e) => setCode(e.target.value)} autoComplete='one-time-code' />
              </label>
              <div>
                <button className='danger' disabled={code.length < 6}>
                  MFA abschalten
                </button>
              </div>
            </form>
          )}
        </>
      ) : (
        <>
          <p className='muted small'>Nach der Anmeldung fragt Managarr zusätzlich nach einem Code aus deiner Authenticator-App. Das gilt für lokale Konten, Jellyfin und Microsoft.</p>
          <div>
            <button type='button' onClick={() => void start()}>
              MFA einrichten
            </button>
          </div>
        </>
      )}
      {err && <div className='err'>{err}</div>}
    </div>
  );
}

/** Admin: MFA für Admins zur Pflicht machen. */
export function MfaPolicy() {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    api<Status>('/auth/mfa')
      .then((s) => setOn(s.requireAdmins))
      .catch(() => undefined);
  }, []);
  const change = (v: boolean) => {
    api('/auth/mfa/policy', { method: 'PUT', body: { requireAdmins: v } })
      .then(() => setOn(v))
      .catch((e: Error) => toast(e.message, true));
  };
  if (on === null) return null;
  return (
    <div className='card'>
      <div className='mfa-policy'>
        <div>
          <h3>MFA für Admins verpflichtend</h3>
          <p className='muted small'>Admins ohne zweiten Faktor müssen ihn nach der nächsten Anfrage einrichten, bevor sie weiterarbeiten können.</p>
        </div>
        <Switch on={on} onChange={change} label='MFA für Admins verpflichtend' />
      </div>
    </div>
  );
}
