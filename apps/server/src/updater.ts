// Updater: tauscht den Managarr-Container gegen ein neues Image aus.
// Eigenständig (keine Datenbank, keine Konfigurationsdatei), läuft als zweiter Dienst im selben Image.
// Hört nur auf 127.0.0.1, verlangt UPDATER_TOKEN und fasst nur den Container CONTAINER_NAME an,
// und nur Images aus ALLOWED_IMAGE.
import http from 'node:http';
import { timingSafeEqual } from 'node:crypto';

const PORT = Number(process.env.UPDATER_PORT ?? 8421);
const TOKEN = process.env.UPDATER_TOKEN ?? '';
const SOCKET = process.env.DOCKER_SOCKET ?? '/var/run/docker.sock';
const SELF_NAME = process.env.CONTAINER_NAME ?? 'managarr';
const SELF_IMAGE = process.env.ALLOWED_IMAGE ?? 'ghcr.io/dominikramachers/managarr';
const VERSION = process.env.APP_VERSION ?? 'dev';
/** Der eigene Container und der Hilfscontainer, der ihn nach einem Managarr-Update ersetzt. */
const UPDATER_NAME = process.env.UPDATER_NAME ?? 'managarr-updater';
const HELPER = `${UPDATER_NAME}-helper`;
/** Dienste, die Managarr zusätzlich aktualisieren darf: Containername und einzig erlaubtes Image. */
const SERVICES: Record<string, string> = {
  radarr: 'lscr.io/linuxserver/radarr',
  sonarr: 'lscr.io/linuxserver/sonarr',
  prowlarr: 'lscr.io/linuxserver/prowlarr',
  sabnzbd: 'lscr.io/linuxserver/sabnzbd',
  seerr: 'ghcr.io/seerr-team/seerr',
};

/** Dienste ohne eigene Sicherungsfunktion: Datenbank und Einstellungen bei gestopptem Container wegpacken. */
const DATA_BACKUP: Record<string, { dir: string; save: string; restore: string }> = {
  seerr: {
    dir: '/app/config',
    save: 'set -e; mkdir -p backups; [ ! -f backups/pre-update.tar.gz ] || mv -f backups/pre-update.tar.gz backups/pre-update.prev.tar.gz; tar czf backups/pre-update.tar.gz db settings.json',
    restore: 'set -e; tar tzf backups/pre-update.tar.gz >/dev/null; rm -rf db; tar xzf backups/pre-update.tar.gz',
  },
};

type Phase = 'idle' | 'running' | 'ok' | 'failed' | 'rolled_back';
const state = {
  phase: 'idle' as Phase,
  target: null as string | null,
  message: '',
  startedAt: null as string | null,
  finishedAt: null as string | null,
  from: null as string | null,
  to: null as string | null,
  log: [] as string[],
};

function log(msg: string): void {
  const line = `${new Date().toISOString()} ${msg}`;
  state.log.push(line);
  if (state.log.length > 100) state.log.shift();
  console.log(line);
}

function docker(method: string, path: string, body?: unknown, timeoutMs = 120_000): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request(
      {
        socketPath: SOCKET,
        path,
        method,
        headers: data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {},
        timeout: timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString('utf8') }));
      },
    );
    req.on('timeout', () => req.destroy(new Error('Docker-Zeitüberschreitung')));
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

