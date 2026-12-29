# Einmalige Änderungen an bestehenden Dateien; läuft im Screenshot-Workflow und löscht sich danach.
import re

failed = []


def patch(path, old, new):
    with open(path, encoding='utf-8') as f:
        text = f.read()
    if text.count(old) != 1:
        failed.append(f'{path}: {text.count(old)}x {old[:70]!r}')
        return
    with open(path, 'w', encoding='utf-8') as f:
        f.write(text.replace(old, new))


# ---- Server ----
patch('apps/server/src/db.ts', r'''  reset_at TEXT NOT NULL DEFAULT ''
);
`,
];''', r'''  reset_at TEXT NOT NULL DEFAULT ''
);
`,
  // Abweichende Versuchsgrenze je Titel und Merker der nächtlichen Suche
  `
CREATE TABLE dl_limits (app TEXT NOT NULL, media_id INTEGER NOT NULL, max INTEGER NOT NULL, PRIMARY KEY (app, media_id));
CREATE TABLE dl_searched (app TEXT NOT NULL, media_id INTEGER NOT NULL, at TEXT NOT NULL, PRIMARY KEY (app, media_id));
`,
];''')

P = 'apps/server/src/index.ts'
patch(P, "import { importRoutes } from './routes/imports.js';\n", "import { importRoutes } from './routes/imports.js';\nimport { libraryRoutes } from './routes/library.js';\n")
patch(P, '  await app.register(importRoutes);\n', '  await app.register(importRoutes);\n  await app.register(libraryRoutes);\n')

P = 'apps/server/src/actions.ts'
patch(P, "import { api, isReady } from './connectors/index.js';\n", "import { api, isReady } from './connectors/index.js';\nimport { seriesAddFields } from './limits-util.js';\n")
patch(P, '''  search: boolean;
}): Promise<{ id: number; title: string }> {''', '''  search: boolean;
  monitor?: string;
  monitorNewItems?: boolean;
  seriesType?: string;
}): Promise<{ id: number; title: string }> {''')
patch(P, '''          seasonFolder: true,
          addOptions: { monitor: 'all', searchForMissingEpisodes: p.search, searchForCutoffUnmetEpisodes: false },
''', '''          seasonFolder: true,
          ...seriesAddFields(p),
''')

patch('apps/server/src/routes/actions.ts', '''      search: b.search === true,
    };''', '''      search: b.search === true,
      ...(typeof b.monitor === 'string' ? { monitor: b.monitor } : {}),
      ...(typeof b.monitorNewItems === 'boolean' ? { monitorNewItems: b.monitorNewItems } : {}),
      ...(typeof b.seriesType === 'string' ? { seriesType: b.seriesType } : {}),
    };''')

# ---- Einstellungen ----
P = 'apps/web/src/pages/Settings.tsx'
patch(P, "import Audit from './Audit';\n", "import Audit from './Audit';\nimport SettingsDownloads from './SettingsDownloads';\n")
patch(P, "import { Switch, toast } from './actions';\n", '')
patch(P, "| 'konnektoren' | 'anmeldung'", "| 'konnektoren' | 'downloads' | 'anmeldung'")
patch(P, "  anmeldung: { label: 'Anmeldung',", "  downloads: { label: 'Downloads', d: 'Versuche und Tempo', icon: 'download', lead: 'Wie oft Managarr nach einem Fehlschlag neu sucht, wie schnell SABnzbd lädt und was automatisch passiert.' },\n  anmeldung: { label: 'Anmeldung',")
patch(P, "['konto', 'konnektoren', 'anmeldung',", "['konto', 'konnektoren', 'downloads', 'anmeldung',")
patch(P, "          {admin && tab === 'anmeldung' && (", "          {admin && tab === 'downloads' && <SettingsDownloads />}\n          {admin && tab === 'anmeldung' && (")
patch(P, '      <AutoImport />\n\n', '')
with open(P, encoding='utf-8') as f:
    text = f.read()
text, n = re.subn(r'function AutoImport\(\) \{.*?\n(?=function System\(\) \{)', '', text, flags=re.S)
if n != 1:
    failed.append(P + ': AutoImport')
with open(P, 'w', encoding='utf-8') as f:
    f.write(text)

