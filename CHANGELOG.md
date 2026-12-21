# Changelog

## Unreleased

- Neue Seiten in der Seitenleiste: **Downloads** (Kennzahlen, Warteschlange mit Serien je Serie und aufklappbaren Folgen, zuletzt abgeschlossen, gesperrte Indexer; aktualisiert alle 5 Sekunden) und **Views** (Abrufe gesamt, nie gesehen, Nutzer, meist gesehen, zuletzt gesehen, größte nie gesehene Titel, Verweise in den Katalog nach Abrufen sortiert).
- Übersicht verschlankt: Kachel „Speicher frei“ entfernt (Warnung bei wenig Platz bleibt unter Handlungsbedarf), Downloads und Nutzungslisten ausgelagert. Es bleiben Kennzahlen, Handlungsbedarf neben den offenen Anfragen, Zuwachs, Genres, zuletzt hinzugefügt, überwacht ohne Datei, Komponenten und Unstimmigkeiten. Die Kacheln „Nie gesehen“ und „Downloads“ führen auf die neuen Seiten.
- Cover: Titel, die nicht in Jellyfin liegen (z. B. „Überwacht, aber noch ohne Datei“), bekommen ihr Bild jetzt von Radarr bzw. Sonarr (`/api/v3/mediacover/<id>/poster-<höhe>.jpg`). Das gilt auch für den Katalog.
- Handy: Die untere Leiste passt jetzt auch mit fünf Einträgen.

## 0.0.3

- Release-Skript legt nach jedem Release automatisch wieder einen `Unreleased`-Abschnitt an.

## 0.0.2

- Oberfläche komplett neu gestaltet: Kino-Look mit Seitenleiste (auf dem Handy untere Leiste), warmem Projektorlicht, Serifenschrift für Titel und Zahlen, Kennzahlen als Eintrittskarten, Aussteuerungs-Balken, Filmkorn und Filmperforation. Neue Anmeldeseite.
- Einstellungen neu aufgebaut: Seitenwahl mit Symbolen, Konnektoren als Karten mit Dienst-Logo, Statuslicht, Version und Antwortzeit, Schalter statt Häkchen, Benutzer mit Avataren und Rollenwahl, Tokens mit Kopierfunktion, System mit großer Versionsanzeige und Wahl des Update-Modus als Karten.
- Logos von Radarr, Sonarr, Prowlarr, SABnzbd, Seerr und Jellyfin bei den Konnektoren, in der Übersicht (Status im Seitenkopf, Komponenten) und im Katalog (beteiligte Systeme).
- Übersicht neu: Kennzahlen (Filme, Serien, nie gesehen, freier Speicher, Downloads, offene Anfragen), Handlungsbedarf (Komponenten, gesperrte Indexer, Downloads mit Problem, Speicher, Abgleich, Update), laufende Downloads aus Radarr, Sonarr und SABnzbd (bei Serien je Serie mit aufklappbaren Folgen), offene Seerr-Anfragen, Zuwachs je Monat, Genres, Nutzerstatistik sowie Listen „Größte nie gesehene Titel“, „Meist gesehen“, „Zuletzt gesehen“, „Zuletzt hinzugefügt“ und „Überwacht, aber noch ohne Datei“. Die Kacheln verweisen mit passenden Filtern in den Katalog.
- Katalog: Filter lassen sich über die Adresse vorgeben (z. B. `#/katalog?played=never&sort=size&dir=desc`).
- Abgleich: Serien, die Sonarr nicht verwaltet, bekommen ihre Größe aus den Folgendateien in Jellyfin.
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
