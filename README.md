<p align="center">
  <img src="docs/assets/logo.svg" alt="Managarr" width="160">
</p>

<h1 align="center">Managarr</h1>

<p align="center">
  <b>Eine Oberfläche für Radarr, Sonarr, Prowlarr, SABnzbd, Seerr und Jellyfin</b><br>
  Katalog mit Abrufen, sauberes Löschen in allen Systemen, Anfragen, Downloads mit Versuchsgrenze, Kalender, Hygiene, Dienst-Updates und eine Monitoring-Schnittstelle für Zabbix.
</p>

<p align="center">
  <a href="https://github.com/dominikramachers/enhanced-managarr/releases"><img src="https://img.shields.io/github/v/release/dominikramachers/enhanced-managarr?include_prereleases&style=flat-square&color=6366f1" alt="Release"></a>
  <a href="https://github.com/dominikramachers/enhanced-managarr/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/dominikramachers/enhanced-managarr/ci.yml?branch=main&style=flat-square&label=Pr%C3%BCfung" alt="Prüfung"></a>
  <img src="https://img.shields.io/badge/Docker-GHCR-14b8a6?style=flat-square&logo=docker&logoColor=white" alt="Docker GHCR">
  <img src="https://img.shields.io/badge/Node-24-6366f1?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node 24">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/dominikramachers/enhanced-managarr?style=flat-square" alt="Lizenz MIT"></a>
  <img src="https://img.shields.io/badge/Status-Alpha-orange?style=flat-square" alt="Status Alpha">
</p>

<p align="center">
  <a href="#-einblicke">Einblicke</a> ·
  <a href="#-funktionen">Funktionen</a> ·
  <a href="#-schnellstart">Schnellstart</a> ·
  <a href="#-updates">Updates</a> ·
  <a href="#-api">API</a> ·
  <a href="#-monitoring-und-zabbix">Monitoring</a> ·
  <a href="#-konfiguration">Konfiguration</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

---

## 🎯 Wozu

Mit Seerr, Radarr, Sonarr und Jellyfin hat jedes System seinen eigenen Stand. Löscht man eine Datei nur auf der Platte, bleibt der Titel in Seerr „Verfügbar“, und Radarr lädt ihn gegebenenfalls neu. Managarr führt alles in einer Oberfläche und einer API zusammen und löscht in der richtigen Reihenfolge in allen Systemen, mit anschließender Prüfung.

## 📸 Einblicke

> Alle Bilder zeigen erfundene Titel, Cover und Namen. Sie entstehen automatisch mit [`tools/screenshots/shoot.mjs`](tools/screenshots/shoot.mjs) (Workflow *Screenshots*).

![Übersicht](docs/screenshots/uebersicht.png)

| Katalog | Anfragen |
|---|---|
| ![Katalog](docs/screenshots/katalog.png) | ![Anfragen](docs/screenshots/anfragen.png) |
| **Views** | **Kalender** |
| ![Views](docs/screenshots/views.png) | ![Kalender](docs/screenshots/kalender.png) |
| **Hygiene: Befunde** | **Hygiene: Aufräumen** |
| ![Befunde](docs/screenshots/hygiene.png) | ![Aufräumen](docs/screenshots/aufraeumen.png) |

<p align="center"><img src="docs/screenshots/mobil.png" alt="Ansicht auf dem Handy" width="300"></p>

## ✨ Funktionen

✅ im Betrieb bestätigt · 🧪 umgesetzt, im Betrieb noch nicht vollständig geprüft

