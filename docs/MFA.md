# Zweiter Faktor (MFA) und Anmeldeschutz

## Einrichten
Einstellungen, Konto, „MFA einrichten“: QR-Code scannen, Code bestätigen, die 10 Wiederherstellungscodes sichern. Gilt für lokale Konten, Jellyfin und Microsoft.

## Verlorenes Handy
- Wiederherstellungscode statt des App-Codes eingeben (jeder gilt einmal).
- Ein Admin setzt MFA unter Einstellungen, Benutzer zurück.
- Letzter Admin, auf dem Server: `docker exec managarr node --disable-warning=ExperimentalWarning apps/server/dist/mfa-reset.js <Benutzername>`

## Schutz
- Der Schlüssel liegt verschlüsselt (AES-256-GCM) in der Datenbank, jeder Code gilt nur einmal.
- Fünf falsche Codes sperren 15 Minuten.
- Passwort: 5 Fehlversuche je IP und Name, 20 je Konto, dann 15 Minuten Sperre.
- Sitzungen: 14 Tage ohne Nutzung, spätestens 30 Tage nach der Anmeldung.
- `TRUST_PROXY` (Standard `loopback`): Nur diesem Proxy wird `X-Forwarded-For` geglaubt.