function splitRef(ref: string): { repo: string; tag: string } {
  const at = ref.indexOf('@');
  const base = at >= 0 ? ref.slice(0, at) : ref;
  const colon = base.lastIndexOf(':');
  if (colon > base.lastIndexOf('/')) return { repo: base.slice(0, colon), tag: base.slice(colon + 1) };
  return { repo: base, tag: 'latest' };
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Einstellungen, die nur vom alten Image stammen (nicht aus Compose), werden nicht mitgenommen. */
function buildCreateBody(info: any, oldImage: any, image: string): any {
  const cfg: any = { ...info.Config, Image: image };
  const base = oldImage?.Config ?? {};
  const baseEnv = new Set<string>(base.Env ?? []);
  cfg.Env = ((info.Config.Env ?? []) as string[]).filter((e) => !baseEnv.has(e));
  for (const key of ['Cmd', 'Entrypoint', 'WorkingDir', 'User', 'Healthcheck', 'ExposedPorts', 'Volumes']) {
    if (same(cfg[key], base[key])) delete cfg[key];
  }
  const labels: Record<string, string> = {};
  for (const [k, v] of Object.entries<string>(info.Config.Labels ?? {})) {
    if ((base.Labels ?? {})[k] !== v) labels[k] = v;
  }
  cfg.Labels = labels;
  // Vom Docker vergebener Rechnername (= alte Container-ID) wird nicht mitgenommen
  if (cfg.Hostname && String(info.Id).startsWith(cfg.Hostname)) delete cfg.Hostname;

  const hc = info.HostConfig;
  const mode: string = hc.NetworkMode ?? 'default';
  if (mode === 'host') {
    delete cfg.Hostname;
    delete cfg.Domainname;
  }
  const body: any = { ...cfg, HostConfig: hc };
  const nets = info.NetworkSettings?.Networks;
  if (mode !== 'host' && mode !== 'none' && !mode.startsWith('container:') && nets) {
    const eps: Record<string, unknown> = {};
    for (const [n, v] of Object.entries<any>(nets)) eps[n] = { Aliases: v.Aliases ?? [] };
    body.NetworkingConfig = { EndpointsConfig: eps };
  }
  return body;
}

async function waitHealthy(name: string): Promise<void> {
  const deadline = Date.now() + 120_000;
  let runningSince = 0;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 3000));
    const r = await docker('GET', `/containers/${name}/json`);
    if (r.status !== 200) continue;
    const st = JSON.parse(r.text).State ?? {};
    if (st.Health) {
      if (st.Health.Status === 'healthy') return;
      if (st.Health.Status === 'unhealthy') throw new Error('Neuer Container ist unhealthy');
    } else if (st.Running) {
      runningSince ||= Date.now();
      if (Date.now() - runningSince > 15_000) return;
    } else if (st.Status === 'exited') {
      throw new Error('Neuer Container wurde beendet');
    }
  }
  throw new Error('Neuer Container wurde nicht rechtzeitig gesund');
}

/** Ein Befehl in einem Wegwerf-Container aus dem alten Image, mit denselben Datenordnern und ohne Netz. */
async function runOnData(name: string, info: any, dir: string, script: string): Promise<void> {
  const tmp = `${name}-backup`;
  await docker('DELETE', `/containers/${tmp}?force=true`);
  const cr = await docker('POST', `/containers/create?name=${tmp}`, {
    Image: info.Image,
    User: info.Config.User,
    WorkingDir: dir,
    Entrypoint: ['sh', '-c'],
    Cmd: [script],
    Healthcheck: { Test: ['NONE'] },
    HostConfig: { VolumesFrom: [info.Id], NetworkMode: 'none', CapDrop: ['ALL'] },
  });
  if (cr.status !== 201) throw new Error(`Hilfscontainer: HTTP ${cr.status} ${cr.text.slice(0, 200)}`);
  try {
    const st = await docker('POST', `/containers/${tmp}/start`);
    if (st.status >= 300) throw new Error(`Hilfscontainer: Start HTTP ${st.status}`);
    const w = await docker('POST', `/containers/${tmp}/wait`, undefined, 300_000);
    const code = w.status === 200 ? JSON.parse(w.text).StatusCode : null;
    if (code !== 0) throw new Error(`Hilfscontainer endete mit ${code}`);
  } finally {
    await docker('DELETE', `/containers/${tmp}?force=true`);
  }
}

