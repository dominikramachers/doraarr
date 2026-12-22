import pathlib


def sub(path, old, new):
    p = pathlib.Path(path)
    s = p.read_text()
    assert s.count(old) == 1, f'{path}: {old!r} {s.count(old)}x'
    p.write_text(s.replace(old, new))


W = 'apps/web/src/'
sub(W + 'main.tsx', "import './styles.css';\n", "import './styles.css';\nimport './mobile.css';\n")
sub('apps/web/index.html', 'initial-scale=1', 'initial-scale=1, viewport-fit=cover')
sub(W + 'ui.tsx', "  bolt: 'M13 3", "  more: 'M4 12a1 1 0 1 0 2 0a1 1 0 1 0-2 0 M11 12a1 1 0 1 0 2 0a1 1 0 1 0-2 0 M18 12a1 1 0 1 0 2 0a1 1 0 1 0-2 0',\n  bolt: 'M13 3")

A = W + 'App.tsx'
sub(A, "import './shell.css';", "import { Sheet } from './sheet';\nimport './shell.css';")
sub(A, '/** Der Teil nach', "// Auf dem Handy stehen nur diese in der Leiste, der Rest unter „Mehr“\nconst PRIMARY = ['dashboard', 'katalog', 'anfragen', 'downloads'];\n\n/** Der Teil nach")
sub(A, "  const route = routeOf(hash);\n", "  const route = routeOf(hash);\n  const [more, setMore] = useState(false);\n  useEffect(() => setMore(false), [hash]);\n")
sub(A, "className={active === key ? 'active' : ''}>", "className={(active === key ? 'active' : '') + (PRIMARY.includes(key) ? '' : ' sec')}>")
sub(A, '        </nav>\n', """          <button type='button' className={'more-btn' + (PRIMARY.includes(active) ? '' : ' active')} aria-expanded={more} onClick={() => setMore((m) => !m)}>
            <Icon name='more' size={20} />
            <span>Mehr</span>
          </button>
        </nav>
""")
sub(A, '      <main>{page}</main>\n', """      <main>{page}</main>
      {more && (
        <Sheet title='Mehr' onClose={() => setMore(false)}>
          <nav className='more-list'>
            {ROUTES.filter(([key]) => !PRIMARY.includes(key)).map(([key, label, icon]) => (
              <a key={key} href={'#/' + key} className={active === key ? 'active' : ''} onClick={() => setMore(false)}>
                <Icon name={icon} size={20} />
                <span>{label}</span>
              </a>
            ))}
          </nav>
        </Sheet>
      )}
""")

P = W + 'pages/'
C = P + 'Catalog.tsx'
sub(C, "from './phase3';\n", "from './phase3';\nimport { FilterSheet } from '../sheet';\n")
sub(C, '        <select value={f.kind}', """        <FilterSheet count={(['kind', 'genre', 'managed', 'seerr', 'played', 'scope', 'sort', 'dir'] as const).filter((k) => f[k] !== INITIAL[k]).length}>
        <select value={f.kind}""")
sub(C, "        <span className='viewtoggle' role='group' aria-label='Ansicht'>", "        </FilterSheet>\n        <span className='viewtoggle' role='group' aria-label='Ansicht'>")

C = P + 'Calendar.tsx'
sub(C, "import './phase5.css';\n", "import './phase5.css';\nimport { FilterSheet } from '../sheet';\n")
sub(C, "      <div className='sg-tools'>\n", "      <div className='sg-tools'>\n        <FilterSheet count={Number(days !== 30) + Number(all) + Number(soon)}>\n")
sub(C, "      </div>\n      {soon && <p", "        </FilterSheet>\n      </div>\n      {soon && <p")

C = P + 'Audit.tsx'
sub(C, "import './audit.css';\n", "import './audit.css';\nimport { FilterSheet } from '../sheet';\n")
sub(C, "        <select value={result}", "        <FilterSheet count={Number(result !== '') + Number(actor !== '')}>\n        <select value={result}")
sub(C, "        <button className='ghost' onClick={() => load(false)} disabled={busy}>", "        </FilterSheet>\n        <button className='ghost' onClick={() => load(false)} disabled={busy}>")

