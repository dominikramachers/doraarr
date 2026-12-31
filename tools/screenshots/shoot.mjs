// Screenshots für die README. Alle Titel, Namen und Cover sind erfunden; die API wird im Browser ersetzt.
import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const BASE = 'http://127.0.0.1:4173';
const OUT = 'docs/screenshots';
const NOW = new Date('2026-12-22T20:15:00+01:00');
const GB = 1024 ** 3;
const version = JSON.parse(readFileSync('package.json', 'utf8')).version;

const NAMES = ['Nebel über Falkenried', 'Die letzte Umlaufbahn', 'Kupferherz', 'Salz und Sterne', 'Der Uhrmacher von Lindgrund', 'Tiefenrausch Sieben', 'Das Glashaus am Fjord', 'Rostrote Tage', 'Station Echo Neun', 'Die Mitternachtsfähre', 'Kleine große Riesen', 'Sturmwarte Nord', 'Die Kartografin', 'Neonfjord', 'Schattenernte', 'Der Papierdrache', 'Hinter dem Wellenkamm', 'Lumen und die Zeit', 'Frostland Chroniken', 'Das Orchester der Füchse', 'Kometenpost', 'Moorlichter', 'Die Glockengießerin', 'Sandmeer'];
const REQ = ['Der Leuchtturmwärter', 'Orbitgärten', 'Wintersonne'];
const SOON = ['Eisblumen', 'Die Sternwarte', 'Flussaufwärts', 'Goldstaub City'];
const GENRES = ['Drama', 'Science-Fiction', 'Abenteuer', 'Komödie', 'Thriller', 'Animation'];
const day = (n) => new Date(NOW.getTime() + n * 86400000).toISOString();
const tmdbImage = (n) => `https://image.tmdb.org/t/p/original/demo${n}.jpg`;

const items = NAMES.map((title, i) => {
  const series = i % 4 === 3;
  const plays = i % 3 === 0 ? 0 : (i * 7) % 19;
  const managed = i % 9 !== 8;
  return {
    id: i + 1,
    title,
    kind: series ? 'series' : 'movie',
    year: 2014 + (i % 12),
    poster: true,
    playCount: plays,
    viewers: plays ? 1 + (i % 3) : 0,
    genres: [GENRES[i % 6], GENRES[(i + 2) % 6]],
    sizeBytes: Math.round((series ? 28 + i * 2.3 : 6 + ((i * 5) % 31)) * GB),
    lastPlayed: plays ? day(-(i * 3) - 1) : null,
    addedAt: day(-(i * 17) - 2),
    seerrStatus: i % 5 === 0 ? null : 5,
    managed,
    systems: { jellyfin: true, radarr: !series && managed, sonarr: series && managed, seerr: i % 5 !== 0 },
    rating: Math.round((3.1 + ((i * 13) % 55) / 10) * 10) / 10,
    ageDays: 190 + i * 31,
    monitored: i % 2 === 0,
  };
});
const movies = items.filter((x) => x.kind === 'movie');
const series = items.filter((x) => x.kind === 'series');
const sum = (l) => l.reduce((a, x) => a + x.sizeBytes, 0);
const never = items.filter((x) => x.playCount === 0).sort((a, b) => b.sizeBytes - a.sizeBytes);
const neverOf = (kind) => never.filter((x) => x.kind === kind);

const comp = (id, label, v, ms) => ({ id, label, state: 'ok', version: v, ok: true, responseMs: ms, warnings: 0, errors: 0, messages: [] });
const requests = REQ.map((t, k) => ({ id: k + 1, type: k === 1 ? 'series' : 'movie', status: 'pending', mediaStatus: 'pending', title: `${t} (2026)`, poster: tmdbImage(30 + k), requestedBy: ['Alex', 'Kim', 'Robin'][k], createdAt: day(-k - 1), seasons: k === 1 ? [1] : [], is4k: false }));

const own = [1, 6, 3, 11, 7, 15].map((n, k) => {
  const it = items[n];
  const s = it.kind === 'series';
  return { date: day(k < 2 ? 0 : k * 2).slice(0, 10), time: s ? '20:00' : null, kind: it.kind, title: it.title, label: s ? 'S02E0' + (k + 1) : 'Digital', detail: s ? 'Neue Wege' : null, hasFile: k === 0, monitored: true, mediaId: it.id, source: 'library', tmdbId: null, seerrStatus: null, poster: null };
});
const upcoming = SOON.map((t, k) => ({ date: day(1 + k * 2).slice(0, 10), time: null, kind: 'movie', title: `${t} (2026)`, label: 'Erscheint', detail: null, hasFile: false, monitored: false, mediaId: null, source: 'seerr', tmdbId: 900 + k, seerrStatus: k === 2 ? 2 : null, poster: tmdbImage(40 + k) }));
const calendar = { from: '2026-12-22', to: '2027-01-21', errors: [], items: [...own, ...upcoming].sort((a, b) => a.date.localeCompare(b.date)) };

