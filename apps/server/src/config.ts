import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const env = process.env;
const here = dirname(fileURLToPath(import.meta.url));

function int(v: string | undefined, fallback: number): number {
  const n = Number(v);
  return v !== undefined && v !== '' && Number.isFinite(n) ? n : fallback;
}

function readVersion(): string {
  if (env.APP_VERSION) return env.APP_VERSION;
  try {
    const pkg = JSON.parse(readFileSync(resolve(here, '../../../package.json'), 'utf8')) as { version?: string };
    return pkg.version ? `${pkg.version}-dev` : 'dev';
  } catch {
    return 'dev';
  }
}

const version = readVersion();
const dataDir = resolve(env.DATA_DIR ?? './data');
mkdirSync(dataDir, { recursive: true });

function loadSecret(): Buffer {
  const fromEnv = env.SECRET_KEY;
  if (fromEnv && /^[0-9a-f]{64}$/i.test(fromEnv)) return Buffer.from(fromEnv, 'hex');
  const file = join(dataDir, 'secret.key');
  if (existsSync(file)) return Buffer.from(readFileSync(file, 'utf8').trim(), 'hex');
  const key = randomBytes(32);
  writeFileSync(file, key.toString('hex'), { mode: 0o600 });
  return key;
}

export const config = {
  version,
  /** Entwicklungsstand ohne Release: kein Selbst-Update */
  isDev: version === 'dev' || version.endsWith('-dev') || version === 'ci',
  port: int(env.PORT, 8420),
  host: env.HOST ?? '127.0.0.1',
  dataDir,
  mediaDir: env.MEDIA_DIR ?? '/media',
  webDir: env.WEB_DIR ?? resolve(here, '../../web/dist'),
  repo: env.GITHUB_REPO ?? 'dominikramachers/enhanced-managarr',
  updaterUrl: env.UPDATER_URL ?? `http://127.0.0.1:${int(env.UPDATER_PORT, 8421)}`,
  updaterToken: env.UPDATER_TOKEN ?? '',
  cookieSecure: env.COOKIE_SECURE !== 'false',
  secretKey: loadSecret(),
};