C = P + 'Cleanup.tsx'
sub(C, "import './phase5.css';\n", "import './phase5.css';\nimport { FilterSheet } from '../sheet';\n")
sub(C, "      <div className='cl-grid'>\n", "      <FilterSheet count={Object.values(f).filter((v) => v !== '').length}>\n      <div className='cl-grid'>\n")
sub(C, "      {admin && (\n        <div className='cl-save'>", "      </FilterSheet>\n\n      {admin && (\n        <div className='cl-save'>")

C = P + 'Account.tsx'
sub(C, "import { Avatar, ROLE_LABEL, ServiceIcon } from '../ui';", "import { Avatar, Icon, ROLE_LABEL, ServiceIcon } from '../ui';")
sub(C, "        <MfaCard me={me} />\n", """        <MfaCard me={me} />
        <button type='button' className='ghost mobile-only' onClick={() => void api('/auth/logout', { method: 'POST' }).finally(() => window.dispatchEvent(new Event('doraarr:unauth')))}>
          <Icon name='logout' size={18} /> Abmelden
        </button>
""")

sub('CHANGELOG.md', '## Unreleased\n', '## Unreleased\n\n- **Handy**: Untere Leiste mit vier Zielen und „Mehr“; Abmelden unter Einstellungen → Konto. Filter öffnen sich als Popup, Vorgaben lassen sich seitlich wischen. Flachere Kennzahlen, keine Seite ragt mehr über den Bildschirm, Eingabefelder zoomen nicht mehr.\n')

# Prüfung in iPhone-Breite: kein Überstand, Popups bündig über der Leiste
S = 'tools/screenshots/shoot.mjs'
sub(S, 'await browser.close();\n', r"""async function measure(hash) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'de-DE', timezoneId: 'Europe/Berlin', reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.clock.setFixedTime(NOW);
  page.on('pageerror', (e) => problems.push(`mobil ${hash}: ${e.message}`));
  await page.route('**/api/v1/**', handle);
  await page.route('**/healthz', (r) => r.fulfill({ json: { version } }));
  await page.goto(`${BASE}/#/${hash}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  const check = async (label) => {
    const bad = await page.evaluate(() => {
      const clipped = (el) => {
        for (let p = el.parentElement; p && p.tagName !== 'MAIN' && p !== document.body; p = p.parentElement) if (getComputedStyle(p).overflowX !== 'visible') return true;
        return false;
      };
      const out = [...document.querySelectorAll('main *')].filter((e) => e.getBoundingClientRect().width > 0 && e.getBoundingClientRect().right > 391 && !clipped(e)).map((e) => `${e.tagName}.${e.getAttribute('class')} ${Math.round(e.getBoundingClientRect().right)}`);
      if (window.innerWidth > 390) out.unshift('Seitenbreite ' + window.innerWidth);
      const sheet = document.querySelector('.sheet');
      const nav = document.querySelector('.side').getBoundingClientRect();
      if (sheet && Math.abs(sheet.getBoundingClientRect().bottom - nav.top) > 1) out.unshift('Popup nicht bündig');
      return out.slice(0, 2);
    });
    if (bad.length) problems.push(`mobil ${label}: ${bad.join(' | ')}`);
  };
  await check(hash);
  const shown = await page.locator('.side .nav > :visible').count();
  if (shown !== 5) problems.push(`mobil: ${shown} Einträge in der Leiste`);
  if (await page.locator('.fbtn').count()) {
    await page.locator('.fbtn').click();
    await check(hash + ' Filter');
    await page.locator('.sheet-h button').click();
  }
  await page.locator('.more-btn').click();
  if ((await page.locator('.more-list a').count()) !== 4) problems.push('mobil: „Mehr“ unvollständig');
  await check(hash + ' Mehr');
  await context.close();
}
for (const h of ['dashboard', 'katalog', 'anfragen', 'views', 'kalender', 'hygiene', 'hygiene?tab=aufraeumen&t=never']) await measure(h);
await browser.close();
""")
