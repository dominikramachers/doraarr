def rep(path, old, new, count=1):
    s = open(path, encoding='utf-8').read()
    n = s.count(old)
    assert n == count, f'{path}: {n}x statt {count}x: {old[:80]!r}'
    open(path, 'w', encoding='utf-8').write(s.replace(old, new))

S = 'apps/server/src/'

# Datenbank
rep(S+'db.ts', '];\n\nexport function migrate', '''  // Zweiter Faktor, dauerhafte Anmeldesperre und Angaben für weitere Aufräum-Vorlagen
  `
ALTER TABLE media ADD COLUMN versions INTEGER;
ALTER TABLE media ADD COLUMN resolution INTEGER;
ALTER TABLE media ADD COLUMN series_ended INTEGER;
CREATE TABLE login_fails (k TEXT PRIMARY KEY, n INTEGER NOT NULL, until_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE mfa (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  secret_enc TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0,
  last_step INTEGER NOT NULL DEFAULT 0,
  recovery TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);
`,
];

export function migrate''')

# Anmeldung
p = S+'auth.ts'
rep(p, "import { allowed,", "import { blocked, clearFails, noteFail } from './lockout.js';\nimport { issueLogin, mustSetup, type Issued } from './mfa.js';\nimport { allowed,")
rep(p, "export const SESSION_MS = 14 * 24 * 3600 * 1000;", "export const SESSION_MS = 14 * 24 * 3600 * 1000;\n/** Höchstdauer ab Anmeldung, auch bei laufender Nutzung */\nexport const MAX_SESSION_MS = 30 * 24 * 3600 * 1000;\n/** Diese Wege bleiben offen, solange ein Admin MFA noch einrichten muss */\nconst MFA_SETUP_OK = /^\\/api\\/v1\\/auth\\/(mfa(\\/(setup|confirm))?|logout|account|password)$/;")
rep(p, "ip,\n    ua,\n  );\n  return token;", "ip,\n    ua,\n  );\n  return token;", 1)
rep(p, "get<{ expires_at: string; last_seen: string;", "get<{ created_at: string; expires_at: string; last_seen: string;")
rep(p, "'SELECT s.expires_at, s.last_seen,", "'SELECT s.created_at, s.expires_at, s.last_seen,")
rep(p, "if (!r || r.disabled || r.expires_at < iso(Date.now())) return undefined;\n  const now = Date.now();", "if (!r || r.disabled || r.expires_at < iso(Date.now())) return undefined;\n  const now = Date.now();\n  const end = Date.parse(r.created_at) + MAX_SESSION_MS;\n  if (now > end) return undefined;")
rep(p, "iso(now + SESSION_MS), h);", "iso(Math.min(now + SESSION_MS, end)), h);")
rep(p, "return reply.code(403).send({ error: 'Keine Berechtigung' });\n", "return reply.code(403).send({ error: 'Keine Berechtigung' });\n    if (p.kind === 'user' && mustSetup(p.id, p.role) && !MFA_SETUP_OK.test(path)) {\n      return reply.code(403).send({ error: 'Bitte zuerst den zweiten Faktor (MFA) einrichten' });\n    }\n")
rep(p, "const attempts = new Map<string, { n: number; until: number }>();\nlet dummy", "let dummy")
rep(p, "): Promise<{ token: string; user: ReturnType<typeof publicUser> } | { error: string; status: number }> {", "): Promise<Issued | { error: string; status: number }> {")
rep(p, """  const a = attempts.get(key);
  if (a && a.until > Date.now()) return""", """  const account = `acc|${username.toLowerCase()}`;
  if (blocked(key) || blocked(account)) return""")
rep(p, """    if (attempts.size > 5000) attempts.clear();
    const n = (a?.n ?? 0) + 1;
    attempts.set(key, { n, until: n >= 5 ? Date.now() + 15 * 60_000 : 0 });
""", """    noteFail(key);
    noteFail(account, 20);
""")
rep(p, "  attempts.delete(key);\n", "  clearFails(key);\n  clearFails(account);\n")
rep(p, "return { token: createSession(u.id, ip, ua), user: publicUser(u) };", "return issueLogin(publicUser(u), ip, ua);")

