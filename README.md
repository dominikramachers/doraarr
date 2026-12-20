<p align="center">
  <img src="docs/assets/logo.svg" alt="DORAarr" width="160">
</p>

<h1 align="center">DORAarr</h1>

<p align="center">
  <b>Eine Oberfläche für Radarr, Sonarr, Seerr und Jellyfin</b><br>
  Katalog mit Abrufen, korrektes Löschen in allen Systemen, Warteschlange, Anfragen und eine Monitoring-Schnittstelle für Zabbix.
</p>

<p align="center">
  <a href="https://github.com/dominikramachers/doraarr/releases"><img src="https://img.shields.io/github/v/release/dominikramachers/doraarr?include_prereleases&style=flat-square&color=6366f1" alt="Release"></a>
  <a href="https://github.com/dominikramachers/doraarr/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/dominikramachers/doraarr/ci.yml?branch=main&style=flat-square&label=Pr%C3%BCfung" alt="Prüfung"></a>
  <img src="https://img.shields.io/badge/Docker-GHCR-14b8a6?style=flat-square&logo=docker&logoColor=white" alt="Docker GHCR">
  <img src="https://img.shields.io/badge/Node-24-6366f1?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node 24">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/dominikramachers/doraarr?style=flat-square" alt="Lizenz MIT"></a>
  <img src="https://img.shields.io/badge/Status-Alpha-orange?style=flat-square" alt="Status Alpha">
</p>

<p align="center">
  <a href="#-schnellstart">Schnellstart</a> ·
  <a href="#-funktionen-und-stand">Funktionen</a> ·
  <a href="#-selbst-update">Selbst-Update</a> ·
  <a href="#-monitoring-und-zabbix">Monitoring</a> ·
  <a href="#-konfiguration">Konfiguration</a> ·
  <a href="docs/DELETION.md">Löschkonzept</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

---

## 🎯 Wozu

Mit Seerr, Radarr, Sonarr und Jellyfin hat jedes System seinen eigenen Stand. Löscht man eine Datei nur auf der Platte, bleibt der Titel in Seerr „Verfügbar“, und Radarr lädt ihn wommöglich neu. DORAarr führt alles in einer Oberfläche und einer API zusammen und löscht in der richtigen Reihenfolge in allen Systemen, mit anschließender Prüfung.

## ✨ Funktionen und Stand

Status: ✅ umgesetzt und getestet · 🧪 umgesetzt, aber noch nicht im Betrieb gegen die echten Dienste gelaufen · 🗓️ geplant

| | Funktion | Stand |
|---|---|---|
| 🔐 | Lokale Anmeldung, Rollen (Admin, Verwalter, Betrachter), Sperre nach Fehlversuchen, CSRF-Schutz | ✅ |
| 🔑 | API-Tokens (Bereiche *Monitoring* und *Lesen*) | ✅ |
| 🔄 | Selbst-Update mit Datenbanksicherung und automatischem Zurücksetzen | ✅ |
| 🔌 | Konnektoren für Radarr, Sonarr, Prowlarr, SABnzbd, Seerr, Jellyfin mit Verbindungstest | 🧪 |
| 📊 | Übersicht, Monitoring-API (`/api/v1/monitor/*`, `/metrics`) | 🧪 |
| 🎬 | Katalog mit Suche, Filtern, Sortierung, Covern, Abrufen je Nutzer | 🧪 |
| 🗑️ | Löschen (auch mehrere), Bestätigung, Prüfung, kein erneuter Download | 🗓️ Phase 2 |
| ➕ | Manuell zu Downloads hinzufügen, interaktive Release-Suche | 🗓️ Phase 2 |
| 📥 | Warteschlange und Statistik, bei Serien je Staffel und Folge | 🗓️ Phase 3 |
| 🙋 | Seerr-Anfragen verwalten | 🗓️ Phase 3 |
| 🪪 | Anmeldung mit Jellyfin (nur vorab hinzugefügte Nutzer) und Microsoft Entra | 🗓️ Phase 4 |
| 🧹 | Hygiene (Unstimmigkeiten, Altbestand „übernehmen“), Löschvorschläge, Kalender | 🗓️ Phase 5 |

Die Phasen stehen in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Welche API-Aufrufe live gegen unsere Versionen geprüft sind, steht in [docs/API-VERIFICATION.md](docs/API-VERIFICATION.md).

## 🚀 Schnellstart

Voraussetzung: Docker mit Compose auf dem Server, auf dem Jellyfin und die *arr-Dienste laufen.

1. Ordner anlegen und die Dateien [`deploy/compose.example.yml`](deploy/compose.example.yml) (als `compose.yml`) und [`deploy/.env.example`](deploy/.env.example) (als `.env`) hineinkopieren. Beide hängen auch an jedem Release.
2. In der `.env` eintragen: `UPDATER_TOKEN` (`openssl rand -hex 32`) und `DOCKER_GID` (`getent group docker | cut -d: -f3`). Dann `chmod 600 .env`.
3. Im Pfad der `compose.yml` den Medienordner anpassen (`/jellyfin/media`).
4. Starten: `docker compose up -d`
5. Das erste Admin-Passwort steht einmalig im Protokoll: `docker logs doraarr`. (Oder vorher `ADMIN_USER` und `ADMIN_PASSWORD` in die `.env` schreiben.)
6. Oberfläche öffnen: `http://127.0.0.1:8420`. Bei Zugriff ohne HTTPS in der `.env` `COOKIE_SECURE=false` setzen. Für den Zugriff von außen einen Reverse Proxy oder Cloudflare Tunnel auf diesen Port richten.
7. **Einstellungen → Konnektoren**: Adressen und API-Schlüssel eintragen und testen. Für Jellyfin einen eigenen API-Schlüssel anlegen (Dashboard → API-Schlüssel).
8. **Einstellungen → System → Jetzt abgleichen**. Danach ist der Katalog gefüllt.

