# Changelog

## Unreleased

- Katalog: Umschalter zwischen Raster und Liste (die Auswahl wird im Browser gemerkt). Die Liste zeigt Cover, Art, Jahr, Genres, Größe, Abrufe, Seerr-Status und die beteiligten Systeme.
- Oberfläche: Pfeil in den Auswahlfeldern sitzt jetzt mit Abstand zum Rand.

## 0.0.1

- Erstes Gerüst (Phase 0 und Beginn Phase 1): Fastify-Server mit SQLite, lokale Anmeldung (Rollen Admin, Verwalter, Betrachter), API-Tokens, Audit-Log.
- Konnektoren für Radarr, Sonarr, Prowlarr, SABnzbd, Seerr und Jellyfin mit Verbindungstest. Zugangsdaten liegen verschlüsselt (AES-256-GCM) in der Datenbank.
- Monitoring-API für Zabbix und Prometheus: `/api/v1/monitor/summary`, `/api/v1/monitor/components`, `/metrics`, `/healthz`.
- Katalog (lesend): Jellyfin, Radarr, Sonarr und Seerr werden zusammengeführt (Suche, Filter, Sortierung, Cover, Abrufe je Nutzer aus den Jellyfin-Nutzerdaten).
- Selbst-Update: Prüfung auf neue GitHub-Releases, Installation über den separaten Updater-Container mit Datenbanksicherung und Zurücksetzen bei Fehlern.
- Oberfläche (React) mit Übersicht, Katalog und Einstellungen.
- Release-Workflow (Version eintragen, Docker-Image nach GHCR, GitHub-Release).