async function runUpdate(reqTag?: string, NAME: string = SELF_NAME, ALLOWED_IMAGE: string = SELF_IMAGE): Promise<void> {
  state.target = NAME;
  state.phase = 'running';
  state.message = 'Update läuft';
  state.startedAt = new Date().toISOString();
  state.finishedAt = null;
  state.log = [];
  let oldRenamed = false;
  let newCreated = false;
  // gesetzt, sobald eine Sicherung zum Zurückspielen vorliegt
  let restore: (() => Promise<void>) | null = null;
  try {
    const ins = await docker('GET', `/containers/${NAME}/json`);
    if (ins.status !== 200) throw new Error(`Container ${NAME} nicht gefunden (HTTP ${ins.status})`);
    const info = JSON.parse(ins.text);
    const { repo, tag: curTag } = splitRef(info.Config.Image);
    if (repo !== ALLOWED_IMAGE) throw new Error(`Image ${repo} ist nicht freigegeben`);
    const tag = reqTag ?? curTag;
    if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/.test(tag)) throw new Error('Ungültiger Tag');
    state.from = curTag;
    state.to = tag;
    const target = `${repo}:${tag}`;

    log(`Lade ${target}`);
    const pull = await docker('POST', `/images/create?fromImage=${encodeURIComponent(repo)}&tag=${encodeURIComponent(tag)}`, undefined, 600_000);
    if (pull.status !== 200) throw new Error(`Pull fehlgeschlagen: HTTP ${pull.status}`);
    for (const line of pull.text.split('\n')) {
      if (!line.trim()) continue;
      let j: any;
      try {
        j = JSON.parse(line);
      } catch {
        continue;
      }
      if (j.error) throw new Error(`Pull: ${j.error}`);
    }

    const img = await docker('GET', `/images/${target}/json`);
    if (img.status !== 200) throw new Error(`Image ${target} nicht gefunden (HTTP ${img.status})`);
    const newImage = JSON.parse(img.text);
    if (newImage.Id === info.Image && tag === curTag) {
      state.phase = 'ok';
      state.message = 'Bereits aktuell';
      log(state.message);
      return;
    }
    const oldImg = await docker('GET', `/images/${info.Image}/json`);
    const oldImage = oldImg.status === 200 ? JSON.parse(oldImg.text) : null;
    const body = buildCreateBody(info, oldImage, target);

    await docker('DELETE', `/containers/${NAME}-old?force=true`);
    log('Stoppe den alten Container');
    await docker('POST', `/containers/${NAME}/stop?t=30`, undefined, 60_000);
    const ren = await docker('POST', `/containers/${NAME}/rename?name=${NAME}-old`);
    if (ren.status >= 300) throw new Error(`Umbenennen fehlgeschlagen: HTTP ${ren.status}`);
    oldRenamed = true;

    const data = DATA_BACKUP[NAME];
    if (data) {
      log('Sichere Datenbank und Einstellungen');
      await runOnData(NAME, info, data.dir, data.save);
      restore = () => runOnData(NAME, info, data.dir, data.restore);
    }

    log('Lege den neuen Container an');
    const cr = await docker('POST', `/containers/create?name=${encodeURIComponent(NAME)}`, body);
    if (cr.status !== 201) throw new Error(`Anlegen fehlgeschlagen: HTTP ${cr.status} ${cr.text.slice(0, 300)}`);
    newCreated = true;
    const st = await docker('POST', `/containers/${NAME}/start`);
    if (st.status >= 300 && st.status !== 304) throw new Error(`Start fehlgeschlagen: HTTP ${st.status} ${st.text.slice(0, 300)}`);
    log('Warte auf einen gesunden Container');
    await waitHealthy(NAME);

    await docker('DELETE', `/containers/${NAME}-old?force=true`);
    state.phase = 'ok';
    state.message = `Aktualisiert auf ${tag}`;
    log(state.message);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    log(`Fehler: ${msg}`);
    if (oldRenamed) {
      try {
        if (newCreated) await docker('DELETE', `/containers/${NAME}?force=true`);
        let note = '';
        // Die neue Version kann die Datenbank schon umgebaut haben
        if (newCreated && restore) {
          try {
            await restore();
            log('Sicherung zurückgespielt');
          } catch (e3) {
            note = ' (Sicherung in backups/pre-update.tar.gz nicht zurückgespielt)';
            log(`Zurückspielen fehlgeschlagen: ${e3 instanceof Error ? e3.message : String(e3)}`);
          }
        }
        await docker('POST', `/containers/${NAME}-old/rename?name=${NAME}`);
        await docker('POST', `/containers/${NAME}/start`);
        state.phase = 'rolled_back';
        state.message = `Zurückgesetzt: ${msg}${note}`;
        log('Alter Container wieder gestartet');
      } catch (e2) {
        state.phase = 'failed';
        state.message = `Zurücksetzen fehlgeschlagen: ${e2 instanceof Error ? e2.message : String(e2)} (Ursprung: ${msg})`;
        log(state.message);
      }
    } else {
      state.phase = 'failed';
      state.message = msg;
    }
  } finally {
    state.finishedAt = new Date().toISOString();
  }
}