# ---- Warteschlange ----
P = 'apps/web/src/pages/QueuePanel.tsx'
patch(P, '''export default function QueuePanel({ q, sab, onRemove, onImport }: { q: any; sab: any; onRemove: ((t: QueueTarget) => void) | null; onImport: ((t: ImportTarget | null) => void) | null }) {''', '''export default function QueuePanel({
  q,
  sab,
  attempts,
  order,
  onTop,
  onRemove,
  onImport,
}: {
  q: any;
  sab: any;
  /** Je Download: der wievielte Versuch */
  attempts: Record<string, { attempt: number; max: number }>;
  /** Reihenfolge in SABnzbd */
  order: string[];
  onTop: ((downloadId: string) => void) | null;
  onRemove: ((t: QueueTarget) => void) | null;
  onImport: ((t: ImportTarget | null) => void) | null;
}) {''')
patch(P, '  const films: any[] = rad?.items ?? [];\n', '''  const pos = (id: string) => {
    const n = order.indexOf(id);
    return n < 0 ? order.length : n;
  };
  const films: any[] = [...(rad?.items ?? [])].sort((a, b) => pos(a.downloadId) - pos(b.downloadId));
  const extra = (id: string) => {
    const a = attempts[id];
    return (
      <>
        {a ? ` · Versuch ${a.attempt} von ${a.max || '∞'}` : ''}
        {onTop && order.indexOf(id) > 0 && (
          <>
            {' · '}
            <a
              href='#'
              role='button'
              onClick={(e) => {
                e.preventDefault();
                onTop(id);
              }}
            >
              Nach oben
            </a>
          </>
        )}
      </>
    );
  };
''')
patch(P, '''            {stateText(it) ? ' · ' + stateText(it) : ''}
          </div>''', '''            {stateText(it) ? ' · ' + stateText(it) : ''}
            {extra(it.downloadId)}
          </div>''')
patch(P, '''{d.episodes.length > 1 ? ' · Paket mit ' + d.episodes.length + ' Folgen' : ''}''', '''{d.episodes.length > 1 ? ' · Paket mit ' + d.episodes.length + ' Folgen' : ''}
                      {extra(d.downloadId)}''')

patch('apps/web/src/pages/DlHistory.tsx', "<div className='muted small'>Nach {h.data.max} Versuchen aufgegeben und nicht mehr überwacht.</div>", '''<div className='muted small'>
            Nach zu vielen Fehlversuchen aufgegeben und nicht mehr überwacht.
            {h.data.retryAfterDays ? ` Nach ${h.data.retryAfterDays} Tagen wird es von selbst noch einmal versucht.` : ''}
          </div>''')

# ---- Katalog und Hinzufügen ----
P = 'apps/web/src/pages/actions.tsx'
patch(P, "import './actions.css';\n", "import './actions.css';\nimport TitleTools, { ReplaceDialog } from './TitleTools';\n")
patch(P, '  const [search, setSearch] = useState(true);\n', "  const [search, setSearch] = useState(true);\n  const [monitor, setMonitorMode] = useState('all');\n  const [newSeasons, setNewSeasons] = useState(true);\n  const [seriesType, setSeriesType] = useState('standard');\n")
patch(P, 'rootFolderPath: root, search },', "rootFolderPath: root, search, ...(pick.kind === 'series' ? { monitor, monitorNewItems: newSeasons, seriesType } : {}) },")
patch(P, '''            <label className='ax-chk inline'>
              <input type='checkbox' checked={search} onChange={(e) => setSearch(e.target.checked)} />''', '''            {pick.kind === 'series' && (
              <>
                <select aria-label='Staffeln' value={monitor} onChange={(e) => setMonitorMode(e.target.value)}>
                  <option value='all'>Alle Staffeln</option>
                  <option value='firstSeason'>Nur erste Staffel</option>
                  <option value='lastSeason'>Nur neueste Staffel</option>
                  <option value='future'>Nur kommende Folgen</option>
                  <option value='none'>Nichts überwachen</option>
                </select>
                <select aria-label='Serientyp' value={seriesType} onChange={(e) => setSeriesType(e.target.value)}>
                  <option value='standard'>Standard</option>
                  <option value='anime'>Anime</option>
                  <option value='daily'>Täglich</option>
                </select>
                <label className='ax-chk inline'>
                  <input type='checkbox' checked={newSeasons} onChange={(e) => setNewSeasons(e.target.checked)} />
                  <span>Neue Staffeln überwachen</span>
                </label>
              </>
            )}
            <label className='ax-chk inline'>
              <input type='checkbox' checked={search} onChange={(e) => setSearch(e.target.checked)} />''')
patch(P, '  const [rm, setRm] = useState<{ ids: number[]; label: string } | null>(null);\n', '  const [rm, setRm] = useState<{ ids: number[]; label: string } | null>(null);\n  const [repl, setRepl] = useState<{ label: string; episodeId: number } | null>(null);\n')
patch(P, '''                    <Switch on={e.monitored}''', '''                    {role === 'admin' && e.hasFile && (
                      <button className='iconbtn' title='Datei ersetzen' aria-label='Datei ersetzen' onClick={() => setRepl({ label: d.title + ' · S' + String(z.number).padStart(2, '0') + 'E' + String(e.number).padStart(2, '0'), episodeId: e.id })}>
                        <Icon name='refresh' size={15} />
                      </button>
                    )}
                    <Switch on={e.monitored}''')