const group = (list = []) => ({ total: list.length, items: list });
const hygiene = {
  generatedAt: day(0),
  lastSync: day(-0.02),
  seerrMismatch: group(),
  seerrStale: group([{ id: 5, kind: 'movie', title: items[4].title, tmdb: 1005, seerrId: 5, seerrStatus: 5 }]),
  seerrEmpty: group(),
  seerrLegacy: { total: 14, items: [], deleted: 11, unknown: 3, ids: [] },
  shells: group([{ id: 22, kind: 'movie', title: items[21].title, year: 2019, sizeBytes: null }]),
  audio: { ...group([{ id: 13, kind: 'movie', title: items[12].title, year: 2021, missing: 1, total: 1 }, { id: 8, kind: 'series', title: items[7].title, year: 2020, missing: 3, total: 10 }]), checked: 214, unknown: 6 },
};

const totals = (list, kind) => ({ count: list.length, bytes: sum(list), unplayed: neverOf(kind).length, unplayedBytes: sum(neverOf(kind)), withoutSize: 0 });
const dashboard = {
  totals: { movies: totals(movies, 'movie'), series: totals(series, 'series') },
  waitingCount: 0,
  waiting: [],
  growth: [4, 6, 3, 8, 5, 9, 7, 11, 6, 10, 8, 12].map((v, i) => ({ month: `2026-${String(i + 1).padStart(2, '0')}`, count: v, bytes: v * 14 * GB })),
  genres: GENRES.map((genre, i) => ({ genre, count: 12 - i, bytes: (240 - i * 28) * GB })),
  recentlyAdded: items.slice(0, 6),
  mostWatched: [...items].sort((a, b) => b.playCount - a.playCount).slice(0, 6),
  recentlyPlayed: items.filter((x) => x.lastPlayed).slice(0, 6),
  biggestUnplayed: never.slice(0, 6),
  users: [{ user: 'Alex', titles: 18, plays: 74, lastPlayed: day(-1) }, { user: 'Kim', titles: 11, plays: 42, lastPlayed: day(-2) }, { user: 'Robin', titles: 7, plays: 19, lastPlayed: day(-6) }],
  lastSync: day(-0.02),
};

const api = {
  '/auth/me': { user: { id: 1, username: 'demo', displayName: 'Demo', role: 'admin' } },
  '/monitor/summary': {
    components: [comp('radarr', 'Radarr', '5.14', 42), comp('sonarr', 'Sonarr', '4.0', 38), comp('prowlarr', 'Prowlarr', '1.28', 55), comp('sabnzbd', 'SABnzbd', '4.3', 21), comp('seerr', 'Seerr', '2.3', 64), comp('jellyfin', 'Jellyfin', '10.10', 18)],
    storage: { freePercent: 38, freeBytes: 3800 * GB },
    hub: { sync: { ok: true, ageSec: 900 } },
    requests: { pending: requests.length },
    issues: { unmanaged: 2, seerrStale: 0, missingInJellyfin: 0, seerrOnly: 0 },
  },
  '/nav/counts': { requests: requests.length, downloads: 2 },
  '/dashboard': dashboard,
  '/dashboard/live': { requests: { total: requests.length, items: requests }, radarr: { total: 1, errors: 0 }, sonarr: { series: [{}], errors: 0 }, sabnzbd: { paused: false, speedKBs: 18400, history: [] }, indexersBlocked: [] },
  '/system/update': { available: false },
  '/downloads/controls': { paused: false, speedMbs: 0, order: [] },
  '/downloads/attempts': {},
  '/genres': GENRES.map((genre, i) => ({ genre, count: 12 - i })),
  '/media': { items, total: items.length, pageSize: 60 },
  '/requests': { total: requests.length, page: 1, pageSize: 20, counts: { total: 41, pending: 3, approved: 2, processing: 1, completed: 34, declined: 1 }, items: requests },
  '/calendar': calendar,
  '/cleanup/preview': { summary: '', lastSync: day(-0.02), total: never.length, totalBytes: sum(never), limit: 500, items: never },
  '/cleanup/rules': { rules: [{ id: 'demo', name: 'Alte Ladenhüter', filter: { minAgeDays: 180, maxPlays: 0 }, summary: 'mindestens 180 Tage im Bestand, nie gesehen', weekly: true, lastRun: day(-3), lastTotal: never.length, lastBytes: sum(never), lastNew: 1 }] },
};

