import re, subprocess, glob, pathlib

def sub(path, old, new, regex=False):
    p = pathlib.Path(path)
    s = p.read_text(encoding='utf-8')
    if regex:
        s, n = re.subn(old, lambda m: new, s, count=1, flags=re.S)
    else:
        n = s.count(old)
        s = s.replace(old, new)
    assert n == 1, (path, old, n)
    p.write_text(s, encoding='utf-8')

# Die README-Bilder sollen sich durch diesen Lauf nicht ändern
subprocess.run(['git', 'update-index', '--skip-worktree', *glob.glob('docs/screenshots/*.png')], check=True)

N = 'apps/server/src/notify.ts'
sub(N, "import { audit } from './audit.js';", "import { failedDownloads, pendingRequests } from './alerts.js';\nimport { audit } from './audit.js';")
sub(N, r'const titles = new Map<string, string>\(\);.*?(?=async function collectSummary)', '', True)
sub(N, r'async function collectRequests\(\).*?(?=interface Collector)', '''async function collectRequests(): Promise<Cond[]> {
  return (await pendingRequests()).map((r) => ({ key: `req:${r.id}`, event: 'request.pending' as const, title: `Neue Anfrage: ${r.title}`, message: `von ${r.by}` }));
}

async function collectDownloads(): Promise<Cond[]> {
  return (await failedDownloads()).map((d) => ({ key: `dl:${d.id}`, event: 'download.failed' as const, title: `Download fehlgeschlagen: ${d.title}`, message: d.message }));
}

''', True)

R = 'apps/server/src/routes/system.ts'
sub(R, "import { config } from '../config.js';", "import { buildAlerts } from '../alerts.js';\nimport { listRules } from '../cleanup.js';\nimport { config } from '../config.js';")
sub(R, "app.get('/api/v1/monitor/summary', { config: { perm: 'monitor' } }, async () => buildSummary());", """app.get('/api/v1/monitor/summary', { config: { perm: 'monitor' } }, async () => ({
    ...(await buildSummary()),
    alerts: {
      ...(await buildAlerts()),
      cleanup: listRules()
        .filter((r) => r.weekly)
        .map((r) => ({ id: r.id, name: r.name, newHits: r.lastNew, total: r.lastTotal, bytes: r.lastBytes })),
    },
  }));""")

sub('CHANGELOG.md', '## Unreleased\n', '## Unreleased\n\n- **Monitoring-API**: `alerts` liefert offene Anfragen, fehlgeschlagene Downloads und wöchentliche Aufräum-Regeln mit Namen, damit Zabbix je Eintrag eine eigene Meldung erzeugen kann.\n')
