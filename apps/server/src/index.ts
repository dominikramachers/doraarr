import { existsSync } from 'node:fs';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import { config } from './config.js';
import { backup, db, migrate } from './db.js';
import { ensureBootstrapAdmin, purgeSessions, registerAuth } from './auth.js';
import { seedConnectorsFromEnv } from './connectors/index.js';
import { authRoutes } from './routes/auth.js';
import { adminRoutes } from './routes/admin.js';
import { systemRoutes } from './routes/system.js';
import { mediaRoutes } from './routes/media.js';
import { dashboardRoutes } from './routes/dashboard.js';
import { actionRoutes } from './routes/actions.js';
import { phase3Routes } from './routes/phase3.js';
import { hygieneRoutes } from './routes/hygiene.js';
import { phase5Routes } from './routes/phase5.js';
import { indexerRoutes, registerIndexerGuard } from './indexers.js';
import { startNotifier } from './notify.js';
import { downloadRoutes } from './routes/downloads.js';
import { startDownloadWatch } from './downloads.js';
import { importRoutes } from './routes/imports.js';
import { libraryRoutes } from './routes/library.js';
import { startSyncScheduler } from './sync.js';
import { startUpdateScheduler } from './update.js';

async function main(): Promise<void> {
  migrate();
  seedConnectorsFromEnv();
  await ensureBootstrapAdmin();

  const app = Fastify({
    // Nur dem Tunnel bzw. Reverse Proxy auf diesem Rechner glauben, sonst ist die Client-IP fälschbar
    trustProxy: process.env.TRUST_PROXY || 'loopback',
    bodyLimit: 1024 * 1024,
    logger: {
      level: process.env.LOG_LEVEL ?? 'info',
      serializers: {
        // Tokens in der Adresse (Zabbix) nie ins Protokoll schreiben
        req(req: { method: string; url: string }) {
          return { method: req.method, url: req.url.replace(/token=[^&]+/g, 'token=***') };
        },
      },
    },
  });

  await app.register(cookie);

  app.addHook('onSend', async (_req, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    if (config.cookieSecure) reply.header('Strict-Transport-Security', 'max-age=31536000');
    reply.header('Referrer-Policy', 'same-origin');
    reply.header(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    );
    return payload;
  });

  registerAuth(app);
  // Wächter vor den Such-Endpunkten: muss vor den Routen stehen, die er schützt
  registerIndexerGuard(app);
  await app.register(authRoutes);
  await app.register(adminRoutes);
  await app.register(systemRoutes);
  await app.register(mediaRoutes);
  await app.register(dashboardRoutes);
  await app.register(actionRoutes);
  await app.register(phase3Routes);
  await app.register(hygieneRoutes);
  await app.register(phase5Routes);
  await app.register(indexerRoutes);
  await app.register(downloadRoutes);
  await app.register(importRoutes);
  await app.register(libraryRoutes);

  if (existsSync(config.webDir)) {
    await app.register(fastifyStatic, { root: config.webDir });
    // iOS und ältere Browser fragen diese Adressen auch ohne Verweis ab
    for (const name of ['-precomposed', '-120x120', '-120x120-precomposed']) {
      app.get(`/apple-touch-icon${name}.png`, (_req, reply) => reply.sendFile('apple-touch-icon.png'));
    }
    app.get('/favicon.ico', (_req, reply) => reply.sendFile('favicon-32.png'));
    app.setNotFoundHandler(async (req, reply) => {
      // Fehlende Bilder nie mit der Startseite beantworten
      if (/\.(png|ico|svg|jpg|webp)(\?|$)/.test(req.url)) return reply.code(404).send({ error: 'Nicht gefunden' });
      if (req.method === 'GET' && !req.url.startsWith('/api/')) return reply.sendFile('index.html');
      return reply.code(404).send({ error: 'Nicht gefunden' });
    });
  } else {
    app.log.warn(`Oberfläche nicht gefunden (${config.webDir}); nur die API läuft`);
  }

  await app.listen({ port: config.port, host: config.host });
  app.log.info(`Managarr ${config.version} läuft auf ${config.host}:${config.port}`);

  startSyncScheduler();
  startUpdateScheduler();
  startNotifier();
  startDownloadWatch();
  setInterval(purgeSessions, 3600_000);
  setTimeout(() => backup('taeglich'), 60_000);
  setInterval(() => backup('taeglich'), 24 * 3600_000);

  const stop = async () => {
    await app.close();
    db.close();
    process.exit(0);
  };
  process.on('SIGTERM', () => void stop());
  process.on('SIGINT', () => void stop());
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