/** Solange der Updater ersetzt wird, nimmt er keine neuen Aufträge an. */
let handover = false;

/** Erneuert nach einem Managarr-Update auch den Updater. Sich selbst kann er nicht tauschen, das übernimmt ein kurzlebiger Hilfscontainer aus dem neuen Image. */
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

function safeEq(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

if (TOKEN.length < 16) console.warn('[updater] UPDATER_TOKEN fehlt oder ist zu kurz (mindestens 16 Zeichen): alle Aufrufe werden abgelehnt');

const server = http.createServer((req, res) => {
  const send = (code: number, obj: unknown) => {
    const b = JSON.stringify(obj);
    res.writeHead(code, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(b) });
    res.end(b);
  };
  const path = (req.url ?? '/').split('?')[0];
  if (req.method === 'GET' && path === '/healthz') return send(200, { status: 'ok', version: VERSION });
  if (TOKEN.length < 16 || !safeEq(req.headers.authorization ?? '', `Bearer ${TOKEN}`)) return send(401, { error: 'Nicht autorisiert' });
  if (req.method === 'GET' && path === '/status') return send(200, { version: VERSION, ...state });
  if (req.method === 'GET' && path === '/service/status') return send(200, { phase: state.phase, message: state.message, target: state.target });
  if (req.method === 'POST' && path === '/service') {
    let data = '';
    req.on('data', (c: Buffer) => {
      data += c.toString('utf8');
      if (data.length > 1024) req.destroy();
    });
    req.on('end', () => {
      if (state.phase === 'running' || handover) return send(409, { error: 'Ein Update läuft schon' });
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
  if (req.method === 'POST' && path === '/update') {
    let data = '';
    req.on('data', (c: Buffer) => {
      data += c.toString('utf8');
      if (data.length > 4096) req.destroy();
    });
    req.on('end', () => {
      if (state.phase === 'running' || handover) return send(409, { error: 'Ein Update läuft schon' });
      let tag: string | undefined;
      try {
        const j = data ? JSON.parse(data) : {};
        tag = typeof j.tag === 'string' ? j.tag : undefined;
      } catch {
        return send(400, { error: 'Ungültiges JSON' });
      }
      void runUpdate(tag).then(() => (state.phase === 'ok' && state.to ? replaceSelf(state.to) : undefined));
      send(202, { accepted: true });
    });
    return;
  }
  send(404, { error: 'Nicht gefunden' });
});

async function main(): Promise<void> {
  if (process.argv[2] === '--replace-updater') {
    // Kurz warten, damit der alte Updater seinen Abschluss noch melden kann
    await new Promise((r) => setTimeout(r, 5000));
    await runUpdate(process.argv[3], UPDATER_NAME, SELF_IMAGE);
    process.exit((state.phase as Phase) === 'ok' ? 0 : 1);
  }
  // Als erster Prozess im Container würde Node SIGTERM sonst ignorieren (30 Sekunden Wartezeit beim Stoppen)
  process.on('SIGTERM', () => process.exit(0));
  for (const ms of [90_000, 180_000]) setTimeout(() => void removeHelper().catch(() => undefined), ms).unref();
  server.listen(PORT, '127.0.0.1', () => console.log(`[updater] ${VERSION} hört auf 127.0.0.1:${PORT}, Container "${SELF_NAME}", Image ${SELF_IMAGE}`));
}

void main();
