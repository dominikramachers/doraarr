import subprocess
from pathlib import Path


def sub(path, old, new):
    p = Path(path)
    s = p.read_text(encoding='utf-8')
    assert s.count(old) == 1, f'{path}: {old[:60]!r} {s.count(old)}x'
    p.write_text(s.replace(old, new), encoding='utf-8')


SAB = 'apps/server/src/sab.ts'
sub(SAB, r'''    order: ((q.slots ?? []) as any[]).map((s) => String(s.nzo_id)),
''', r'''    order: ((q.slots ?? []) as any[]).map((s) => String(s.nzo_id)),
    jobs: ((q.slots ?? []) as any[]).map((s) => ({ id: String(s.nzo_id), name: String(s.filename ?? ''), paused: s.status === 'Paused', labels: ((s.labels ?? []) as unknown[]).map(String) })),
''')
sub(SAB, r'''/** Einen Download an die erste Stelle''', r'''/** Einen einzelnen Download anhalten oder weiterladen. */
export async function setJobPaused(nzoId: string, paused: boolean): Promise<void> {
  const q = await queue();
  if (!((q.slots ?? []) as any[]).some((s) => String(s.nzo_id) === nzoId)) throw new Error('Der Download steht nicht mehr in der Warteschlange');
  await sab({ mode: 'queue', name: paused ? 'pause' : 'resume', value: nzoId });
}

/** Einen Download an die erste Stelle''')

ROUTE = 'apps/server/src/routes/downloads.ts'
sub(ROUTE, 'sabSettings, setConnections, setMisc, setPaused }', 'sabSettings, setConnections, setJobPaused, setMisc, setPaused }')
sub(ROUTE, r'''speedMbs?: unknown; top?: unknown };''', r'''speedMbs?: unknown; top?: unknown; job?: { id?: unknown; paused?: unknown } | null };''')
sub(ROUTE, r'''      if (typeof b.top === 'string') await moveTop(b.top);
''', r'''      if (typeof b.top === 'string') await moveTop(b.top);
      if (typeof b.job?.id === 'string' && typeof b.job.paused === 'boolean') await setJobPaused(b.job.id, b.job.paused);
''')

QP = 'apps/web/src/pages/QueuePanel.tsx'
sub(QP, r'''const pad = (n''', r'''/** Ein Download, wie SABnzbd ihn führt */
export interface SabJob {
  id: string;
  name: string;
  paused: boolean;
  labels: string[];
}

/** Warum SABnzbd selbst angehalten hat */
const REASON: Record<string, string> = {
  ENCRYPTED: 'Passwortschutz erkannt',
  DUPLICATE: 'Duplikat',
  UNWANTED: 'unerwünschte Dateiendung',
  'TOO LARGE': 'zu groß',
  INCOMPLETE: 'unvollständig',
};
const pausedText = (j: SabJob): string => {
  const why = j.labels.map((l) => REASON[l]).filter(Boolean).join(', ');
  return 'pausiert' + (why ? ' (' + why + ')' : '');
};

const pad = (n''')
sub(QP, r'''function Facts({ d }: { d: any }) {''', r'''function Facts({ d, status }: { d: any; status: string }) {''')
sub(QP, r'''['Status', stateText(d) || '–'],''', r'''['Status', status || '–'],''')
sub(QP, r'''  onImport,
}: {''', r'''  onImport,
  jobs,
  onPause,
}: {''')
sub(QP, r'''  onImport: ((t: ImportTarget | null) => void) | null;
}) {''', r'''  onImport: ((t: ImportTarget | null) => void) | null;
  jobs: SabJob[];
  onPause: ((id: string, paused: boolean) => void) | null;
}) {''')
sub(QP, r'''  const extra = (id: string) => {''', r'''  const jobById = new Map(jobs.map((j) => [j.id, j]));
  const jobByName = new Map(jobs.map((j) => [j.name.toLowerCase(), j]));
  const paused = (d: any): boolean => jobById.get(d.downloadId)?.paused === true;
  const status = (d: any): string => {
    const j = jobById.get(d.downloadId);
    return j?.paused ? pausedText(j) : stateText(d);
  };
  const toggle = (j: SabJob | undefined) =>
    onPause && j ? (
      <>
        {' · '}
        <a
          href='#'
          role='button'
          onClick={(e) => {
            e.preventDefault();
            onPause(j.id, !j.paused);
          }}
        >
          {j.paused ? 'Fortsetzen' : 'Pausieren'}
        </a>
      </>
    ) : null;
  const extra = (id: string) => {''')
sub(QP, r'''        {a ? ` · Versuch ${a.attempt} von ${a.max || '∞'}` : ''}
''', r'''        {a ? ` · Versuch ${a.attempt} von ${a.max || '∞'}` : ''}
        {toggle(jobById.get(id))}
''')
sub(QP, r'''            {it.timeLeft ? ' · noch ' + it.timeLeft : ''}
            {stateText(it) ? ' · ' + stateText(it) : ''}
''', r'''            {it.timeLeft && !paused(it) ? ' · noch ' + it.timeLeft : ''}
            {status(it) ? ' · ' + status(it) : ''}
''')
sub(QP, r'''<Facts d={it} />''', r'''<Facts d={it} status={status(it)} />''')
sub(QP, r'''                      {d.timeLeft ? ' · noch ' + d.timeLeft : ''}''', r'''                      {d.timeLeft && !paused(d) ? ' · noch ' + d.timeLeft : ''}''')
sub(QP, r'''>{stateText(d)}</span>''', r'''>{status(d)}</span>''')
sub(QP, r'''<Facts d={d} />''', r'''<Facts d={d} status={status(d)} />''')
sub(QP, r'''          {only.map((x: any, i: number) => (
            <div className='dl' key={'o' + i}>
              <div className='t'>{x.name}</div>
              <Bar pct={x.percent} />
              <div className='small muted'>
                {Math.round(x.percent)} % · {x.status}
                {x.timeLeft ? ' · noch ' + x.timeLeft : ''}
              </div>
            </div>
          ))}
''', r'''          {only.map((x: any, i: number) => {
            const j = jobByName.get(String(x.name).toLowerCase());
            return (
              <div className='dl' key={'o' + i}>
                <div className='t'>{x.name}</div>
                <Bar pct={x.percent} />
                <div className='small muted'>
                  {Math.round(x.percent)} % · {j?.paused ? pausedText(j) : x.status}
                  {x.timeLeft && !j?.paused ? ' · noch ' + x.timeLeft : ''}
                  {toggle(j)}
                </div>
              </div>
            );
          })}
''')