patch(P, '''      {role === 'admin' && (
        <div style={{ marginTop: 14 }}>
          <button className='danger' onClick={onDelete}>''', '''      {a && (
        <TitleTools
          mediaId={d.id}
          title={d.title}
          role={role}
          app={a.app}
          hasFile={!!a.hasFile}
          onChanged={() => {
            void load();
            onChanged();
          }}
        />
      )}

      {role === 'admin' && (
        <div style={{ marginTop: 14 }}>
          <button className='danger' onClick={onDelete}>''')
patch(P, '''      {rm && (
        <QueueRemoveDialog''', '''      {repl && <ReplaceDialog mediaId={d.id} label={repl.label} episodeId={repl.episodeId} onClose={() => setRepl(null)} onDone={() => void load()} />}
      {rm && (
        <QueueRemoveDialog''')

# ---- Protokoll ----
patch('apps/web/src/pages/Audit.tsx', "  'mfa.pflicht': 'MFA-Pflicht für Admins geändert',\n", """  'mfa.pflicht': 'MFA-Pflicht für Admins geändert',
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
""")

patch('CHANGELOG.md', '## Unreleased\n', '''## Unreleased

- **Versuchsgrenze einstellbar** (Einstellungen → Downloads): 10 je Film und je Folge statt fest 3, Staffelpakete 3 Mal und danach Einzelfolgen, höchstens 100 Wiederholungen je Tag, aufgegebene Titel nach 14 Tagen erneut. Abweichungen je Film oder Serie im Katalog.
- **Fehler behoben**: Die Versuche wurden nur aus den letzten 1000 Zeilen der Historie gezählt.
- **SABnzbd**: Verbindungen, Tempolimit (auch zeitgesteuert), Prüfung vor dem Laden und Mindestplatz; auf der Downloads-Seite Pause, Tempo, „Nach oben“ und „Versuch x von y“.
- **Fehlend** und **Sperrliste** als neue Bereiche unter Downloads, auf Wunsch nächtliche Suche nach Fehlendem.
- **Je Titel**: Verlauf, Datei ersetzen, neu einlesen, umbenennen, Qualitätsprofil, Ordner, Serientyp und neue Staffeln.
- **Hinzufügen**: Staffelauswahl, neue Staffeln überwachen, Serientyp Anime.
- **Import**: Film bzw. Serie selbst wählen, auch wenn gar nichts erkannt wurde.
- Der Schalter „Automatischer Import“ liegt jetzt unter Einstellungen → Downloads.
''')

