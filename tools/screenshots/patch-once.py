import pathlib
import subprocess


def sub(path, old, new):
    p = pathlib.Path(path)
    s = p.read_text()
    assert s.count(old) == 1, f'{path}: {s.count(old)}x {old[:80]!r}'
    p.write_text(s.replace(old, new))


def sh(cmd):
    subprocess.run(cmd, shell=True, check=True)


# ---- Nachricht mit HTML und Bildern ----
U = 'apps/server/src/notify-util.ts'
sub(U, r'''/** Ein Zustand, der eine Meldung auslösen kann.''', r'''/** Angaben zu einer Anfrage für die E-Mail. */
export interface RequestDetail {
  kind: 'movie' | 'series';
  title: string;
  year: string;
  runtime: number | null;
  seasons: number[];
  rating: number | null;
  genres: string[];
  by: string;
  createdAt: string | null;
  released: string | null;
  is4k: boolean;
  overview: string;
  cover: { type: string; data: Buffer } | null;
}

/** Bild, das in der Mail steckt und im HTML als `cid:…` angesprochen wird. */
export interface InlineImage {
  cid: string;
  type: string;
  data: Buffer;
}

/** Ein Zustand, der eine Meldung auslösen kann.''')
sub(U, r'''  message: string;
}

/** Zustände, die im letzten Lauf''', r'''  message: string;
  detail?: RequestDetail;
  test?: boolean;
}

/** Zustände, die im letzten Lauf''')

s = pathlib.Path(U).read_text()
start = s.index('export function buildMessage(')
end = s.index('/** Zeilen, die mit einem Punkt beginnen')
new = r'''const b64 = (b: Buffer): string => b.toString('base64').replace(/(.{76})/g, '$1\r\n');
const textPart = (type: string, s: string): string =>
  [`Content-Type: ${type}; charset=utf-8`, 'Content-Transfer-Encoding: base64', '', b64(Buffer.from(s.replace(/\r?\n/g, '\r\n'), 'utf8'))].join('\r\n');
const multipart = (subtype: string, boundary: string, parts: string[], extra = ''): string =>
  `Content-Type: multipart/${subtype}; boundary="${boundary}"${extra}\r\n\r\n` + parts.map((p) => `--${boundary}\r\n${p}\r\n`).join('') + `--${boundary}--`;

/** Nur Text, oder Text und HTML, bei Bildern zusätzlich mit eingebetteten Anhängen. */
export function buildMessage(o: { from: string; to: string[]; subject: string; text: string; html?: string; images?: InlineImage[]; date: Date; id: string }): string {
  const head = [
    `From: ${cleanLine(o.from)}`,
    `To: ${o.to.map(cleanLine).join(', ')}`,
    `Subject: ${encodeSubject(o.subject)}`,
    `Date: ${o.date.toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${cleanLine(o.id)}>`,
    'MIME-Version: 1.0',
  ].join('\r\n');
  if (!o.html) return head + '\r\n' + textPart('text/plain', o.text) + '\r\n';
  const key = cleanLine(o.id).split('@')[0];
  let body = multipart('alternative', `=_alt_${key}`, [textPart('text/plain', o.text), textPart('text/html', o.html)]);
  if (o.images?.length) {
    const images = o.images.map((i, n) =>
      [
        `Content-Type: ${i.type}`,
        'Content-Transfer-Encoding: base64',
        `Content-ID: <${cleanLine(i.cid)}>`,
        `Content-Disposition: inline; filename="cover${n}.${i.type === 'image/png' ? 'png' : 'jpg'}"`,
        '',
        b64(i.data),
      ].join('\r\n'),
    );
    body = multipart('related', `=_rel_${key}`, [body, ...images], '; type="multipart/alternative"');
  }
  return head + '\r\n' + body + '\r\n';
}

'''
pathlib.Path(U).write_text(s[:start] + new + s[end:])

S = 'apps/server/src/smtp.ts'
sub(S, "import { bareAddress, buildMessage, dotStuff } from './notify-util.js';", "import { bareAddress, buildMessage, dotStuff, type InlineImage } from './notify-util.js';")
sub(S, '  text: string;\n  timeoutMs?: number;', '  text: string;\n  html?: string;\n  images?: InlineImage[];\n  timeoutMs?: number;')
sub(S, 'subject: o.subject, text: o.text, date: new Date()', 'subject: o.subject, text: o.text, html: o.html, images: o.images, date: new Date()')