sub('apps/web/src/pages/Downloads.tsx', r'''                  onImport={write ? (t) => setImp(t ?? 'all') : null}
''', r'''                  onImport={write ? (t) => setImp(t ?? 'all') : null}
                  jobs={c?.jobs ?? []}
                  onPause={write ? (id, paused) => void control({ job: { id, paused } }, paused ? 'Pausiert' : c?.paused ? 'Fortgesetzt, SABnzbd ist aber insgesamt pausiert' : 'Lädt wieder') : null}
''')

SHOOT = 'tools/screenshots/shoot.mjs'
sub(SHOOT, r'''await checkNew(1440, 900);
await browser.close();''', r'''await checkNew(1440, 900);

async function checkPause(width, height) {
  const context = await browser.newContext({ viewport: { width, height }, isMobile: width < 500, hasTouch: width < 500, locale: 'de-DE', timezoneId: 'Europe/Berlin', reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.clock.setFixedTime(NOW);
  page.on('pageerror', (e) => problems.push(`pause ${width}: ${e.message}`));
  const film = (id, title, status) => ({ downloadId: id, queueIds: [1], title, release: title + '.GERMAN.1080p-DEMO', status, state: 'downloading', problem: false, size: 8 * GB, sizeLeft: 6 * GB, percent: 25, timeLeft: '0:12:00', languages: [], messages: [], score: 0 });
  const job = (id, name, paused, labels = []) => ({ id, name, paused, labels });
  const data = {
    '/queue': { radarr: { total: 2, problems: 0, items: [film('a', 'Kupferherz', 'paused'), film('b', 'Sandmeer', 'downloading')] }, sonarr: { total: 0, problems: 0, series: [] } },
    '/downloads/controls': { paused: false, speedMbs: 0, order: ['a', 'b', 'c'], jobs: [job('a', 'Kupferherz', true, ['ENCRYPTED']), job('b', 'Sandmeer', false), job('c', 'Nur.hier.DEMO', false)] },
    '/downloads/history': { retryAfterDays: 14, recent: [], stopped: [] },
    '/downloads/imports': { auto: false, items: [] },
    '/dashboard/live': { ...api['/dashboard/live'], sabnzbd: { paused: false, speedKBs: 900, mbLeft: 100, total: 3, slots: [{ name: 'Nur.hier.DEMO', percent: 5, status: 'Downloading' }] } },
  };
  const sent = [];
  await page.route('**/api/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path === '/downloads/controls' && route.request().method() === 'POST') {
      sent.push(route.request().postDataJSON());
      return route.fulfill({ json: { ok: true } });
    }
    if (data[path]) return route.fulfill({ json: data[path] });
    return handle(route);
  });
  await page.route('**/healthz', (r) => r.fulfill({ json: { version } }));
  try {
    await page.goto(`${BASE}/#/downloads`, { waitUntil: 'networkidle' });
    await page.getByText('pausiert (Passwortschutz erkannt)').first().waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: 'Fortsetzen', exact: true }).click();
    await page.getByRole('button', { name: 'Pausieren', exact: true }).first().click();
    await page.getByRole('button', { name: 'Pausieren', exact: true }).nth(1).click();
    await page.waitForTimeout(500);
    const got = JSON.stringify(sent.map((s) => [s.job?.id, s.job?.paused]));
    if (got !== '[["a",false],["b",true],["c",true]]') problems.push(`pause ${width}: gesendet ${got}`);
    const wide = await page.evaluate(() => window.innerWidth);
    if (wide > width) problems.push(`pause ${width}: Seitenbreite ${wide}`);
  } catch (e) {
    problems.push(`pause ${width}: ${e.message.split('\n')[0]}`);
  }
  await context.close();
}
await checkPause(390, 844);
await checkPause(1440, 900);
await browser.close();''')

sub('CHANGELOG.md', '## Unreleased\n', '## Unreleased\n\n- **Downloads**: Jeden Download einzeln pausieren und fortsetzen. Pausierte zeigen „pausiert“ statt „lädt“, dazu den Grund, falls SABnzbd selbst angehalten hat (z. B. „Passwortschutz erkannt“).\n')

sub('docs/API.md', '| `GET /api/v1/downloads/controls` | read | Pause und Tempo von SABnzbd |', '| `GET /api/v1/downloads/controls` | read | Pause und Tempo von SABnzbd, Reihenfolge, je Download `{ id, name, paused, labels }` in `jobs` |')
sub('docs/API.md', '| `POST /api/v1/downloads/controls` | write | `{ paused, speedMbs, top }` |', '| `POST /api/v1/downloads/controls` | write | `{ paused, speedMbs, top, job }`; `job: { id, paused }` hält einen einzelnen Download an oder setzt ihn fort |')
# Der Workflow legt nur apps, CHANGELOG, Bilder und tools ab
subprocess.run(['git', 'add', 'docs/API.md'], check=True)
