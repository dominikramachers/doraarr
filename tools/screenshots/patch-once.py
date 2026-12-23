import pathlib, subprocess

def sub(path, old, new, count=1):
    p = pathlib.Path(path)
    s = p.read_text()
    n = s.count(old)
    assert n == count, f'{path}: {n}x statt {count}x: {old[:70]!r}'
    p.write_text(s.replace(old, new))

S = 'apps/server/src/'
W = 'apps/web/src/'

sub(S + 'index.ts', "import { startDownloadWatch } from './downloads.js';\n", "import { startDownloadWatch } from './downloads.js';\nimport { importRoutes } from './routes/imports.js';\n")
sub(S + 'index.ts', '  await app.register(downloadRoutes);\n', '  await app.register(downloadRoutes);\n  await app.register(importRoutes);\n')

sub(S + 'downloads.ts', "import { audit } from './audit.js';\n", "import { audit } from './audit.js';\nimport { autoImport } from './imports.js';\n")
sub(S + 'downloads.ts', "        console.warn(`[downloads] ${app}: ${errMsg(e)}`);\n      }\n", "        console.warn(`[downloads] ${app}: ${errMsg(e)}`);\n      }\n      try {\n        await autoImport(app);\n      } catch (e) {\n        console.warn(`[import] ${app}: ${errMsg(e)}`);\n      }\n")

d = S + 'routes/dashboard.ts'
sub(d, "import { applyLive } from '../sabstate.js';\n", "import { applyLive } from '../sabstate.js';\nimport { stuckSummary } from '../imports.js';\n")
sub(d, 'const [sab, rad, son, req, blocked] = await', 'const [sab, rad, son, req, blocked, imports] = await')
sub(d, "    isReady('prowlarr') ? safe(blockedIndexers) : null,\n", "    isReady('prowlarr') ? safe(blockedIndexers) : null,\n    safe(stuckSummary),\n")
sub(d, 'requests: req, indexersBlocked: blocked };', 'requests: req, indexersBlocked: blocked, imports };')

d = W + 'pages/Dashboard.tsx'
sub(d, "import { INSTALLABLE, UpdateButton } from './ServiceUpdate';\n", "import { INSTALLABLE, UpdateButton } from './ServiceUpdate';\nimport { canWrite } from './actions';\n")
sub(d, 'upd: any, admin: boolean): Todo[] {', 'upd: any, admin: boolean, write: boolean): Todo[] {')
sub(d, '  const qErr = (l?.radarr?.errors ?? 0) + (l?.sonarr?.errors ?? 0);\n', '''  // Wartende Importe stehen in einer eigenen Zeile und zählen nicht noch einmal als Problem
  const waiting = l?.imports?.downloads ?? 0;
  if (waiting > 0)
    t.push({
      level: 'warn',
      text: (
        <>
          {waiting === 1 ? '1 Download wartet' : `${waiting} Downloads warten`} auf manuellen Import. {write ? <a href='#/downloads?import'>Jetzt importieren</a> : toDownloads}
        </>
      ),
    });
  const qErr = Math.max(0, (l?.radarr?.errors ?? 0) + (l?.sonarr?.errors ?? 0) - (l?.imports?.records ?? 0));
''')
sub(d, "upd.data, me.role === 'admin');", "upd.data, me.role === 'admin', canWrite(me.role));")

d = W + 'pages/Downloads.tsx'
sub(d, "import DlHistory from './DlHistory';\n", "import DlHistory from './DlHistory';\nimport ImportDialog, { type ImportTarget } from './ImportDialog';\n")
sub(d, '  const [rm, setRm] = useState<QueueTarget | null>(null);\n', '''  const [rm, setRm] = useState<QueueTarget | null>(null);
  // #/downloads?import öffnet das Popup direkt (Link unter „Handlungsbedarf“)
  const [imp, setImp] = useState<ImportTarget | 'all' | null>(() => (location.hash.includes('?import') && canWrite(me.role) ? 'all' : null));
  const closeImport = () => {
    setImp(null);
    if (location.hash.includes('?import')) location.replace('#/downloads');
  };
''')
sub(d, 'onRemove={canWrite(me.role) ? setRm : null} />', "onRemove={canWrite(me.role) ? setRm : null} onImport={canWrite(me.role) ? (t) => setImp(t ?? 'all') : null} />")
sub(d, '      {rm && <QueueRemoveDialog', "      {imp && <ImportDialog only={imp === 'all' ? undefined : imp} onClose={closeImport} />}\n      {rm && <QueueRemoveDialog")