# ---- Browser-Prüfung ----
P = 'tools/screenshots/shoot.mjs'
patch(P, "  '/system/update': { available: false },\n", "  '/system/update': { available: false },\n  '/downloads/controls': { paused: false, speedMbs: 0, order: [] },\n  '/downloads/attempts': {},\n")
patch(P, "  '/downloads/history': { max: 3, recent: [], stopped: [] },\n", "  '/downloads/history': { retryAfterDays: 14, recent: [], stopped: [] },\n")
patch(P, 'await browser.close();\n', r'''const LONG = 'Kupferherz.2026.GERMAN.DL.1080p.WEB.h264-DEMOGRUPPE.mit.einem.sehr.langen.Namen';
const newData = {
  '/downloads/settings': { settings: { maxMovie: 10, maxEpisode: 10, maxPack: 3, dailyRetries: 100, retryAfterDays: 14, nightly: false, nightlyCount: 20, speed: 0, plan: { on: true, from: '18:00', to: '23:00', mbs: 5 } }, sab: { preCheck: false, freeGb: 10, servers: [{ name: 'demo', label: 'news.example.com', connections: 20, enabled: true }] }, sabError: '' },
  '/downloads/imports': { auto: false, items: [] },
  '/downloads/history': { retryAfterDays: 14, recent: [], stopped: [] },
  '/queue': { radarr: { total: 0, problems: 0, items: [] }, sonarr: { total: 0, problems: 0, series: [] } },
  '/missing': { total: 60, page: 1, pageSize: 50, items: NAMES.slice(0, 5).map((title, i) => ({ id: i + 1, title, sub: 'S01E0' + (i + 1), date: day(-i - 1) })) },
  '/blocklist': { total: 1, items: [{ id: 1, title: 'Kupferherz', release: LONG, date: day(-1), indexer: 'Demo', message: 'Unvollständig' }] },
  '/media/4': { ...items[3], overview: 'Erfunden.', runtimeMin: 45, ids: {}, plays: [], path: '/data/tv/Demo', monitored: true },
  '/media/4/arr': { app: 'sonarr', monitored: true, status: '', queue: [], seasons: [{ number: 1, monitored: true, have: 1, total: 1, episodes: [{ id: 1, number: 1, title: 'Ein recht langer Folgentitel zum Umbrechen', airDate: '2026-01-01', monitored: true, hasFile: true, size: 2 * GB, quality: 'WEBDL-1080p', queued: false }] }] },
  '/media/4/limit': { max: null, fallback: 10 },
  '/media/4/history': { total: 1, items: [{ date: day(-1), type: 'downloadFailed', label: 'Fehlgeschlagen', episode: 'S01E01', release: LONG, quality: 'WEBDL-1080p', indexer: 'Demo', message: 'Unvollständig' }] },
  '/media/4/settings': { app: 'sonarr', profileId: 1, root: '/data/tv', path: '/data/tv/Demo', seriesType: 'standard', monitorNewItems: true, profiles: [{ id: 1, name: 'HD-1080p' }], roots: ['/data/tv', '/data/anime'] },
  '/media/4/rename': { items: [{ fileId: 1, from: 'Season 01/' + LONG + '.mkv', to: 'Season 01/Kupferherz - S01E01.mkv' }] },
};

async function checkNew(width, height) {
  const context = await browser.newContext({ viewport: { width, height }, isMobile: width < 500, hasTouch: width < 500, locale: 'de-DE', timezoneId: 'Europe/Berlin', reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.clock.setFixedTime(NOW);
  let step = 'Start';
  page.on('pageerror', (e) => problems.push(`neu ${width} ${step}: ${e.message}`));
  await page.route('**/api/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (newData[path]) return route.fulfill({ json: newData[path] });
    return handle(route);
  });
  await page.route('**/healthz', (r) => r.fulfill({ json: { version } }));
  const fits = async (root) => {
    const wide = await page.evaluate((sel) => {
      const clipped = (el) => {
        for (let p = el.parentElement; p && !p.matches(sel) && p !== document.body; p = p.parentElement) if (getComputedStyle(p).overflowX !== 'visible') return true;
        return false;
      };
      return [...document.querySelectorAll(sel + ' *')].filter((e) => e.getBoundingClientRect().width > 0 && e.getBoundingClientRect().right > window.innerWidth + 1 && !clipped(e)).map((e) => `${e.tagName}.${e.getAttribute('class')}`).slice(0, 3);
    }, root);
    if (wide.length) problems.push(`neu ${width} ${step}: zu breit ${wide.join(' ')}`);
  };
  const errors = async () => {
    for (const t of await page.locator('main .err').allInnerTexts()) if (t.length > 1) problems.push(`neu ${width} ${step}: ${t}`);
  };
  try {
    step = 'Einstellungen';
    await page.goto(`${BASE}/#/einstellungen?tab=downloads`, { waitUntil: 'networkidle' });
    await page.getByText('Versuche je Film').waitFor({ timeout: 5000 });
    await page.getByText('Verbindungen · news.example.com').waitFor({ timeout: 5000 });
    await fits('main');
    await errors();
    step = 'Fehlend';
    await page.goto(`${BASE}/#/downloads?tab=fehlend`, { waitUntil: 'networkidle' });
    await page.locator('.lib-row').first().waitFor({ timeout: 5000 });
    await fits('main');
    await errors();
    step = 'Sperrliste';
    await page.getByRole('button', { name: 'Sperrliste' }).click();
    await page.getByRole('button', { name: 'Freigeben' }).waitFor({ timeout: 5000 });
    await fits('main');
    step = 'Titel';
    await page.goto(`${BASE}/#/katalog`, { waitUntil: 'networkidle' });
    await page.locator('.poster').nth(3).click();
    await page.locator('.lib-tools').waitFor({ timeout: 5000 });
    for (const s of ['Verlauf', 'Profil und Ordner', 'Dateien umbenennen']) await page.locator('.lib-tools summary', { hasText: s }).click();
    await page.getByText('1 umbenennen').waitFor({ timeout: 5000 });
    await page.locator('.ax-sea > summary').first().click();
    await fits('.drawer');
    step = 'Ersetzen';
    await page.getByRole('button', { name: 'Datei ersetzen' }).first().click();
    await page.getByRole('button', { name: 'Löschen und neu suchen' }).waitFor({ timeout: 5000 });
  } catch (e) {
    problems.push(`neu ${width} ${step}: ${e.message.split('\n')[0]}`);
  }
  await context.close();
}
await checkNew(390, 844);
await checkNew(1440, 900);
await browser.close();
''')

if failed:
    for f in failed:
        print('::error::Patch passt nicht: ' + f)
    raise SystemExit(1)