/** Erfundenes Cover: Farbverlauf, Mond, Bergkette, Titel. Nummern: 1–24 Bestand, 30–32 Anfragen, 40–43 kommend. */
function poster(n) {
  const title = (n >= 40 ? SOON[n - 40] : n >= 30 ? REQ[n - 30] : NAMES[n - 1]) ?? 'Demo';
  const h = (n * 47) % 360;
  const words = title.split(' ');
  const text = words.map((w, i) => `<text x='150' y='${400 - (words.length - 1 - i) * 34}' text-anchor='middle' font-family='Georgia,serif' font-size='28' fill='#f6efe2'>${w}</text>`).join('');
  return `<svg xmlns='http://www.w3.org/2000/svg' width='300' height='450' viewBox='0 0 300 450'><defs><linearGradient id='g' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='hsl(${h},55%,48%)'/><stop offset='1' stop-color='hsl(${(h + 60) % 360},45%,10%)'/></linearGradient></defs><rect width='300' height='450' fill='url(#g)'/><circle cx='${70 + ((n * 61) % 160)}' cy='${90 + ((n * 29) % 70)}' r='${34 + ((n * 17) % 40)}' fill='hsl(${(h + 30) % 360},80%,78%)' opacity='.75'/><path d='M0 ${270 - (n % 5) * 12} L${60 + (n % 4) * 25} ${190 + (n % 3) * 20} L170 265 L${215 + (n % 3) * 20} 205 L300 260 V450 H0Z' fill='#080a12' opacity='.62'/>${text}</svg>`;
}

const problems = [];
async function handle(route) {
  const url = new URL(route.request().url());
  const path = url.pathname.replace('/api/v1', '');
  const media = path.match(/^\/media\/(\d+)\/image$/);
  const look = path === '/lookup/image' ? (url.searchParams.get('u') ?? '').match(/demo(\d+)/) : null;
  const img = media ?? look;
  if (img) return route.fulfill({ contentType: 'image/svg+xml', body: poster(Number(img[1])) });
  const body = api[path] ?? (path.startsWith('/hygiene') ? hygiene : null);
  if (!body) {
    problems.push('Ohne Demo-Daten: ' + path);
    return route.fulfill({ status: 404, json: { error: 'fehlt' } });
  }
  return route.fulfill({ json: body });
}

const posted = [];
const stuckItem = { app: 'sonarr', downloadId: 'demo1', title: 'Station Echo Neun', release: 'Station.Echo.Neun.S01.GERMAN.DL.1080p.WEB.h264-DEMO', messages: [], idOnly: true, records: 2 };
const epFile = (n, ids) => ({ path: `/demo/E0${n}.mkv`, name: `Station.Echo.Neun.S01E0${n}.GERMAN.DL.1080p.WEB.h264-DEMO.mkv`, size: 2.3 * GB, quality: 'WEBDL-1080p', languages: ['German', 'English'], releaseGroup: 'DEMO', targetIds: ids, targets: [], existing: false, rejections: [] });
const importData = {
  '/downloads/imports': { auto: false, items: [stuckItem] },
  '/downloads/imports/files': { ...stuckItem, files: [epFile(4, [4]), epFile(5, [])], choices: [1, 2, 3, 4, 5, 6].map((n) => ({ id: n, label: `S01E0${n} · Signal ${n}`, existing: n < 3 })) },
  '/queue': { radarr: { total: 0, problems: 0, items: [] }, sonarr: { total: 0, problems: 0, series: [] } },
  '/downloads/history': { retryAfterDays: 14, recent: [], stopped: [] },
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
mkdirSync(OUT, { recursive: true });
async function shot(name, hash, { width = 1440, height = 900, scale = 1, prepare } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, locale: 'de-DE', timezoneId: 'Europe/Berlin', colorScheme: 'dark', reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.clock.setFixedTime(NOW);
  page.on('pageerror', (e) => problems.push(`${name}: ${e.message}`));
  await page.route('**/api/v1/**', handle);
  await page.route('**/healthz', (r) => r.fulfill({ json: { version } }));
  await page.goto(`${BASE}/#/${hash}`, { waitUntil: 'networkidle' });
  if (prepare) await prepare(page);
  await page.waitForTimeout(1500);
  for (const t of await page.locator('.err').allInnerTexts()) problems.push(`${name}: ${t}`);
  if ((await page.locator('main h1, main h2, main h3').count()) === 0) problems.push(`${name}: Seite ist leer`);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  await context.close();
}

await shot('uebersicht', 'dashboard');
await shot('katalog', 'katalog');
await shot('anfragen', 'anfragen');
await shot('views', 'views');
await shot('kalender', 'kalender', { prepare: (p) => p.getByText('kommende Titel aus Seerr (TMDB)').click() });
await shot('hygiene', 'hygiene');
await shot('aufraeumen', 'hygiene?tab=aufraeumen&t=never');
await shot('mobil', 'dashboard', { width: 390, height: 844, scale: 2 });
async function measure(hash) {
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
await checkImport(390, 844);
await checkImport(1440, 900);
const LONG = 'Kupferherz.2026.GERMAN.DL.1080p.WEB.h264-DEMOGRUPPE.mit.einem.sehr.langen.Namen';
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
await browser.close();

if (problems.length) {
  for (const p of [...new Set(problems)].slice(0, 9)) console.log('::error::' + p.replace(/\s+/g, ' ').slice(0, 300));
  process.exit(1);
}
console.log('Screenshots erzeugt');
