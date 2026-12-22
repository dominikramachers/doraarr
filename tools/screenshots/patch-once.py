import pathlib, subprocess

api = pathlib.Path('docs/API-VERIFICATION.md')
old = pathlib.Path('docs/ACTIONS.md')
body = old.read_text(encoding='utf-8').split('\n', 1)[1]
body = body.replace('Ergebnisse zurück in [API-VERIFICATION.md](API-VERIFICATION.md) → „Noch offen“: ', 'Stand zu „Noch offen“: ').replace('\n## ', '\n### ')
api.write_text(api.read_text(encoding='utf-8').rstrip() + '\n\n## Aktionen: Suche, Monitoring, Queue, Hinzufügen, Löschen\n' + body, encoding='utf-8')
old.unlink()

refs = subprocess.run(['git', 'grep', '-l', 'ACTIONS.md', '--', '*.md', '*.ts', '*.tsx'], capture_output=True, text=True).stdout.split()
for f in refs:
    if f == 'CHANGELOG.md':
        continue
    p = pathlib.Path(f)
    p.write_text(p.read_text(encoding='utf-8').replace('ACTIONS.md', 'API-VERIFICATION.md'), encoding='utf-8')

pathlib.Path('docs/MFA.md').write_text('''# Zweiter Faktor (MFA) und Anmeldeschutz

## Einrichten
Einstellungen, Konto, „MFA einrichten“: QR-Code scannen, Code bestätigen, die 10 Wiederherstellungscodes sichern. Gilt für lokale Konten, Jellyfin und Microsoft.

## Verlorenes Handy
- Wiederherstellungscode statt des App-Codes eingeben (jeder gilt einmal).
- Ein Admin setzt MFA unter Einstellungen, Benutzer zurück.
- Letzter Admin, auf dem Server: `docker exec doraarr node --disable-warning=ExperimentalWarning apps/server/dist/mfa-reset.js <Benutzername>`

## Schutz
- Der Schlüssel liegt verschlüsselt (AES-256-GCM) in der Datenbank, jeder Code gilt nur einmal.
- Fünf falsche Codes sperren 15 Minuten.
- Passwort: 5 Fehlversuche je IP und Name, 20 je Konto, dann 15 Minuten Sperre.
- Sitzungen: 14 Tage ohne Nutzung, spätestens 30 Tage nach der Anmeldung.
- `TRUST_PROXY` (Standard `loopback`): Nur diesem Proxy wird `X-Forwarded-For` geglaubt.
''', encoding='utf-8')

subprocess.run(['git', 'add', '-A', 'docs'] + refs, check=True)
hits = subprocess.run(['git', 'grep', '-n', 'verügbar', '--', 'apps', 'docs', 'CHANGELOG.md'], capture_output=True, text=True).stdout
assert not hits, hits