d = W + 'pages/QueuePanel.tsx'
sub(d, "import { Glyph } from './actions';\n", "import { Glyph } from './actions';\nimport type { ImportTarget } from './ImportDialog';\n")
sub(d, 'const stateText = (d: any): string => STATE[d.state] ?? STATUS[d.status] ?? (d.state || d.status || \'\');\n', '''const stateText = (d: any): string => STATE[d.state] ?? STATUS[d.status] ?? (d.state || d.status || '');

const stuck = (d: any): boolean => d.status === 'completed' && (d.state === 'importBlocked' || d.state === 'importFailed' || (d.state === 'importPending' && d.problem));

function ImportLink({ onClick }: { onClick: () => void }) {
  return (
    <a
      href='#'
      role='button'
      onClick={(e) => {
        e.preventDefault();
        onClick();
      }}
    >
      Importieren
    </a>
  );
}
''')
sub(d, 'export default function QueuePanel({ q, sab, onRemove }: { q: any; sab: any; onRemove: ((t: QueueTarget) => void) | null }) {', 'export default function QueuePanel({ q, sab, onRemove, onImport }: { q: any; sab: any; onRemove: ((t: QueueTarget) => void) | null; onImport: ((t: ImportTarget | null) => void) | null }) {')
sub(d, '  const nothing = films.length === 0 && shows.length === 0 && only.length === 0;\n', '''  const nothing = films.length === 0 && shows.length === 0 && only.length === 0;
  const waiting = new Set<string>();
  for (const it of films) if (stuck(it)) waiting.add(it.downloadId);
  for (const s of shows) for (const z of s.seasons) for (const d of z.downloads) if (stuck(d)) waiting.add(d.downloadId);
''')
sub(d, "      {nothing && <div className='muted small'>Aktuell läuft kein Download.</div>}\n", '''      {nothing && <div className='muted small'>Aktuell läuft kein Download.</div>}
      {onImport && waiting.size > 0 && (
        <div className='small imp-note' style={{ marginBottom: 8 }}>
          {waiting.size === 1 ? '1 Download wartet' : `${waiting.size} Downloads warten`} auf manuellen Import. <ImportLink onClick={() => onImport(null)} />
        </div>
      )}
''')
sub(d, "          <Messages d={it} />\n", "          <Messages d={it} />\n          {onImport && stuck(it) && (\n            <div className='small'>\n              <ImportLink onClick={() => onImport({ app: 'radarr', downloadId: it.downloadId })} />\n            </div>\n          )}\n")
sub(d, "                    <Messages d={d} />\n", "                    <Messages d={d} />\n                    {onImport && stuck(d) && (\n                      <div className='small'>\n                        <ImportLink onClick={() => onImport({ app: 'sonarr', downloadId: d.downloadId })} />\n                      </div>\n                    )}\n")

p = pathlib.Path(W + 'pages/actions.css')
p.write_text(p.read_text() + '''
/* Manueller Import */
.imp { display: grid; gap: 8px; margin-bottom: 18px; }
.imp:last-child { margin-bottom: 0; }
.imp .ax-li { display: grid; gap: 8px; min-width: 0; }
.imp .ax-chk { margin-top: 0; }
.imp-name { overflow-wrap: anywhere; min-width: 0; font: 12.5px var(--mono); }
.imp select { width: 100%; min-width: 0; }
.imp-facts { display: flex; flex-wrap: wrap; gap: 4px 16px; }
.imp-note { color: var(--warn); font-size: 13px; }
.imp-note.bad { color: var(--err); }
.mdl > footer .imp-all { margin: 0 auto 0 0; align-items: center; }
''')

d = W + 'pages/Settings.tsx'
sub(d, "import { Seg } from './ssoui';\n", "import { Seg } from './ssoui';\nimport { Switch, toast } from './actions';\n")
sub(d, "      <div className='card'>\n        <h3>Katalogabgleich</h3>", "      <AutoImport />\n\n      <div className='card'>\n        <h3>Katalogabgleich</h3>")
sub(d, 'function System() {\n', '''function AutoImport() {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    api<{ auto: boolean }>('/downloads/imports')
      .then((r) => setOn(r.auto))
      .catch(() => {});
  }, []);
  return (
    <div className='card'>
      <h3>Automatischer Import</h3>
      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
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

function System() {
''')