| | Funktion | Stand |
|---|---|---|
| 📊 | **Übersicht** mit Handlungsbedarf, Speicher, Zuwachs und Zustand aller Dienste | ✅ |
| 🎬 | **Katalog** mit Suche, Filtern, Sortierung, Covern und Abrufen je Nutzer | ✅ |
| 🗑️ | **Löschen** (auch mehrere) in allen Systemen, mit Bestätigung, Prüfung und ohne erneuten Download ([Konzept](docs/DELETION.md)) | ✅ |
| 🔎 | Titel hinzufügen und interaktive Release-Suche | ✅ |
| 🙋 | Seerr-**Anfragen** genehmigen und ablehnen | ✅ |
| ✂️ | Einzelne Staffeln oder Folgen löschen, Altbestand aus Jellyfin in Radarr/Sonarr übernehmen | 🧪 |
| 📥 | **Downloads**: Warteschlange mit Live-Fortschritt aus SABnzbd und Verlauf „Zuletzt abgeschlossen“ ([Details](docs/DOWNLOADS.md)) | 🧪 |
| 🛑 | **Versuchsgrenze** für Filme, Folgen und Staffelpakete, einstellbar (Standard 10) und je Titel abweichend; danach nicht mehr überwacht, nach einer Wartezeit erneut ([Details](docs/DOWNLOADS.md)) | 🧪 |
| ⏯️ | **SABnzbd-Steuerung**: Pause, Reihenfolge, Verbindungen, Tempolimit (auch zeitgesteuert) | 🧪 |
| 🧭 | **Fehlend** und **Sperrliste**; je Titel Verlauf, Datei ersetzen, neu einlesen, umbenennen, Profil und Ordner | 🧪 |
| 📦 | **Manueller Import** hängender Downloads, auf Wunsch automatisch bei reiner ID-Zuordnung ([Details](docs/DOWNLOADS.md)) | 🧪 |
| 👁️ | **Views**: meist gesehen, zuletzt gesehen, nie gesehen | ✅ |
| 📅 | **Kalender** aus Radarr und Sonarr, auf Wunsch mit kommenden Titeln aus Seerr zum Anfragen | ✅ |
| 🧹 | **Hygiene**: Befunde und Aufräumen mit Vorlagen, Filtern, Vorschau und wöchentlich prüfenden Regeln ([Details](docs/PHASE5.md)) | ✅ |
| 🚦 | Indexer-Wächter: keine Suche, wenn alle Indexer gesperrt sind | 🧪 |
| 🔔 | Benachrichtigungen per E-Mail und Webhook | 🧪 |
| 🔐 | Lokale Anmeldung mit Rollen (Admin, Verwalter, Betrachter), Protokoll mit CSV-Export | ✅ |
| 📱 | **Zweiter Faktor (MFA)** per Authenticator-App, für Admins auf Wunsch Pflicht ([Details](docs/MFA.md)) | ✅ |
| 🪪 | Anmeldung mit Jellyfin und Microsoft Entra ([Einrichtung](docs/PHASE4.md)) | 🧪 |
| 🔄 | **Selbst-Update** mit Datenbanksicherung und automatischem Zurücksetzen | ✅ |
| ⬆️ | **Dienst-Updates** für Radarr, Sonarr, Prowlarr, SABnzbd und Seerr (Docker) | 🧪 |
| 📲 | Handy-Ansicht und App-Symbol für den Home-Bildschirm | 🧪 |
| 📡 | Monitoring-API für Zabbix und Prometheus, API-Tokens | ✅ |

Architektur: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Welche Aufrufe der angebundenen Dienste live geprüft sind: [docs/API-VERIFICATION.md](docs/API-VERIFICATION.md).

## 🚀 Schnellstart

Voraussetzung: Docker mit Compose auf dem Server, auf dem Jellyfin und die *arr-Dienste laufen.

1. Ordner anlegen und die Dateien [`deploy/compose.example.yml`](deploy/compose.example.yml) (als `compose.yml`) und [`deploy/.env.example`](deploy/.env.example) (als `.env`) hineinkopieren. Beide hängen auch an jedem Release.
2. In der `.env` eintragen: `UPDATER_TOKEN` (`openssl rand -hex 32`) und `DOCKER_GID` (`getent group docker | cut -d: -f3`). Dann `chmod 600 .env`.
3. In der `compose.yml` den Medienordner anpassen.
4. Starten: `docker compose up -d`
5. Das erste Admin-Passwort steht einmalig im Protokoll: `docker logs managarr`. (Oder vorher `ADMIN_USER` und `ADMIN_PASSWORD` in die `.env` schreiben.)
6. Oberfläche öffnen: `http://127.0.0.1:8420`. Bei Zugriff ohne HTTPS in der `.env` `COOKIE_SECURE=false` setzen. Für den Zugriff von außen einen Reverse Proxy oder Cloudflare Tunnel auf diesen Port richten.
7. **Einstellungen → Konnektoren**: Adressen und API-Schlüssel eintragen und testen. Für Jellyfin einen eigenen API-Schlüssel anlegen (Dashboard → API-Schlüssel).
8. **Einstellungen → System → Jetzt abgleichen**. Danach ist der Katalog gefüllt (später alle 60 Minuten).
9. Empfohlen: **Einstellungen → Konto** → MFA einrichten und die Wiederherstellungscodes sichern.