N = 'apps/server/src/notify.ts'
sub(N, "import { guardState } from './indexers.js';\n", "import { guardState } from './indexers.js';\nimport { enrich, latestRequestId } from './mail-detail.js';\nimport { renderMail } from './mail-template.js';\n")
sub(N, 'async function sendEmail(c: Stored, d: { subject: string; text: string }): Promise<void> {', 'async function sendEmail(c: Stored, items: Cond[]): Promise<void> {')
sub(N, "  await sendMail({ host: c.email.host", "  const mail = renderMail(await enrich(items));\n  await sendMail({ host: c.email.host")
sub(N, 'to, subject: d.subject, text: d.text });', 'to, subject: mail.subject, text: mail.text, html: mail.html, images: mail.images });')
sub(N, "if (ch === 'email') await sendEmail(c, d);", "if (ch === 'email') await sendEmail(c, items);")
sub(N, r'''  const items: Cond[] = [{ key: 'test', event: 'sync.failed', title: 'Testnachricht', message: 'Wenn du das liest, funktioniert dieser Kanal.' }];
  const [r] = await deliver(items, channel);''', r'''  const test: Cond = { key: 'test', event: 'sync.failed', title: 'Testnachricht', message: 'Wenn du das liest, funktioniert dieser Kanal.', test: true };
  // Die Test-Mail zeigt die neueste echte Anfrage, damit man das Design sofort sieht
  const id = channel === 'email' ? await latestRequestId() : null;
  const items: Cond[] = [id ? { ...test, key: `req:${id}`, event: 'request.pending' } : test];
  const [r] = await deliver(items, channel);''')

# ---- Updater erneuert sich mit ----
P = 'apps/server/src/updater.ts'
sub(P, '/** Dienste, die DORAarr zusätzlich', '''/** Der eigene Container und der Hilfscontainer, der ihn nach einem DORAarr-Update ersetzt. */
const UPDATER_NAME = process.env.UPDATER_NAME ?? 'doraarr-updater';
const HELPER = `${UPDATER_NAME}-helper`;
/** Dienste, die DORAarr zusätzlich''')
sub(P, 'function safeEq(a: string, b: string): boolean {', r'''/** Solange der Updater ersetzt wird, nimmt er keine neuen Aufträge an. */
let handover = false;

/** Erneuert nach einem DORAarr-Update auch den Updater. Sich selbst kann er nicht tauschen, das übernimmt ein kurzlebiger Hilfscontainer aus dem neuen Image. */
async function replaceSelf(tag: string): Promise<void> {
  handover = true;
  let started = false;
  try {
    const me = await docker('GET', `/containers/${UPDATER_NAME}/json`);
    if (me.status !== 200) return log(`Container ${UPDATER_NAME} nicht gefunden, der Updater wird nicht erneuert`);
    const info = JSON.parse(me.text);
    const image = `${SELF_IMAGE}:${tag}`;
    const img = await docker('GET', `/images/${image}/json`);
    if (img.status !== 200 || JSON.parse(img.text).Id === info.Image) return;
    await docker('DELETE', `/containers/${HELPER}?force=true`);
    const hc = info.HostConfig ?? {};
    const cr = await docker('POST', `/containers/create?name=${HELPER}`, {
      Image: image,
      User: info.Config.User,
      Cmd: ['node', '--disable-warning=ExperimentalWarning', 'apps/server/dist/updater.js', '--replace-updater', tag],
      Env: [`CONTAINER_NAME=${SELF_NAME}`, `ALLOWED_IMAGE=${SELF_IMAGE}`, `UPDATER_NAME=${UPDATER_NAME}`, `DOCKER_SOCKET=${SOCKET}`],
      Healthcheck: { Test: ['NONE'] },
      HostConfig: { Binds: hc.Binds, Mounts: hc.Mounts, GroupAdd: hc.GroupAdd, SecurityOpt: hc.SecurityOpt, NetworkMode: 'none', ReadonlyRootfs: true, CapDrop: ['ALL'] },
    });
    if (cr.status !== 201) throw new Error(`Anlegen: HTTP ${cr.status} ${cr.text.slice(0, 200)}`);
    const st = await docker('POST', `/containers/${HELPER}/start`);
    if (st.status >= 300) throw new Error(`Start: HTTP ${st.status} ${st.text.slice(0, 200)}`);
    started = true;
    log('Erneuere den Updater');
    // Normalerweise wird dieser Prozess gleich beendet. Falls nicht, nach fünf Minuten wieder annehmen.
    setTimeout(() => (handover = false), 300_000).unref();
  } catch (e) {
    log(`Updater nicht erneuert: ${e instanceof Error ? e.message : String(e)}`);
  } finally {
    if (!started) handover = false;
  }
}

/** Räumt den Hilfscontainer nach Erfolg weg. Nach einem Fehlschlag bleibt er wegen seines Protokolls liegen. */
async function removeHelper(): Promise<void> {
  const r = await docker('GET', `/containers/${HELPER}/json`);
  if (r.status !== 200) return;
  const st = JSON.parse(r.text).State ?? {};
  if (st.Status === 'exited' && st.ExitCode === 0) await docker('DELETE', `/containers/${HELPER}`);
}

function safeEq(a: string, b: string): boolean {''')