sub(W + 'pages/Audit.tsx', "  'service.update': 'Dienst-Update gestartet',\n", "  'service.update': 'Dienst-Update gestartet',\n  'import.manual': 'Manuell importiert',\n  'import.auto': 'Automatisch importiert',\n  'import.einstellung': 'Automatischen Import geändert',\n")

sub('CHANGELOG.md', '## Unreleased\n', '## Unreleased\n\n- **Manueller Import**: Hängt ein fertiger Download (z. B. „matched to series by ID“), lässt er sich in DORAarr importieren, mit Dateiliste, Folgenwahl und „Alle auswählen“. Link unter „Handlungsbedarf“ und in der Warteschlange.\n- **Automatischer Import** (Einstellungen → System, anfangs aus): nur bei reiner ID-Zuordnung, passender Folge bzw. passendem Film, ohne Ablehnungsgrund und ohne vorhandene Datei.\n')

sub('docs/DOWNLOADS.md', '## Monitoring\n', '''## Manueller und automatischer Import
Ein fertig geladener Download, den Radarr/Sonarr nicht selbst importieren, erscheint unter „Handlungsbedarf“. Im Popup stehen alle Dateien mit erkannter Folge bzw. Film, Qualität, Sprache und Größe; bei Serien lässt sich die Folge wählen. Importiert wird über den Befehl `ManualImport` des Dienstes.

Der automatische Import (Einstellungen → System, anfangs aus) greift nur, wenn alles zutrifft:
- einzige Meldung ist die Zuordnung über die ID
- erkannt wird genau das, wofür der Download gestartet wurde (Grab im Verlauf)
- kein Ablehnungsgrund, noch keine Datei vorhanden

Je Download gibt es einen automatischen Versuch.

## Monitoring
''')

sub('docs/API.md', '| `POST /api/v1/downloads/cases/dismiss` | write | `{ id }` verwerfen |\n', '| `POST /api/v1/downloads/cases/dismiss` | write | `{ id }` verwerfen |\n| `GET /api/v1/downloads/imports` | read | `{ auto, items }`: Downloads, die auf einen Import warten |\n| `GET /api/v1/downloads/imports/files` | write | Dateien eines Downloads (`app`, `downloadId`) mit Folgen zur Auswahl |\n| `POST /api/v1/downloads/imports` | write | `{ app, downloadId, files: [{ path, episodeIds }] }` importieren |\n| `PUT /api/v1/downloads/imports/auto` | admin | `{ auto }` automatischen Import ein- oder ausschalten |\n')

sub('README.md', '| 👁️ | **Views**', '| 📦 | **Manueller Import** hängender Downloads, auf Wunsch automatisch bei reiner ID-Zuordnung ([Details](docs/DOWNLOADS.md)) | 🧪 |\n| 👁️ | **Views**')