Der Container läuft im Host-Netz (`network_mode: host`) und hört nur auf `127.0.0.1`, damit er Dienste erreicht, die nur lokal lauschen.

## 🔄 Updates

### Managarr selbst

Managarr prüft alle 30 Minuten auf neue GitHub-Releases und zeigt sie in der Übersicht. Unter **Einstellungen → System** gibt es drei Modi: *Aus*, *Hinweisen* (Standard) und *Automatisch* (nachts zwischen 3 und 5 Uhr).

Installiert wird nicht vom Hauptcontainer selbst, sondern von einem kleinen **Updater-Container** (zweiter Dienst im selben Image). Er lädt das neue Image, ersetzt den Container und wartet auf „gesund“. Klappt das nicht, startet er den alten Container wieder. Einzelheiten: [docs/UPDATE.md](docs/UPDATE.md).

Nach einem Update über die Oberfläche erneuert ein kurzlebiger Hilfscontainer auch den Updater. Von Hand ist das nur einmal nötig, wenn der laufende Updater diese Funktion noch nicht kennt (Version 0.0.18 oder älter):

```bash
cd /opt/managarr && docker compose pull managarr-updater && docker compose up -d managarr-updater
```

### Angebundene Dienste

Neue Versionen erscheinen auf der Startseite. Admins installieren sie dort mit **Jetzt aktualisieren**, wenn:

| Dienst | Containername | Image | Sicherung vorher |
|---|---|---|---|
| Radarr, Sonarr, Prowlarr | `radarr`, `sonarr`, `prowlarr` | `lscr.io/linuxserver/<name>` | Backup-Funktion des Dienstes |
| SABnzbd | `sabnzbd` | `lscr.io/linuxserver/sabnzbd` | Backup-Funktion des Dienstes |
| Seerr | `seerr` | `ghcr.io/seerr-team/seerr` | Updater packt Datenbank und Einstellungen |

Als Image-Tag gehört `latest` (oder ein anderer mitlaufender Tag) in die Compose-Datei, ein fester Versions-Tag lädt nichts Neues. Schlägt der Start fehl, läuft wieder der alte Container. Bei Seerr wird dabei auch die Sicherung zurückgespielt, bei den anderen Diensten nicht. Für Jellyfin gibt es nur einen Hinweis, weil ein Neustart laufende Wiedergaben abbricht.

## 🔌 API

Die Oberfläche nutzt ausschließlich die eigene HTTP-API unter `/api/v1` (JSON). Vollständige Liste aller Endpunkte: **[docs/API.md](docs/API.md)**.

| Zugriff | Womit | Darf |
|---|---|---|
| Anmeldung in der Oberfläche | Sitzungs-Cookie, bei Änderungen zusätzlich `X-Managarr: 1` | je nach Rolle lesen, bedienen, verwalten |
| API-Token *Monitoring* | `Authorization: Bearer dr_…` oder `?token=…` | nur Monitoring-Endpunkte |
| API-Token *Lesen* | `Authorization: Bearer dr_…` | Monitoring und lesende Endpunkte |

Tokens legt ein Admin unter **Einstellungen → API-Tokens** an. Mit Tokens lässt sich nichts am Bestand ändern.

```bash
curl -H 'Authorization: Bearer dr_…' http://127.0.0.1:8420/api/v1/monitor/summary
```

## 📡 Monitoring und Zabbix

| Endpunkt | Inhalt |
|---|---|
| `/api/v1/monitor/summary` | alles in einem JSON: Komponenten mit Version und verfügbarem Update, Warteschlangen, Indexer, Anfragen, Speicher, Unstimmigkeiten, Hygiene-Zahlen, Einzelmeldungen |
| `/api/v1/monitor/components` | Liste der Komponenten (für Low-Level-Discovery) |
| `/metrics` | Prometheus-Format |
| `/healthz` | einfacher Selbsttest ohne Anmeldung |

