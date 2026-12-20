# Mitarbeit

```bash
npm install
npm run dev:server   # API auf http://127.0.0.1:8420
npm run dev:web      # Oberfläche auf http://127.0.0.1:5173 (leitet /api weiter)
npm run typecheck
npm test
```

- Node 24 oder neuer.
- Änderungen am Verhalten kommen in `CHANGELOG.md` unter **Unreleased**. Der Release-Workflow macht daraus den Abschnitt der neuen Version.
- Neue Aufrufe gegen Radarr, Sonarr, Prowlarr, SABnzbd, Seerr oder Jellyfin zuerst gegen eine echte Instanz prüfen und in `docs/API-VERIFICATION.md` eintragen.