s = pathlib.Path(P).read_text()
busy = "if (state.phase === 'running') return send(409, { error: 'Ein Update läuft schon' });"
assert s.count(busy) == 2
s = s.replace(busy, "if (state.phase === 'running' || handover) return send(409, { error: 'Ein Update läuft schon' });")
pathlib.Path(P).write_text(s)
sub(P, '      void runUpdate(tag);\n', "      void runUpdate(tag).then(() => (state.phase === 'ok' && state.to ? replaceSelf(state.to) : undefined));\n")
sub(P, 'server.listen(PORT, ', r'''async function main(): Promise<void> {
  if (process.argv[2] === '--replace-updater') {
    // Kurz warten, damit der alte Updater seinen Abschluss noch melden kann
    await new Promise((r) => setTimeout(r, 5000));
    await runUpdate(process.argv[3], UPDATER_NAME, SELF_IMAGE);
    process.exit((state.phase as Phase) === 'ok' ? 0 : 1);
  }
  // Als erster Prozess im Container würde Node SIGTERM sonst ignorieren (30 Sekunden Wartezeit beim Stoppen)
  process.on('SIGTERM', () => process.exit(0));
  for (const ms of [90_000, 180_000]) setTimeout(() => void removeHelper().catch(() => undefined), ms).unref();
  server.listen(PORT, ''')
s = pathlib.Path(P).read_text()
assert s.endswith('Image ${SELF_IMAGE}`));\n')
pathlib.Path(P).write_text(s + '}\n\nvoid main();\n')

# ---- Oberfläche ----
sub('apps/web/src/pages/Requests.tsx', "pendingN + ' Anfrage' + (pendingN === 1 ? '' : 'n') + ' warten auf eine Entscheidung.'", "(pendingN === 1 ? '1 Anfrage wartet' : pendingN + ' Anfragen warten') + ' auf eine Entscheidung.'")
sub('apps/web/src/pages/Dashboard.tsx', "text: `${pending} offene Anfrage(n) warten auf Genehmigung (siehe Anfragen)` });", "text: `${pending === 1 ? '1 offene Anfrage wartet' : `${pending} offene Anfragen warten`} auf Genehmigung (siehe Anfragen)` });")
W = 'apps/web/src/pages/Settings.tsx'
sub(W, "  if (!info) return <div className='muted'>Lade …</div>;\n\n  const install", '''  // Nach einem Update wird der Updater kurz nach DORAarr erneuert: so lange nachfragen
  const behind = !!info && !!updater && (!updater.reachable || updater.version !== info.version);
  useEffect(() => {
    if (!behind) return;
    const t = setInterval(() => api('/system/update/status').then(setUpdater).catch(() => {}), 5000);
    return () => clearInterval(t);
  }, [behind]);

  if (!info) return <div className='muted'>Lade …</div>;

  const install''')
sub(W, '(weicht von DORAarr ab: Updater-Container neu laden)', '(weicht von DORAarr ab. Bleibt das länger als ein paar Minuten so, den Updater-Container neu erstellen)')