Der Container läuft im Host-Netz (`network_mode: host`) und hört nur auf `127.0.0.1`, damit er Dienste erreicht, die nur lokal lauschen.

## 🔄 Selbst-Update

DORAarr prüft stündlich auf neue GitHub-Releases und zeigt sie in der Übersicht. Unter **Einstellungen → System** gibt es drei Modi: *Aus*, *Hinweisen* (Standard) und *Automatisch* (nachts zwischen 3 und 5 Uhr).

Installiert wird nicht vom Hauptcontainer selbst, sondern von einem kleinen **Updater-Container** (zweiter Dienst im selben Image). Er sichert zuerst die Datenbank, lädt das neue Image, ersetzt den Container und wartet auf „gesund“. Klappt das nicht, startet er den alten Container wieder. Einzelheiten und Sicherheitsabwägung: [docs/UPDATE.md](docs/UPDATE.md).

## 📡 Monitoring und Zabbix

Unter **Einstellungen → API-Tokens** ein Token mit dem Bereich *Monitoring* anlegen. Es sieht nur diese Endpunkte:

| Endpunkt | Inhalt |
|---|---|
| `/api/v1/monitor/summary?token=…` | alles in einem JSON: Komponenten mit Version, Antwortzeit, Warnungen und Fehlern, Warteschlangen, Indexer, Anfragen, Speicher, Unstimmigkeiten, Alter des Abgleichs |
| `/api/v1/monitor/components?token=…` | Liste der Komponenten (für Low-Level-Discovery) |
| `/metrics` | Prometheus-Format (Header `Authorization: Bearer …`) |
| `/healthz` | einfacher Selbsttest ohne Anmeldung |

Zabbix kann beim Item `web.page.get` keine Header setzen, deshalb gibt es den Token auch als Parameter in der Adresse. Er wird nie ins Protokoll geschrieben. Die Ergebnisse werden 15 Sekunden zwischengespeichert, damit häufiges Abfragen die Dienste nicht belastet.

## ⚙️ Konfiguration

Alles Wichtige stellt man in der Oberfläche ein. Umgebungsvariablen (siehe [`deploy/.env.example`](deploy/.env.example)):

| Variable | Standard | Bedeutung |
|---|---|---|
| `PORT`, `HOST` | `8420`, `127.0.0.1` | Adresse der Oberfläche und API |
| `DATA_DIR` | `/data` | Datenbank, Schlüsseldatei, Sicherungen |
| `MEDIA_DIR` | `/media` | Medienordner (nur lesend, für den Speicherplatz) |
| `COOKIE_SECURE` | `true` | Cookie nur über HTTPS |
| `ADMIN_USER`, `ADMIN_PASSWORD` | `admin`, zufällig | erstes Konto, nur beim ersten Start |
| `UPDATER_TOKEN` | – | gemeinsames Geheimnis von Hauptcontainer und Updater |
| `UPDATER_URL`, `UPDATER_PORT` | `http://127.0.0.1:8421` | Adresse des Updaters |
| `GITHUB_REPO` | `dominikramachers/doraarr` | Quelle für die Update-Prüfung |
| `SECRET_KEY` | Datei im `DATA_DIR` | 64 Hex-Zeichen, schlüsselt die Konnektor-Schlüssel |
| `<DIENST>_URL`, `<DIENST>_API_KEY` | – | Konnektor beim ersten Start vorbelegen (`RADARR`, `SONARR`, `PROWLARR`, `SABNZBD`, `SEERR`, `JELLYFIN`) |

## 🔒 Sicherheit

DORAarr hat Administrator-Schlüssel für fast alles und ist damit ein wertvolles Ziel. Siehe [SECURITY.md](SECURITY.md). Kurz: kein `docker.sock` im Hauptcontainer, Medien nur lesend, Schlüssel verschlüsselt (AES-256-GCM), Passwörter mit scrypt, Sitzungs-Cookie HttpOnly und SameSite=Strict, Audit-Log für Änderungen.

## 🧑‍💻 Entwicklung

```bash
npm install
npm run dev:server   # API auf http://127.0.0.1:8420
npm run dev:web      # Oberfläche auf http://127.0.0.1:5173
npm run typecheck && npm test && npm run build
```

TypeScript mit Fastify, SQLite (`node:sqlite`, keine native Abhängigkeit) und React mit Vite. Mehr in [CONTRIBUTING.md](CONTRIBUTING.md).

### Releases

GitHub → Actions → **Release** → Run workflow. Der Workflow trägt die Version ein, baut das Image (amd64 und arm64) nach `ghcr.io/dominikramachers/doraarr`, legt den Versions-Commit auf `main` ab und erstellt den GitHub-Release. Die Einrichtung (Secret `RELEASE_TOKEN`, Workflow-Dateien) steht in [deploy/workflows/README.md](deploy/workflows/README.md).

## 📄 Lizenz

[MIT](LICENSE)