`alerts` in `summary` liefert je Eintrag eine eigene Meldung: offene Anfragen (`requests`), fehlgeschlagene Downloads (`downloads`), nach Erreichen der Versuchsgrenze aufgegebene Downloads (`stopped`) und neue Treffer wöchentlicher Aufräum-Regeln (`cleanup`). Offene Anfragen enthalten den Namen der anfragenden Person. Die Felder stehen in [docs/API.md](docs/API.md#monitoring).

Zabbix kann beim Item `web.page.get` keine Header setzen, deshalb geht der Token bei den Monitoring-Endpunkten auch als Parameter in der Adresse. Er wird nie ins Protokoll geschrieben. `summary` wird 15 Sekunden zwischengespeichert, `alerts.requests` und `alerts.downloads` 45 Sekunden.

## ⚙️ Konfiguration

Alles Wichtige stellt man in der Oberfläche ein. Umgebungsvariablen (siehe [`deploy/.env.example`](deploy/.env.example)):

| Variable | Standard | Bedeutung |
|---|---|---|
| `PORT`, `HOST` | `8420`, `127.0.0.1` | Adresse der Oberfläche und API |
| `DATA_DIR` | `/data` (im Image) | Datenbank, Schlüsseldatei, Sicherungen |
| `MEDIA_DIR` | `/media` | Medienordner (nur lesend, für den Speicherplatz) |
| `COOKIE_SECURE` | `true` | Cookie nur über HTTPS, mit HSTS-Header |
| `TRUST_PROXY` | `loopback` | Proxys, deren `X-Forwarded-For` als Client-IP gilt |
| `LOG_LEVEL` | `info` | Ausführlichkeit des Protokolls |
| `ADMIN_USER`, `ADMIN_PASSWORD` | `admin`, zufällig | erstes Konto, nur beim ersten Start |
| `UPDATER_TOKEN` | – | gemeinsames Geheimnis von Hauptcontainer und Updater |
| `UPDATER_URL`, `UPDATER_PORT` | `http://127.0.0.1:8421` | Adresse des Updaters |
| `DOCKER_GID` | `999` | Gruppe `docker` für den Updater (Compose) |
| `MANAGARR_TAG` | `latest` | Image-Tag (Compose) |
| `GITHUB_REPO` | `dominikramachers/enhanced-managarr` | Quelle für die Update-Prüfung |
| `SECRET_KEY` | Datei im `DATA_DIR` | 64 Hex-Zeichen, verschlüsselt die Konnektor-Schlüssel |
| `<DIENST>_URL`, `<DIENST>_API_KEY` | – | Konnektor beim ersten Start vorbelegen (`RADARR`, `SONARR`, `PROWLARR`, `SABNZBD`, `SEERR`, `JELLYFIN`) |

## 🔒 Sicherheit

Managarr hat Administrator-Schlüssel für fast alles und ist damit ein wertvolles Ziel. Siehe [SECURITY.md](SECURITY.md).

- Kein `docker.sock` im Hauptcontainer, Medien nur lesend
- Konnektor-Schlüssel verschlüsselt (AES-256-GCM), Passwörter mit scrypt
- MFA per Authenticator-App
- Anmeldesperre je IP und je Konto, Sitzungen höchstens 30 Tage
- Protokoll für Änderungen

MFA verloren und kein zweiter Admin? Auf dem Server:

```bash
docker exec managarr node --disable-warning=ExperimentalWarning apps/server/dist/mfa-reset.js <Benutzername>
```

## 🧑‍💻 Entwicklung

```bash
npm install
npm run dev:server   # API auf http://127.0.0.1:8420
npm run dev:web      # Oberfläche auf http://127.0.0.1:5173
npm run typecheck && npm test && npm run build
```

TypeScript mit Fastify, SQLite (`node:sqlite`, keine native Abhängigkeit) und React mit Vite. Mehr in [CONTRIBUTING.md](CONTRIBUTING.md).

### Releases

GitHub → Actions → **Release** → Run workflow. Der Workflow trägt die Version ein, baut das Image (amd64 und arm64) nach `ghcr.io/dominikramachers/managarr`, legt den Versions-Commit auf `main` ab und erstellt den GitHub-Release.

## 📄 Lizenz

[MIT](LICENSE)
