/**
 * Notfall: MFA eines Kontos direkt auf dem Server zurücksetzen.
 * docker exec managarr node --disable-warning=ExperimentalWarning apps/server/dist/mfa-reset.js <Benutzername>
 */
import { audit } from './audit.js';
import { get, migrate, run } from './db.js';

migrate();
const name = process.argv[2] ?? '';
const u = get<{ id: number; username: string }>('SELECT id, username FROM users WHERE username = ?', name);
if (!u) {
  console.error(name ? `Benutzer „${name}“ nicht gefunden` : 'Aufruf: mfa-reset.js <Benutzername>');
  process.exit(1);
}
run('DELETE FROM mfa WHERE user_id = ?', u.id);
run('DELETE FROM login_fails');
run('DELETE FROM sessions WHERE user_id = ?', u.id);
audit('Server', 'mfa.zuruecksetzen', u.username, 'ok');
console.log(`MFA für „${u.username}“ zurückgesetzt, Anmeldesperren aufgehoben.`);
