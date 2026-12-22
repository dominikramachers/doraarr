from patch_server import rep

W = 'apps/web/src/'
P = W+'pages/'

rep(W+'api.ts', "  role: 'admin' | 'manager' | 'viewer';\n}", "  role: 'admin' | 'manager' | 'viewer';\n  mustSetupMfa?: boolean;\n}")

p = W+'App.tsx'
rep(p, "import { Toasts }", "import MfaCard from './pages/Mfa';\nimport { Toasts }")
rep(p, "  const name = me.displayName || me.username;\n", """  const name = me.displayName || me.username;
  if (me.mustSetupMfa) {
    return (
      <div className='center'>
        <div style={{ width: 'min(460px, 100%)', display: 'grid', gap: 12 }}>
          <p className='muted'>Für Admins ist ein zweiter Faktor Pflicht. Richte ihn ein, um weiterzuarbeiten.</p>
          <MfaCard me={me} onDone={load} />
          <button className='ghost' onClick={logout}>
            Abmelden
          </button>
        </div>
        <Toasts />
      </div>
    );
  }
""")

p = P+'Login.tsx'
rep(p, "  const [via, setVia] = useState<'local' | 'jellyfin'>('local');\n", "  const [via, setVia] = useState<'local' | 'jellyfin'>('local');\n  const [step, setStep] = useState(() => new URLSearchParams(location.search).has('mfa'));\n  const [code, setCode] = useState('');\n")
rep(p, "    const e = new URLSearchParams(location.search).get('sso_error');", "    if (new URLSearchParams(location.search).has('mfa')) history.replaceState(null, '', location.pathname + location.hash);\n    const e = new URLSearchParams(location.search).get('sso_error');")
rep(p, ".then(() => onLogin())\n      .catch", ".then((r) => {\n        if (!r?.mfa) return onLogin();\n        setPassword('');\n        setCode('');\n        setStep(true);\n      })\n      .catch")
rep(p, "  const jf = prov.jellyfin", """  const verify = () => {
    setBusy(true);
    setError('');
    api('/auth/mfa/verify', { method: 'POST', body: { code } })
      .then(() => onLogin())
      .catch((e) => setError(e.message))
      .finally(() => setBusy(false));
  };
  const jf = prov.jellyfin""")
rep(p, "          {prov.microsoft && (\n", """          {step && (
            <form
              className='form'
              onSubmit={(e) => {
                e.preventDefault();
                verify();
              }}
            >
              <label className='f'>
                Code aus der Authenticator-App
                <input value={code} onChange={(e) => setCode(e.target.value)} autoComplete='one-time-code' autoFocus />
                <span className='hint'>Ohne Handy: einen Wiederherstellungscode eingeben.</span>
              </label>
              {error && <div className='err'>{error}</div>}
              <button disabled={busy || code.length < 6}>Bestätigen</button>
              <button
                type='button'
                className='ghost'
                onClick={() => {
                  setStep(false);
                  setError('');
                }}
              >
                Zurück
              </button>
            </form>
          )}
          {!step && prov.microsoft && (
""")
rep(p, "          <form\n            className='form'\n            onSubmit={(e) => {\n              e.preventDefault();\n              submit();", "          {!step && (\n          <form\n            className='form'\n            onSubmit={(e) => {\n              e.preventDefault();\n              submit();")
rep(p, "<button disabled={busy || !username || !password}>Anmelden</button>\n          </form>", "<button disabled={busy || !username || !password}>Anmelden</button>\n          </form>\n          )}")

p = P+'Account.tsx'
rep(p, "import { MsLogo } from './ssoui';", "import { MsLogo } from './ssoui';\nimport MfaCard from './Mfa';")
rep(p, "      {!acc ? <div className='muted'>Lade …</div> : acc.kind === 'local' ? <LocalPassword /> : <Elsewhere acc={acc} />}\n", "      <div className='stack'>\n        {!acc ? <div className='muted'>Lade …</div> : acc.kind === 'local' ? <LocalPassword /> : <Elsewhere acc={acc} />}\n        <MfaCard me={me} />\n      </div>\n")

p = P+'Settings.tsx'
rep(p, "import Notifications from './Notifications';", "import Notifications from './Notifications';\nimport { MfaPolicy } from './Mfa';")
rep(p, "              <JellyfinAddress />\n", "              <JellyfinAddress />\n              <MfaPolicy />\n")
rep(p, "{u.disabled ? <span className='chip'>gesperrt</span> : null}\n", "{u.disabled ? <span className='chip'>gesperrt</span> : null}\n                {u.mfa ? <span className='chip on'>MFA</span> : null}\n")
rep(p, "              {u.id !== me.id && (\n                <button className='danger' onClick={() => remove(u)}>", """              {u.id !== me.id && u.mfa ? (
                <button
                  className='ghost'
                  onClick={() => {
                    if (confirm('MFA von ' + u.username + ' zurücksetzen? Die Person wird abgemeldet.'))
                      api('/users/' + u.id + '/mfa', { method: 'DELETE' })
                        .then(load)
                        .catch((e) => setMsg(e.message));
                  }}
                >
                  MFA zurücksetzen
                </button>
              ) : null}
              {u.id !== me.id && (
                <button className='danger' onClick={() => remove(u)}>""")

p = P+'Notifications.tsx'
rep(p, "import { Seg } from './ssoui';", "import { Seg } from './ssoui';\nimport MailChips, { mailsValid } from './Chips';")
rep(p, """          <label className='f'>
            Empfänger
            <input value={cfg.email.to} onChange={(e) => mail({ to: e.target.value })} placeholder='du@example.org (mehrere mit Komma)' autoComplete='off' />
          </label>""", """          <div className='f'>
            Empfänger
            <MailChips value={cfg.email.to} onChange={(to) => mail({ to })} />
          </div>""")