# Prüfung im Browser mit erfundenen Daten: Link, Popup, Auswahl, Folgenwahl, gesendete Anfrage, Breite
t = 'tools/screenshots/shoot.mjs'
sub(t, "import { mkdirSync, readFileSync } from 'node:fs';", "import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';")
sub(t, 'const browser = await chromium.launch();\n', '''const posted = [];
const stuckItem = { app: 'sonarr', downloadId: 'demo1', title: 'Station Echo Neun', release: 'Station.Echo.Neun.S01.GERMAN.DL.1080p.WEB.h264-DEMO', messages: [], idOnly: true, records: 2 };
const epFile = (n, ids) => ({ path: `/demo/E0${n}.mkv`, name: `Station.Echo.Neun.S01E0${n}.GERMAN.DL.1080p.WEB.h264-DEMO.mkv`, size: 2.3 * GB, quality: 'WEBDL-1080p', languages: ['German', 'English'], releaseGroup: 'DEMO', targetIds: ids, targets: [], existing: false, rejections: [] });
const importData = {
  '/downloads/imports': { auto: false, items: [stuckItem] },
  '/downloads/imports/files': { ...stuckItem, files: [epFile(4, [4]), epFile(5, [])], choices: [1, 2, 3, 4, 5, 6].map((n) => ({ id: n, label: `S01E0${n} · Signal ${n}`, existing: n < 3 })) },
  '/queue': { radarr: { total: 0, problems: 0, items: [] }, sonarr: { total: 0, problems: 0, series: [] } },
  '/downloads/history': { max: 3, recent: [], stopped: [] },
};

async function checkImport(width, height) {
  const context = await browser.newContext({ viewport: { width, height }, isMobile: width < 500, hasTouch: width < 500, locale: 'de-DE', timezoneId: 'Europe/Berlin', reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.clock.setFixedTime(NOW);
  page.on('pageerror', (e) => problems.push(`import ${width}: ${e.message}`));
  await page.route('**/api/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path === '/downloads/imports' && route.request().method() === 'POST') {
      posted.push(route.request().postDataJSON());
      return route.fulfill({ json: { done: true, message: 'Importiert' } });
    }
    if (importData[path]) return route.fulfill({ json: importData[path] });
    if (path === '/dashboard/live') return route.fulfill({ json: { ...api[path], imports: { downloads: 1, records: 2 } } });
    return handle(route);
  });
  await page.route('**/healthz', (r) => r.fulfill({ json: { version } }));
  const expect = (ok, text) => ok || problems.push(`import ${width}: ${text}`);
  await page.goto(`${BASE}/#/dashboard`, { waitUntil: 'networkidle' });
  await page.getByRole('link', { name: 'Jetzt importieren' }).click();
  await page.locator('.imp .ax-li').first().waitFor({ timeout: 5000 });
  const go = page.locator('.mdl > footer button').last();
  expect((await go.innerText()) === '1 Datei importieren', 'Vorauswahl falsch: ' + (await go.innerText()));
  if (width < 500) {
    const html = await page.evaluate(() => {
      const root = document.querySelector('.mdl-bg');
      root.querySelectorAll('input').forEach((i) => i.checked && i.setAttribute('checked', ''));
      root.querySelectorAll('option').forEach((o) => o.selected && o.setAttribute('selected', ''));
      const els = [document.documentElement, document.body, root, ...root.querySelectorAll('*')];
      const used = (sel) => {
        const clean = sel.replace(/::?(before|after|hover|active|focus-visible|focus|-webkit-[a-z-]+)/g, '').trim() || '*';
        try {
          return els.some((e) => e.matches(clean));
        } catch {
          return false;
        }
      };
      const walk = (rules) => [...rules].map((r) => (r.selectorText ? (r.selectorText.split(',').some(used) ? r.cssText : '') : r.media ? ((inner) => (inner ? `@media ${r.media.mediaText}{${inner}}` : ''))(walk(r.cssRules)) : '')).filter(Boolean).join('\\n');
      const css = [...document.styleSheets].map((s) => walk(s.cssRules)).join('\\n');
      return `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width"><style>${css}</style>${root.outerHTML}`;
    });
    writeFileSync('tools/screenshots/tmp-import.html', html);
  }
  const wide = await page.evaluate(() => [...document.querySelectorAll('.mdl, .mdl *')].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1).map((e) => e.tagName + '.' + e.getAttribute('class')).slice(0, 3));
  expect(wide.length === 0, 'Popup zu breit: ' + wide.join(' '));
  await page.locator('.imp-all input').uncheck();
  expect(await go.isDisabled(), 'ohne Auswahl nicht gesperrt');
  await page.locator('.imp select').nth(1).selectOption('5');
  await page.locator('.imp-all input').check();
  expect((await go.innerText()) === '2 Dateien importieren', 'Alle auswählen: ' + (await go.innerText()));
  await go.click();
  await page.locator('.mdl').waitFor({ state: 'detached', timeout: 5000 });
  expect(page.url().endsWith('#/downloads'), 'Adresse nach dem Schließen: ' + page.url());
  const sent = JSON.stringify(posted.at(-1)?.files?.map((f) => f.episodeIds));
  expect(sent === '[[4],[5]]', 'gesendet: ' + sent);
  await context.close();
}

const browser = await chromium.launch();
''')
sub(t, "await browser.close();\n\nif (problems.length) {", "await checkImport(390, 844);\nawait checkImport(1440, 900);\nawait browser.close();\n\nif (problems.length) {")

subprocess.run(['git', 'add', 'docs/DOWNLOADS.md', 'docs/API.md', 'README.md'], check=True)