# SSO
p = S+'sso.ts'
rep(p, "import { createSession, publicUser } from './auth.js';", "import { publicUser } from './auth.js';\nimport { blocked, clearFails, noteFail } from './lockout.js';\nimport { issueLogin } from './mfa.js';")
s = open(p, encoding='utf-8').read()
a = s.index('// ---- Fehlversuche ----')
b = s.index('// ---- Benutzer ----')
open(p, 'w', encoding='utf-8').write(s[:a] + s[b:])
rep(p, "return { token: createSession(u.id, ip, ua), user: publicUser(u) };", "return issueLogin(publicUser(u), ip, ua);")
rep(p, "if (blocked(key)) throw new SsoError('Zu viele Fehlversuche, bitte später erneut versuchen', 429);\n  let a: JfUser;\n  try {\n    a = await jfAuthenticate(username, password);\n  } catch (e) {\n    if (e instanceof SsoError && e.status === 401) noteFail(key);\n    throw e;\n  }\n  let id", "const account = `jfacc|${username.toLowerCase()}`;\n  if (blocked(key) || blocked(account)) throw new SsoError('Zu viele Fehlversuche, bitte später erneut versuchen', 429);\n  let a: JfUser;\n  try {\n    a = await jfAuthenticate(username, password);\n  } catch (e) {\n    if (e instanceof SsoError && e.status === 401) {\n      noteFail(key);\n      noteFail(account, 20);\n    }\n    throw e;\n  }\n  let id")
rep(p, "  clearFails(key);\n  const s = startSession", "  clearFails(key);\n  clearFails(account);\n  const s = startSession")

# Routen
p = S+'routes/auth.ts'
rep(p, "import { ssoRoutes } from './sso.js';", "import { ssoRoutes } from './sso.js';\nimport { mfaRoutes } from './mfa.js';\nimport { CHALLENGE_SEC, MFA_COOKIE, mustSetup } from '../mfa.js';")
rep(p, "await app.register(accountRoutes);", "await app.register(accountRoutes);\n  await app.register(mfaRoutes);")
rep(p, "return { user: p && p.kind === 'user' ? (userById(p.id) ?? null) : null };", "const u = p && p.kind === 'user' ? userById(p.id) : undefined;\n    return { user: u ? { ...u, mustSetupMfa: mustSetup(u.id, u.role) } : null };")
rep(p, "    reply.setCookie(COOKIE, r.token,", "    if (r.challenge !== undefined) {\n      reply.setCookie(MFA_COOKIE, r.challenge, { httpOnly: true, sameSite: 'strict', secure: config.cookieSecure, path: '/api/v1/auth', maxAge: CHALLENGE_SEC });\n      return { mfa: true };\n    }\n    reply.setCookie(COOKIE, r.token,")

p = S+'routes/sso.ts'
rep(p, "import { OIDC_COOKIE,", "import { CHALLENGE_SEC, MFA_COOKIE } from '../mfa.js';\nimport { OIDC_COOKIE,")
rep(p, "      // Lax statt Strict:", "      if (s.challenge !== undefined) {\n        reply.setCookie(MFA_COOKIE, s.challenge, { httpOnly: true, sameSite: 'lax', secure: config.cookieSecure, path: '/api/v1/auth', maxAge: CHALLENGE_SEC });\n        return reply.code(302).header('Location', '/?mfa=1').send();\n      }\n      // Lax statt Strict:")

p = S+'routes/admin.ts'
rep(p, "last_login AS lastLogin FROM users ORDER BY username'", "last_login AS lastLogin, (SELECT enabled FROM mfa WHERE mfa.user_id = users.id) AS mfa FROM users ORDER BY username'")

p = S+'index.ts'
rep(p, "trustProxy: true,", "// Nur dem Tunnel bzw. Reverse Proxy auf diesem Rechner glauben, sonst ist die Client-IP fälschbar\n    trustProxy: process.env.TRUST_PROXY || 'loopback',")
rep(p, "    reply.header('X-Frame-Options', 'DENY');\n", "    reply.header('X-Frame-Options', 'DENY');\n    if (config.cookieSecure) reply.header('Strict-Transport-Security', 'max-age=31536000');\n")