rep(p, "disabled={busy !== ''} onClick={() => void test('email')}", "disabled={busy !== '' || !mailsValid(cfg.email.to)} onClick={() => void test('email')}")
rep(p, "disabled={busy !== ''} onClick={() => void saveClick()}", "disabled={busy !== '' || !mailsValid(cfg.email.to)} onClick={() => void saveClick()}")

p = P+'Cleanup.tsx'
rep(p, "'managed', 'monitored'] as const;", "'managed', 'monitored', 'maxRes', 'duplicates', 'ended'] as const;")
rep(p, "notPlayedDays: '', managed: '', monitored: '' };", "notPlayedDays: '', managed: '', monitored: '', maxRes: '', duplicates: '', ended: '' };")
rep(p, "  monitored: boolean | null;\n}", "  monitored: boolean | null;\n  versions: number | null;\n  resolution: number | null;\n}")
rep(p, "  { id: 'custom',", """  { id: 'dupes', name: 'Duplikate', text: 'Filme, die mehrfach vorhanden sind. Nur zum Prüfen: Löschen würde den ganzen Film entfernen, überzählige Versionen bitte in Jellyfin entfernen.', f: { kind: 'movie', duplicates: 'yes' } },
  { id: 'lowq', name: 'Niedrige Qualität', text: 'Höchstens 720p und in Radarr/Sonarr verwaltet. Statt zu löschen kannst du eine Suche nach Besserem starten.', f: { maxRes: '720', managed: 'yes' } },
  { id: 'ended', name: 'Beendete Serien', text: 'Beendet und seit einem Jahr nicht gesehen.', f: { kind: 'series', ended: 'yes', notPlayedDays: '365' } },
  { id: 'custom',""")
rep(p, "  const current = TEMPLATES.find((t) => t.id === tpl);", """  const current = TEMPLATES.find((t) => t.id === tpl);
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
  };""")
rep(p, """        <label className='f'>
          Überwacht
""", """        <label className='f'>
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
""")
rep(p, "{admin && items.length > 0 && (", "{admin && !dupes && items.length > 0 && (")
rep(p, "{admin && <input type='checkbox' checked={sel.has(i.id)}", "{admin && !dupes && <input type='checkbox' checked={sel.has(i.id)}")
rep(p, "{i.monitored ? ' · überwacht' : ''}", "{i.monitored ? ' · überwacht' : ''}\n                  {i.resolution ? ' · ' + (i.resolution === 480 ? 'SD' : i.resolution + 'p') : ''}\n                  {i.versions && i.versions > 1 ? ` · ${i.versions} Versionen` : ''}")
rep(p, "      {admin && chosen.length > 0 && !dlg && (", "      {admin && !dupes && chosen.length > 0 && !dlg && (")
rep(p, "            <button className='danger solid' onClick={() => setDlg(true)}>", "            {f.maxRes !== '' && (\n              <button onClick={() => void search()}>Suche nach Besserem</button>\n            )}\n            <button className='danger solid' onClick={() => setDlg(true)}>")

p = P+'Audit.tsx'
rep(p, "  'request.bulk.decline': 'Anfragen abgelehnt',\n", """  'request.bulk.decline': 'Anfragen abgelehnt',
  'notify.send': 'Benachrichtigung gesendet',
  'notify.test': 'Benachrichtigung getestet',
  'notify.settings': 'Benachrichtigungen eingestellt',
  'cleanup.rule.save': 'Aufräum-Regel gespeichert',
  'cleanup.rule.delete': 'Aufräum-Regel gelöscht',
  'cleanup.rule.check': 'Aufräum-Regel geprüft',
  'calendar.request': 'Titel aus dem Kalender angefragt',
  'hygiene.seerr-reset': 'Seerr-Einträge zurückgesetzt',
  'mfa.anmeldung': 'Zweiter Faktor geprüft',
  'mfa.ein': 'MFA eingeschaltet',
  'mfa.aus': 'MFA abgeschaltet',
  'mfa.zuruecksetzen': 'MFA zurückgesetzt',
  'mfa.pflicht': 'MFA-Pflicht für Admins geändert',
""")

p = P+'actions.tsx'
rep(p, "  const [state, setState] = useState<Record<string, 'busy' | 'done'>>({});\n\n  useEffect(() => {\n    const p = new URLSearchParams();", """  const [state, setState] = useState<Record<string, 'busy' | 'done'>>({});
  const [blockedNames, setBlockedNames] = useState<string[]>([]);
  // Staffel oder Folge gibt es nur bei Serien
  const arr = seasonNumber !== undefined || episodeId ? 'sonarr' : 'radarr';

  useEffect(() => {
    api<Record<string, { indexers?: Array<{ name: string; blocked: boolean }> } | null>>('/indexers')
      .then((r) => setBlockedNames((r[arr]?.indexers ?? []).filter((i) => i.blocked).map((i) => i.name)))
      .catch(() => undefined);
  }, [arr]);

  useEffect(() => {
    const p = new URLSearchParams();""")
rep(p, "      {err && <div className='err'>{err}</div>}\n      {items && (\n        <>\n          <div className='filters' style={{ marginBottom: 12 }}>", "      {blockedNames.length > 0 && <div className='ax-warn'>Gerade gesperrt: {blockedNames.join(', ')}. Die Ergebnisse können unvollständig sein.</div>}\n      {err && <div className='err'>{err}</div>}\n      {items && (\n        <>\n          <div className='filters' style={{ marginBottom: 12 }}>")