# ---- Texte ----
sub('CHANGELOG.md', '## Unreleased\n\n', '''## Unreleased

- **E-Mail**: Neues Design mit Cover und Details zur Anfrage (Bilder stecken in der Mail, keine Links). Die Test-Mail zeigt die neueste Anfrage als Beispiel.
- **Updater**: Wird nach einem DORAarr-Update automatisch mit erneuert, bei einem Fehlschlag läuft der alte weiter. Einmalig muss er nach diesem Release noch von Hand neu erstellt werden.
- **Texte**: „1 Anfrage wartet“ statt „warten“.
''')

sub('README.md', '''Der Updater erneuert sich dabei **nicht** selbst. Nach Releases, die ihn ändern (siehe Changelog):''', '''Nach einem Update über die Oberfläche erneuert ein kurzlebiger Hilfscontainer auch den Updater. Von Hand ist das nur einmal nötig, wenn der laufende Updater diese Funktion noch nicht kennt (Version 0.0.19 oder älter):''')

D = 'docs/UPDATE.md'
sub(D, '4. Die Oberfläche lädt sich nach dem Neustart selbst neu.\n', '''4. Die Oberfläche lädt sich nach dem Neustart selbst neu.
5. Danach erneuert sich der Updater: Er startet aus dem neuen Image den Hilfscontainer `doraarr-updater-helper` (ohne Netz, nur mit dem Docker-Socket). Dieser ersetzt `doraarr-updater` auf demselben Weg wie oben. Wird der neue Updater nicht gesund, läuft der alte wieder, und der Hilfscontainer bleibt für die Fehlersuche liegen (`docker logs doraarr-updater-helper`). Sonst wird er entfernt.
''')
sub(D, 'Der Updater selbst wird dabei mit erneuert. Nach einem Update über die Oberfläche läuft der Updater noch mit dem alten Image, bis man einmal `docker compose pull && docker compose up -d doraarr-updater` ausführt (er tauscht sich nicht selbst).', 'Der Updater selbst wird dabei mit erneuert. Ein Updater bis Version 0.0.19 kann sich noch nicht selbst tauschen: einmalig `docker compose pull doraarr-updater && docker compose up -d doraarr-updater` ausführen.')
sub(D, '## Sicherheit\n', 'Die Erneuerung des Updaters samt Zurücksetzen prüft `tools/updater-test.py` mit einer lokalen Registry und `deploy/compose.example.yml` (zuletzt am 23.12.2026 bestanden).\n\n## Sicherheit\n')
sub(D, 'und die fünf Dienste oben mit ihrem jeweils fest hinterlegten Image an.', 'und die fünf Dienste oben mit ihrem jeweils fest hinterlegten Image an, dazu nach einem Update sich selbst.')
sub('SECURITY.md', 'mit ihren freigegebenen Images an.', 'mit ihren freigegebenen Images an, dazu nach einem Update sich selbst.')
sub('deploy/compose.example.yml', '# Updater: tauscht den Hauptcontainer gegen ein neues Image aus (Selbst-Update).', '# Updater: tauscht den Hauptcontainer gegen ein neues Image aus (Selbst-Update) und erneuert danach sich selbst.')
sh('git add README.md docs/UPDATE.md SECURITY.md deploy/compose.example.yml')

# ---- Prüfen ----
sh('npm run typecheck')
sh('npm test')
sh('npm run build -w @doraarr/server')
# Beispiel-Mail mit erfundenen Daten zum Ansehen
pathlib.Path('/tmp/render.mjs').write_text('''
import { writeFileSync, mkdirSync } from 'node:fs';
const { renderMail } = await import(process.cwd() + '/apps/server/dist/mail-template.js');
const detail = { kind: 'movie', title: 'Der Leuchtturm im Nebel', year: '2025', runtime: 134, seasons: [], rating: 7.4, genres: ['Drama', 'Mystery'], by: 'Alex', createdAt: '2026-12-23T14:12:00Z', released: '2025-03-14', is4k: false, overview: 'Als eine Leuchtturmwärterin nachts ein Signal empfängt, das niemand gesendet haben kann, beginnt sie, die Geschichte der Insel neu zu lesen.', cover: { type: 'image/png', data: Buffer.from('x') } };
const m = renderMail([{ key: 'req:1', event: 'request.pending', title: 'Neue Anfrage: Der Leuchtturm im Nebel (2025)', message: 'von Alex', detail }]);
mkdirSync('tools/screenshots/out', { recursive: true });
writeFileSync('tools/screenshots/out/mail.html', m.html);
''')
sh('node /tmp/render.mjs')
sh('python3 tools/updater-test.py')
