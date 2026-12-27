# Architektur

```mermaid
flowchart LR
  B[Browser / Handy] -->|HTTPS| H
  Z[Zabbix / Prometheus] -->|Token| H
  subgraph Server
    H[Managarr<br/>API + Oberfläche<br/>SQLite-Cache]
    U[Updater]
    H --> R[Radarr]
    H --> S[Sonarr]
    H --> P[Prowlarr]
    H --> N[SABnzbd]
    H --> Q[Seerr]
    H --> J[Jellyfin]
    U -. Docker-API .-> H
  end
```

## Grundsätze

- **Die Dienste bleiben die Quelle der Wahrheit.** Managarr hält nur einen abgeleiteten Cache (Tabellen `media` und `plays`), der jederzeit neu aufgebaut werden kann. Dauerhaft sind nur Benutzer, Tokens, Einstellungen, Konnektoren, Audit-Log und später das Löschjournal.
- **Aktionen laufen nur über die APIs der Dienste.** Managarr schreibt nie in deren Datenbanken. Das Medienverzeichnis ist nur lesend eingehängt.
- **Host-Netz.** Jellyfin und Seerr lauschen oft nur auf `127.0.0.1`. Der Container nutzt deshalb `network_mode: host` und hört selbst nur auf `127.0.0.1:8420`.
- **Ein Image, zwei Dienste.** Hauptdienst (`index.js`) und Updater (`updater.js`) kommen aus demselben Image. Der Updater hat keinen Zugriff auf die Datenbank und der Hauptdienst keinen auf den Docker-Socket.

## Aufbau des Repos

```
apps/server/     Fastify-API, SQLite, Anmeldung, Konnektoren, Abgleich, Monitoring, Updater
apps/web/        React-Oberfläche (Vite)
deploy/          compose.example.yml, .env.example, Workflows zum Verschieben
docs/            Architektur, Löschkonzept, API-Prüfung, Update
tools/           release.py (Version eintragen)
```

## Katalogabgleich

Jellyfin liefert die Titel mit Provider-IDs (Filme: TMDB, IMDb; Serien: TVDB, TMDB, IMDb), Radarr die Filme, Sonarr die Serien, Seerr die Anfragestatus. Zugeordnet wird über die IDs: Filme über TMDB, Serien über TVDB, ersatzweise TMDB. Titel, die nur in einem System vorkommen, bleiben als eigene Zeile sichtbar und fließen als Unstimmigkeit in das Monitoring ein.

Abrufe stammen aus den **Jellyfin-Nutzerdaten**: Je aktivem Nutzer werden die abgespielten Filme und Folgen gelesen (Abspielzahl, zuletzt gesehen). Folgen werden auf die Serie hochgerechnet. Das Plugin *Playback Reporting* ist auf unserem Server installiert und kann später für Zeitreihen dazukommen.

## Rollen

| Rolle | Rechte |
|---|---|
| Admin | alles |
| Verwalter | ansehen, hinzufügen, Abgleich starten, Anfragen bearbeiten; kein Löschen, keine Einstellungen |
| Betrachter | nur lesen |
| Token *Monitoring* | nur `/api/v1/monitor/*` und `/metrics` |
| Token *Lesen* | alle Lese-Endpunkte |

## Phasen

| Phase | Inhalt |
|---|---|
| 0 Fundament | Repo, Image, SQLite, lokale Anmeldung, Konnektoren, Selbst-Update |
| 1 Lesen und Monitoring | Abgleich, Übersicht, Katalog, Abrufe, Monitoring-API, neues Zabbix-Template |
| 2 Löschen und Hinzufügen | Löschablauf mit Prüfung und Journal, Hinzufügen, interaktive Suche, Indexer-Limit-Wächter |
| 3 Queue und Anfragen | Warteschlange mit Serien-Details, Statistik, Seerr-Anfragen, Webhooks |
| 4 Anmeldung erweitern | Jellyfin-Login (Allowlist), Microsoft Entra, Einladungen, TOTP |
| 5 Hygiene und Regeln | Unstimmigkeiten, „Übernehmen“ des Altbestands, Löschvorschläge, Benachrichtigungen |

Abweichungen vom ersten Konzept: scrypt statt Argon2id (keine native Abhängigkeit), `node:sqlite` statt einer SQLite-Bibliothek, einfache Fehlerantworten `{"error": "…"}` statt RFC 9457.
