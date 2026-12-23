import subprocess
from pathlib import Path


def sub(file, old, new):
    p = Path(file)
    s = p.read_text(encoding='utf-8')
    assert s.count(old) == 1, f'{file}: {old!r} {s.count(old)}x'
    p.write_text(s.replace(old, new), encoding='utf-8')


def append(file, text):
    p = Path(file)
    p.write_text(p.read_text(encoding='utf-8') + text, encoding='utf-8')


append('apps/server/src/sabstate.ts', '''
/** Zahl der Downloads, die SABnzbd noch in der Warteschlange hat. */
export async function queueCount(): Promise<number | null> {
  return (await state())?.slots.size ?? null;
}
''')

R = 'apps/server/src/routes/downloads.ts'
sub(R, "import type { FastifyInstance } from 'fastify';\n", "import type { FastifyInstance } from 'fastify';\nimport { navCounts } from '../navcounts.js';\n")
sub(R, "  app.get('/api/v1/downloads/history'", "  app.get('/api/v1/nav/counts', { config: { perm: 'read' } }, async () => navCounts());\n\n  app.get('/api/v1/downloads/history'")

sub('apps/web/src/api.ts', "  return data as T;\n", "  // Nach Änderungen (z. B. Genehmigen) die Zähler der Navigation sofort neu holen\n  if (init.method && init.method !== 'GET') window.dispatchEvent(new Event('doraarr:changed'));\n  return data as T;\n")

A = 'apps/web/src/App.tsx'
sub(A, "  useEffect(() => setMore(false), [hash]);\n", '''  useEffect(() => setMore(false), [hash]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const signedIn = !!me && !me.mustSetupMfa;
  useEffect(() => {
    if (!signedIn) return;
    let alive = true;
    const tick = () => {
      if (document.hidden) return;
      api<{ requests: number | null; downloads: number | null }>('/nav/counts')
        .then((r) => alive && setCounts({ anfragen: Number(r.requests) || 0, downloads: Number(r.downloads) || 0 }))
        .catch(() => {});
    };
    tick();
    const timer = setInterval(tick, 10_000);
    window.addEventListener('doraarr:changed', tick);
    document.addEventListener('visibilitychange', tick);
    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener('doraarr:changed', tick);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [signedIn, hash]);
''')
sub(A, "''' if False else " if False else "              <span>{label}</span>\n            </a>\n          ))}\n          <button", "              <span>{label}</span>\n              {(counts[key] ?? 0) > 0 && <b className='badge'>{counts[key]! > 99 ? '99+' : counts[key]}</b>}\n            </a>\n          ))}\n          <button") if False else None
sub(A, "              <span>{label}</span>\n            </a>\n          ))}\n          <button", "              <span>{label}</span>\n              {(counts[key] ?? 0) > 0 && <b className='badge'>{counts[key]! > 99 ? '99+' : counts[key]}</b>}\n            </a>\n          ))}\n          <button")

append('apps/web/src/shell.css', '''
/* Zähler in der Navigation: am Desktop rechts in der Zeile, am Handy als Kreis oben rechts am Symbol */
.nav a .badge { margin-left: auto; min-width: 22px; height: 22px; padding: 0 6px; border-radius: 11px; display: inline-flex; align-items: center; justify-content: center; font: 700 12px/1 var(--mono); color: #1b1006; background: var(--amber); }
@media (max-width: 880px) {
  .side .nav a .badge { position: absolute; top: 1px; left: calc(50% + 3px); margin: 0; min-width: 17px; height: 17px; padding: 0 4px; border-radius: 9px; font-size: 10px; box-shadow: 0 0 0 2px #0e0d14; }
}
''')

sub('tools/screenshots/shoot.mjs', "  '/dashboard': dashboard,\n", "  '/nav/counts': { requests: requests.length, downloads: 2 },\n  '/dashboard': dashboard,\n")

sub('CHANGELOG.md', '## Unreleased\n', '## Unreleased\n\n- **Navigation**: Zähler an „Anfragen“ (offene Anfragen) und „Downloads“ (Einträge in der SABnzbd-Warteschlange); am Desktop rechts in der Zeile, am Handy als Kreis am Symbol. Bei null keine Zahl.\n')

sub('docs/API.md', '## Katalog und Übersicht\n\n| Methode und Pfad | Recht | Zweck |\n|---|---|---|\n', '## Katalog und Übersicht\n\n| Methode und Pfad | Recht | Zweck |\n|---|---|---|\n| `GET /api/v1/nav/counts` | read | Zähler der Navigation: `requests` (offene Anfragen), `downloads` (SABnzbd-Warteschlange); `null`, wenn nicht lesbar |\n')
# docs/ wird vom Workflow sonst nicht mitgenommen
subprocess.run(['git', 'add', 'docs/API.md'], check=True)
