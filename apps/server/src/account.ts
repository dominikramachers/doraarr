import type { FastifyInstance } from 'fastify';
import { audit } from './audit.js';
import { loadConnector } from './connectors/index.js';
import { get, getSetting, setSetting } from './db.js';

/**
 * Anmeldeart eines Kontos und wo das Passwort geändert wird.
 * Nur lokale Konten haben ein Passwort in DORAarr; bei Jellyfin und Microsoft liegt es dort.
 */

export type AccountKind = 'local' | 'jellyfin' | 'microsoft';

export const MS_ACCOUNT_URL = 'https://account.microsoft.com';

function cleanUrl(v: string): string | undefined {
  try {
    const u = new URL(v.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return undefined;
    return u.origin + u.pathname.replace(/\/+$/, '');
  } catch {
    return undefined;
  }
}

const isLocalHost = (h: string): boolean => h === 'localhost' || h.startsWith('127.') || h === '[::1]' || h === 'host.docker.internal';

/** Adresse, unter der Benutzer Jellyfin öffnen: eigene Angabe, sonst die Adresse des Konnektors (wenn sie nicht lokal ist). */
export function jfPublicUrl(): { url: string; custom: boolean } {
  const own = getSetting('sso.jf.publicUrl', '');
  if (own) return { url: own, custom: true };
  const c = loadConnector('jellyfin');
  const u = c ? cleanUrl(c.baseUrl) : undefined;
  if (u && !isLocalHost(new URL(u).hostname)) return { url: u, custom: false };
  return { url: '', custom: false };
}

export function accountOf(userId: number): { kind: AccountKind; url: string | null } {
  const r = get<{ provider: string }>(
    "SELECT provider FROM identities WHERE user_id = ? AND provider IN ('jellyfin','microsoft','microsoft-pending') LIMIT 1",
    userId,
  );
  if (!r) return { kind: 'local', url: null };
  if (r.provider === 'jellyfin') return { kind: 'jellyfin', url: jfPublicUrl().url || null };
  return { kind: 'microsoft', url: MS_ACCOUNT_URL };
}

const admin = { config: { perm: 'admin' as const } };
const read = { config: { perm: 'read' as const } };

export async function accountRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/auth/account', read, async (req) => {
    const p = req.principal;
    return p && p.kind === 'user' ? accountOf(p.id) : { kind: 'local' as const, url: null };
  });

  app.get('/api/v1/auth/sso/jellyfin-url', admin, async () => {
    const own = getSetting('sso.jf.publicUrl', '');
    return { url: own, effective: jfPublicUrl().url };
  });

  app.put('/api/v1/auth/sso/jellyfin-url', admin, async (req, reply) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const raw = typeof b.url === 'string' ? b.url.trim() : '';
    if (raw.length > 200) return reply.code(400).send({ error: 'Die Adresse ist zu lang' });
    let url = '';
    if (raw) {
      const c = cleanUrl(raw);
      if (!c) return reply.code(400).send({ error: 'Bitte eine Adresse mit https:// angeben, zum Beispiel https://watch.example.org' });
      url = c;
    }
    setSetting('sso.jf.publicUrl', url);
    audit(req.principal?.name, 'sso.jellyfin.adresse', undefined, 'ok');
    return { url, effective: jfPublicUrl().url };
  });

  void get; // get wird für accountOf gebraucht
}
