import glob, os, subprocess, sys, tarfile, tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.dont_write_bytecode = True
import patch_server, patch_data, patch_web  # noqa: E402,F401
from patch_server import rep

rep('apps/server/src/mfa.ts', 'export const mustSetup = (userId: number, role: Role): boolean', 'export const mustSetup = (userId: number, role: Role | undefined): boolean')

# QR-Bibliothek als einzelne Datei übernehmen (MIT), ohne neue Abhängigkeit
with tempfile.TemporaryDirectory() as d:
    subprocess.run(['npm', 'pack', 'qrcode-generator@2.0.4'], cwd=d, check=True)
    with tarfile.open(glob.glob(d + '/*.tgz')[0]) as t:
        code = t.extractfile('package/dist/qrcode.mjs').read()
    with open('apps/web/src/vendor/qrcode.mjs', 'wb') as f:
        f.write(b'// qrcode-generator 2.0.4, MIT, (c) Kazuhiko Arase\n' + code)

rep('CHANGELOG.md', '## Unreleased\n\n', '''## Unreleased

- **MFA** (Authenticator-App) je Benutzer, auch für Jellyfin- und Microsoft-Konten, mit QR-Code und 10 Wiederherstellungscodes. Admins können MFA zurücksetzen und für Admins zur Pflicht machen. Notfall: `apps/server/dist/mfa-reset.js`.
- **Sicherheit**: Die Client-IP lässt sich nicht mehr über `X-Forwarded-For` fälschen (`TRUST_PROXY`, Standard `loopback`). Die Anmeldesperre gilt zusätzlich je Konto und übersteht Neustarts. Sitzungen enden spätestens nach 30 Tagen. HSTS-Header.
- **E-Mail-Empfänger** als Blöcke im Eingabefeld.
- **Aufräumen**: Vorlagen „Duplikate“, „Niedrige Qualität“ (mit Suche) und „Beendete Serien“. Sie greifen nach dem ersten Katalogabgleich.
- **Monitoring-API**: `hygiene` mit den Anzahlen der Befunde.
- **Protokoll** mit lesbaren Texten; die interaktive Suche nennt einzelne gesperrte Indexer.
''')

for f in ('patch_server.py', 'patch_data.py', 'patch_web.py'):
    os.remove('tools/screenshots/' + f)
