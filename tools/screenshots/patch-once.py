def sub(path, old, new):
    s = open(path, encoding='utf-8').read()
    assert s.count(old) == 1, f'{path}: {s.count(old)}x {old[:60]!r}'
    open(path, 'w', encoding='utf-8').write(s.replace(old, new))

S = 'apps/server/src/'
W = 'apps/web/src/'

p = S + 'queue.ts'
sub(p, "import { api, isReady } from './connectors/index.js';", "import { api, isReady } from './connectors/index.js';\nimport { applyLive } from './sabstate.js';")
sub(p, "const recs = ((await api('radarr', '/api/v3/queue', { query: { page: 1, pageSize: 200, includeMovie: true }, timeoutMs: 30000 })).data?.records ?? []) as any[];",
    "const recs = await applyLive('radarr', ((await api('radarr', '/api/v3/queue', { query: { page: 1, pageSize: 200, includeMovie: true }, timeoutMs: 30000 })).data?.records ?? []) as any[]);")
sub(p, "const recs = ((await api('sonarr', '/api/v3/queue', { query: { page: 1, pageSize: 500, includeSeries: true, includeEpisode: true }, timeoutMs: 30000 })).data?.records ?? []) as any[];",
    "const recs = await applyLive('sonarr', ((await api('sonarr', '/api/v3/queue', { query: { page: 1, pageSize: 500, includeSeries: true, includeEpisode: true }, timeoutMs: 30000 })).data?.records ?? []) as any[]);")

p = S + 'routes/dashboard.ts'
sub(p, "import { syncState } from '../sync.js';", "import { syncState } from '../sync.js';\nimport { applyLive } from '../sabstate.js';")
sub(p, "const recs = ((await api('radarr', '/api/v3/queue', { query: { pageSize: 100, includeMovie: true } })).data?.records ?? []) as any[];",
    "const recs = await applyLive('radarr', ((await api('radarr', '/api/v3/queue', { query: { pageSize: 100, includeMovie: true } })).data?.records ?? []) as any[]);")
sub(p, "const recs = ((await api('sonarr', '/api/v3/queue', { query: { pageSize: 200, includeSeries: true, includeEpisode: true } })).data?.records ?? []) as any[];",
    "const recs = await applyLive('sonarr', ((await api('sonarr', '/api/v3/queue', { query: { pageSize: 200, includeSeries: true, includeEpisode: true } })).data?.records ?? []) as any[]);")

sub(S + 'db.ts', "\n];\n\nexport function migrate", """
  // Aufgegebene Downloads
  `
CREATE TABLE dl_cases (
  id TEXT PRIMARY KEY,
  app TEXT NOT NULL,
  media_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  state TEXT NOT NULL,
  attempts INTEGER NOT NULL,
  details TEXT NOT NULL,
  stopped_at TEXT NOT NULL,
  reset_at TEXT NOT NULL DEFAULT ''
);
`,
];

export function migrate""")

p = S + 'index.ts'
sub(p, "import { startNotifier } from './notify.js';", "import { startNotifier } from './notify.js';\nimport { downloadRoutes } from './routes/downloads.js';\nimport { startDownloadWatch } from './downloads.js';")
sub(p, "  await app.register(indexerRoutes);", "  await app.register(indexerRoutes);\n  await app.register(downloadRoutes);")
sub(p, "  startNotifier();", "  startNotifier();\n  startDownloadWatch();")

p = S + 'routes/system.ts'
sub(p, "import { buildAlerts } from '../alerts.js';", "import { buildAlerts } from '../alerts.js';\nimport { openCases } from '../downloads.js';")
sub(p, "      ...(await buildAlerts()),\n", "      ...(await buildAlerts()),\n      stopped: openCases().map(({ releases: _r, ...c }) => c),\n")

p = S + 'updater.ts'
sub(p, "const NAME = process.env", "const SELF_NAME = process.env")
sub(p, "const ALLOWED_IMAGE = process.env", "const SELF_IMAGE = process.env")
sub(p, "const VERSION = process.env.APP_VERSION ?? 'dev';", """const VERSION = process.env.APP_VERSION ?? 'dev';
/** Dienste, die DORAarr zusätzlich aktualisieren darf: Containername und einzig erlaubtes Image. */
const SERVICES: Record<string, string> = {
  radarr: 'lscr.io/linuxserver/radarr',
  sonarr: 'lscr.io/linuxserver/sonarr',
  prowlarr: 'lscr.io/linuxserver/prowlarr',
  sabnzbd: 'lscr.io/linuxserver/sabnzbd',
};""")
sub(p, "  phase: 'idle' as Phase,\n", "  phase: 'idle' as Phase,\n  target: null as string | null,\n")
sub(p, "async function runUpdate(reqTag?: string): Promise<void> {\n", "async function runUpdate(reqTag?: string, NAME: string = SELF_NAME, ALLOWED_IMAGE: string = SELF_IMAGE): Promise<void> {\n  state.target = NAME;\n")
sub(p, "  cfg.Labels = labels;\n", "  cfg.Labels = labels;\n  // Vom Docker vergebener Rechnername (= alte Container-ID) wird nicht mitgenommen\n  if (cfg.Hostname && String(info.Id).startsWith(cfg.Hostname)) delete cfg.Hostname;\n")
sub(p, "  if (req.method === 'POST' && path === '/update') {", """  if (req.method === 'GET' && path === '/service/status') return send(200, { phase: state.phase, message: state.message, target: state.target });
  if (req.method === 'POST' && path === '/service') {
    let data = '';
    req.on('data', (c: Buffer) => {
      data += c.toString('utf8');
      if (data.length > 1024) req.destroy();
    });
    req.on('end', () => {
      if (state.phase === 'running') return send(409, { error: 'Ein Update läuft schon' });
      let name = '';
      try {
        name = String(JSON.parse(data).name ?? '');
      } catch {
        return send(400, { error: 'Ungültiges JSON' });
      }
      if (!Object.hasOwn(SERVICES, name)) return send(400, { error: 'Unbekannter Dienst' });
      void runUpdate(undefined, name, SERVICES[name]);
      send(202, { accepted: true });
    });
    return;
  }
  if (req.method === 'POST' && path === '/update') {""")
sub(p, 'Container "${NAME}", Image ${ALLOWED_IMAGE}', 'Container "${SELF_NAME}", Image ${SELF_IMAGE}')

p = W + 'pages/Downloads.tsx'
s = open(p, encoding='utf-8').read()
a, b = s.index('function History('), s.index('export default function Downloads')
open(p, 'w', encoding='utf-8').write(s[:a] + s[b:])
sub(p, "import QueuePanel, { type QueueTarget } from './QueuePanel';", "import QueuePanel, { type QueueTarget } from './QueuePanel';\nimport DlHistory from './DlHistory';")
sub(p, "<History l={l} />", "<DlHistory write={canWrite(me.role)} />")

p = W + 'pages/Cleanup.tsx'
sub(p, "      </div>\n\n      </FilterSheet>\n\n      {admin && (\n        <div className='cl-save'>", "      </div>\n\n      {admin && (\n        <div className='cl-save'>")
sub(p, "          </button>\n        </div>\n      )}\n\n      <section className='card hy'>", "          </button>\n        </div>\n      )}\n      </FilterSheet>\n\n      <section className='card hy'>")

p = W + 'mobile.css'
open(p, 'a', encoding='utf-8').write("""
@media (max-width: 880px) {
  /* Wischzeilen: kein Verrutschen beim Antippen, sonst wird der untere Rand abgeschnitten */
  .cl-tpl, .rq-tabs, .hero .chips { padding-block: 2px; }
  .cl-tpl > *:hover, .cl-tpl > *:active, .rq-tabs > *:hover, .rq-tabs > *:active, .hero .chips > *:hover, .hero .chips > *:active { transform: none; }
  .sheet-body .cl-save { display: flex; flex-direction: column; align-items: stretch; gap: 10px; margin: 0; }
}
""")

p = W + 'pages/Dashboard.tsx'
sub(p, "import { Bar, Kpi, MediaList, catalog, pct1, usePoll } from './shared';", "import { Bar, Kpi, MediaList, catalog, pct1, usePoll } from './shared';\nimport { INSTALLABLE, UpdateButton } from './ServiceUpdate';")
sub(p, "  if (upd?.available)\n", """  for (const c of s.components) {
    if (!c.update?.available) continue;
    t.push({
      level: 'info',
      text: (
        <>
          {c.label}: Version {c.update.latest} verfügbar {admin && INSTALLABLE.includes(c.id) && <UpdateButton id={c.id} label={c.label} version={c.update.latest} />}
        </>
      ),
    });
  }
  const stopped = s.alerts?.stopped?.length ?? 0;
  if (stopped > 0) t.push({ level: 'warn', text: <>{stopped} Download(s) nach 3 Versuchen aufgegeben. {toDownloads}</> });
  if (upd?.available)
""")
sub(p, "            {c.messages.map((m: string, i: number) => (\n", """            {c.update?.available && (
              <div className='small' style={{ marginTop: 6 }}>
                Neue Version {c.update.latest}{' '}
                {me.role === 'admin' && INSTALLABLE.includes(c.id) ? (
                  <UpdateButton id={c.id} label={c.label} version={c.update.latest} />
                ) : (
                  <span className='muted'>(Update von Hand auf dem Server)</span>
                )}
              </div>
            )}
            {c.messages.filter((m: string) => !(c.update?.available && /update.*available/i.test(m))).map((m: string, i: number) => (
""")

sub(W + 'pages/Audit.tsx', "  'hygiene.seerr-reset':", "  'download.stop': 'Download aufgegeben',\n  'download.retry': 'Download erneut versucht',\n  'download.dismiss': 'Aufgegebenen Download verworfen',\n  'download.redownload': 'Automatisches Neuladen abgeschaltet',\n  'service.update': 'Dienst-Update gestartet',\n  'hygiene.seerr-reset':")

sub('CHANGELOG.md', '## Unreleased\n', '''## Unreleased

- **Downloads**: Fortschritt live aus SABnzbd, abgebrochene Downloads verschwinden. „Zuletzt abgeschlossen“ bleibt erhalten, ein Eintrag je Titel mit Zahl der Versuche.
- **Grenze von 3 Versuchen**: DORAarr sucht selbst neu (in Radarr/Sonarr wird „Redownload Failed“ abgeschaltet), gibt danach auf und listet den Fall unter „Fehlgeschlagene Downloads“. Neu in der Monitoring-API: `alerts.stopped`.
- **Updates**: neue Versionen auf der Startseite; Radarr, Sonarr, Prowlarr und SABnzbd lassen sich dort installieren (Updater-Container einmal neu erstellen, siehe `docs/DOWNLOADS.md`).
- **Handy**: Vorlagen-Knöpfe verrutschen nicht mehr, „Als Regel speichern“ liegt im Filter-Popup.
''')
