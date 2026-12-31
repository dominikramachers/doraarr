# API

Alle Endpunkte liegen unter `http://127.0.0.1:8420` (bzw. hinter dem eigenen Proxy), Anfragen und Antworten sind JSON. Die API ist in der Alpha-Phase und kann sich zwischen Versionen ändern.

## Anmeldung und Rechte

| Recht | Betrachter | Verwalter | Admin | Token *Monitoring* | Token *Lesen* |
|---|---|---|---|---|---|
| `monitor` | ✔ | ✔ | ✔ | ✔ | ✔ |
| `read` | ✔ | ✔ | ✔ | | ✔ |
| `write` | | ✔ | ✔ | | |
| `admin` | | | ✔ | | |

- **Tokens** (`dr_…`): Header `Authorization: Bearer <token>`. Nur bei Rechten `monitor` auch `?token=<token>`.
- **Sitzung**: Cookie `managarr_session` aus `POST /api/v1/auth/login`. Alle Anfragen außer `GET`, `HEAD`, `OPTIONS` brauchen zusätzlich den Header `X-Managarr: 1` (CSRF-Schutz).
- Muss ein Admin MFA noch einrichten, sind bis dahin nur die Konto- und MFA-Endpunkte offen.

Fehler kommen als `{ "error": "Text" }`, u. a. mit `400` (Angaben), `401` (nicht angemeldet), `403` (kein Recht), `429` (Anmeldesperre oder alle Indexer gesperrt), `502` (angebundener Dienst).

## Monitoring

| Methode und Pfad | Recht | Zweck |
|---|---|---|
| `GET /healthz` | offen | `{ status, version }`, bei Datenbankfehler `503` |
| `GET /api/v1/monitor/summary` | monitor | Gesamtbild (Felder unten) |
| `GET /api/v1/monitor/components` | monitor | `[{ id, label, state, ok, version }]`, `state`: `ok`, `warning`, `error`, `unconfigured` |
| `GET /metrics` | monitor | Prometheus-Format |

### Felder von `summary`

| Feld | Inhalt |
|---|---|
| `generatedAt` | Zeitpunkt der Auswertung |
| `hub` | `version`, `uptimeSec`, `sync` (`running`, `ok`, `ageSec`, `error`, `durationMs`), `update` (`available`, `latest`) |
| `components[]` | u. a. `id`, `label`, `configured`, `enabled`, `ok`, `state`, `version`, `responseMs`, `warnings`, `errors`, `update` (`available`, `latest` oder `null`) |
| `queue` | `radarr`, `sonarr` (`total`, `errors`), `sabnzbd` (`slots`, `speedKBs`, `paused`) |
| `indexers` | `enabled`, `blocked` |
| `requests` | `pending` |
| `storage` | `path`, `totalBytes`, `freeBytes`, `freePercent` |
| `issues` | `unmanaged`, `missingInJellyfin`, `seerrOnly`, `seerrStale` |
| `hygiene` | Anzahlen: `seerrMismatch`, `seerrStale`, `seerrEmpty`, `seerrLegacy`, `shells`, `audioMissing` |
| `problems` | `warnings`, `errors` |
| `alerts.requests[]` | `id`, `title`, `by` (offene Anfragen) |
| `alerts.downloads[]` | `id`, `app`, `title`, `message` (Fehler in der Warteschlange) |
| `alerts.stopped[]` | `id`, `app`, `title`, `state`, `attempts`, `message` (nach Erreichen der Versuchsgrenze aufgegeben) |
| `alerts.cleanup[]` | `id`, `name`, `newHits`, `total`, `bytes` (wöchentliche Regeln) |

`issues` und `hygiene` sind `null`, solange der Katalog leer ist. `alerts.requests` und `alerts.downloads` sind `null`, wenn die Quelle nicht lesbar ist (nicht leer), damit das Monitoring offene Meldungen nicht fälschlich schließt.

### Prometheus

`managarr_component_up`, `_component_response_ms`, `_component_warnings`, `_component_errors` (Label `component`), `managarr_queue_items`, `managarr_queue_errors` (Label `service`), `managarr_sabnzbd_speed_kbps`, `managarr_sabnzbd_paused`, `managarr_indexers` (Label `state`), `managarr_requests_pending`, `managarr_storage_free_bytes`, `managarr_storage_total_bytes`, `managarr_issues` (Label `type`), `managarr_sync_age_seconds`, `managarr_update_available`, `managarr_uptime_seconds`.

## Katalog und Übersicht

| Methode und Pfad | Recht | Zweck |
|---|---|---|
| `GET /api/v1/nav/counts` | read | Zähler der Navigation: `requests` (offene Anfragen), `downloads` (SABnzbd-Warteschlange); `null`, wenn nicht lesbar |
| `GET /api/v1/media` | read | Liste. Parameter: `q`, `kind` (`movie`, `series`), `genre`, `managed` (`1`, `0`), `seerr` (Status oder `none`), `played` (`never`, `played`), `scope` (`library`, `orphans`, `stale`), `sort` (`title`, `year`, `added`, `rating`, `size`, `plays`, `last`, `viewers`), `dir`, `page`, `pageSize` (höchstens 200) |
| `GET /api/v1/media/stats` | read | Anzahl und Größe je Art |
| `GET /api/v1/media/:id` | read | Einzelheiten mit IDs aller Systeme und Abrufen je Nutzer |
| `GET /api/v1/media/:id/image` | read | Cover (`w` = Breite) |
| `GET /api/v1/media/:id/arr` | read | aktueller Stand in Radarr/Sonarr |
| `GET /api/v1/genres` | read | Genres mit Anzahl |
| `GET /api/v1/dashboard` | read | Kennzahlen der Übersicht |
| `GET /api/v1/dashboard/live` | read | Warteschlangen, offene Anfragen, gesperrte Indexer |
| `GET /api/v1/suggestions` | read | nie Gesehenes (`minAgeDays`, `kind`) |
| `GET /api/v1/calendar` | read | Termine (`days`, `unmonitored=1`, `upcoming=1`) |
| `POST /api/v1/calendar/request` | admin | `{ kind, tmdbId }` über Seerr anfragen (wird dort sofort genehmigt) |
| `GET /api/v1/sync` | read | Stand des Katalogabgleichs |
| `POST /api/v1/sync` | write | Abgleich starten |

## Aktionen am Titel

| Methode und Pfad | Recht | Zweck |
|---|---|---|
| `POST /api/v1/media/:id/search` | write | automatische Suche (`seasonNumber`, `episodeIds`) |
| `POST /api/v1/media/:id/monitor` | write | `{ monitored, removeFromQueue, seasonNumber, episodeIds }` |
| `POST /api/v1/media/bulk` | write | `{ ids, action }` mit `search` (höchstens 25), `monitor`, `unmonitor` |
| `GET /api/v1/media/:id/releases` | write | interaktive Suche (`seasonNumber`, `episodeId`) |
| `POST /api/v1/media/:id/grab` | write | `{ guid, indexerId }` laden |
| `GET /api/v1/media/:id/history` | read | Verlauf des Titels |
| `POST /api/v1/media/:id/replace` | admin | `{ episodeId }` Datei ersetzen: Release sperren, Datei löschen, neu suchen |
| `POST /api/v1/media/:id/rescan` | write | Ordner neu einlesen |
| `GET /api/v1/media/:id/rename` | admin | Vorschau der Umbenennung |
| `POST /api/v1/media/:id/rename` | admin | `{ files }` umbenennen |
| `GET`, `PUT /api/v1/media/:id/settings` | admin | `{ profileId, root, moveFiles, seriesType, monitorNewItems }` |
| `GET /api/v1/media/:id/limit` | read | `{ max, fallback }`, `max: null` = Standard |
| `PUT /api/v1/media/:id/limit` | write | `{ max }`: `null` = Standard, `0` = unbegrenzt, sonst 1 bis 50 |
| `GET /api/v1/indexers` | read | Indexer je Dienst mit Sperren |
| `GET /api/v1/lookup` | write | neue Titel suchen (`kind`, `term`) |
| `GET /api/v1/lookup/image` | read | Cover eines Suchtreffers (`u`, nur TMDB/TVDB) |
| `GET /api/v1/add/options` | write | Profile und Ordner |
| `POST /api/v1/add` | write | `{ kind, tmdbId oder tvdbId, qualityProfileId, rootFolderPath, search }`, bei Serien zusätzlich `monitor`, `monitorNewItems`, `seriesType` |
| `POST /api/v1/media/adopt` | write | Altbestand übernehmen: `{ ids, monitored, radarrProfileId, sonarrProfileId }` |
| `POST /api/v1/media/delete` | admin | `{ ids, exclude, direct, confirmWord }`, liefert `jobId`. `confirmWord: "LÖSCHEN"` ab 5 Titeln oder bei Serien |
| `POST /api/v1/media/:id/delete-parts` | admin | `{ seasons, episodeIds, unmonitor, resetSeerr, confirmWord }`, liefert `jobId` |
| `GET /api/v1/jobs/:id` | admin | Fortschritt eines Löschvorgangs |
| `POST /api/v1/jobs/:id/cancel` | admin | Löschvorgang abbrechen |

## Anfragen und Downloads

| Methode und Pfad | Recht | Zweck |
|---|---|---|
| `GET /api/v1/requests` | read | Seerr-Anfragen (`filter`, Standard `pending`; `page`) |
| `POST /api/v1/requests/:id/:action` | write | `approve`, `decline`, `retry` |
| `POST /api/v1/requests/bulk` | write | `{ ids, action }` mit `approve`, `decline` |
| `GET /api/v1/queue` | read | Warteschlange mit Einzelheiten |
| `POST /api/v1/queue/remove` | write | `{ app, ids, mode }`, `mode`: `remove`, `unmonitor`, `blocklist` |
| `GET /api/v1/downloads/history` | read | `{ retryAfterDays, recent, stopped }` |
| `GET /api/v1/downloads/attempts` | read | je Download `{ attempt, max }`, `max: 0` = unbegrenzt |
| `GET /api/v1/downloads/controls` | read | Pause und Tempo von SABnzbd, Reihenfolge, je Download `{ id, name, paused, labels }` in `jobs` |
| `POST /api/v1/downloads/controls` | write | `{ paused, speedMbs, top, job }`; `job: { id, paused }` hält einen einzelnen Download an oder setzt ihn fort |
| `GET /api/v1/downloads/settings` | admin | `{ settings, sab, sabError }` |
| `PUT /api/v1/downloads/settings` | admin | Versuchsgrenzen, Tagesbremse, nächtliche Suche, Tempolimit und Zeitplan |
| `PUT /api/v1/downloads/sab` | admin | `{ server, connections, preCheck, freeGb }` |
| `POST /api/v1/downloads/cases/retry` | write | `{ id }` erneut versuchen |
| `POST /api/v1/downloads/cases/dismiss` | write | `{ id }` verwerfen |
| `GET /api/v1/downloads/imports` | read | `{ auto, items }`: Downloads, die auf einen Import warten |
| `GET /api/v1/downloads/imports/targets` | write | Filme bzw. Serien zur Auswahl (`app`) |
| `GET /api/v1/downloads/imports/files` | write | Dateien eines Downloads (`app`, `downloadId`, `titleId`) mit Folgen zur Auswahl |
| `POST /api/v1/downloads/imports` | write | `{ app, downloadId, titleId, files: [{ path, episodeIds }] }` importieren |
| `PUT /api/v1/downloads/imports/auto` | admin | `{ auto }` automatischen Import ein- oder ausschalten |
| `GET /api/v1/missing` | read | Fehlendes (`app`, `page`) |
| `POST /api/v1/missing/search` | write | `{ app, ids }`, höchstens 25 |
| `GET /api/v1/blocklist` | read | Sperrliste (`app`) |
| `POST /api/v1/blocklist/remove` | write | `{ app, ids }` wieder freigeben |

## Hygiene und Aufräumen

| Methode und Pfad | Recht | Zweck |
|---|---|---|
| `GET /api/v1/hygiene` | read | Befunde |
| `POST /api/v1/hygiene/seerr-reset` | admin | `{ ids, dryRun }`, höchstens 50 je Aufruf, ändert nur Seerr |
| `GET /api/v1/cleanup/preview` | read | Treffer eines Filters: `kind`, `minAgeDays`, `minSizeGb`, `maxRating`, `maxPlays`, `notPlayedDays`, `managed`, `monitored` (`yes`, `no`), `maxRes`, `duplicates` (`yes`), `ended` (`yes`, `no`) |
| `GET /api/v1/cleanup/rules` | read | gespeicherte Regeln |
| `POST /api/v1/cleanup/rules` | admin | Regel anlegen oder ändern |
| `DELETE /api/v1/cleanup/rules/:id` | admin | Regel löschen |

## Konto und Anmeldung

| Methode und Pfad | Recht | Zweck |
|---|---|---|
| `GET /api/v1/auth/providers` | offen | verfügbare Anmeldearten |
| `POST /api/v1/auth/login` | offen | `{ username, password, provider }`; liefert `{ user }` oder `{ mfa: true }` |
| `POST /api/v1/auth/mfa/verify` | offen (mit `X-Managarr: 1`) | `{ code }` nach der Anmeldung |
| `GET /api/v1/auth/me` | offen | angemeldeter Benutzer oder `null` |
| `POST /api/v1/auth/logout` | read | abmelden |
| `POST /api/v1/auth/password` | read | `{ current, next }`, nur lokale Konten |
| `GET /api/v1/auth/account` | read | Anmeldeart des Kontos |
| `GET /api/v1/auth/mfa` | read | MFA-Stand, nur Benutzer (kein Token) |
| `POST /api/v1/auth/mfa/setup`, `/confirm`, `/disable` | read | MFA einrichten, bestätigen, abschalten, nur Benutzer (kein Token) |
| `PUT /api/v1/auth/mfa/policy` | admin | `{ requireAdmins }` |
| `GET /api/v1/auth/microsoft/start`, `/callback` | offen | Weiterleitungen der Microsoft-Anmeldung |

## Verwaltung

| Methode und Pfad | Recht | Zweck |
|---|---|---|
| `GET /api/v1/connectors` | admin | Konnektoren (ohne Schlüssel) |
| `PUT /api/v1/connectors/:id` | admin | `{ baseUrl, apiKey, enabled }` |
| `POST /api/v1/connectors/:id/test` | admin | Verbindung prüfen |
| `GET`, `POST /api/v1/users` | admin | Benutzer lesen, anlegen |
| `PATCH`, `DELETE /api/v1/users/:id` | admin | ändern, löschen |
| `DELETE /api/v1/users/:id/mfa` | admin | MFA zurücksetzen |
| `GET`, `POST /api/v1/tokens`, `DELETE /api/v1/tokens/:id` | admin | API-Tokens (`{ name, scope }`, `scope`: `monitor`, `read`) |
| `GET /api/v1/audit` | admin | Protokoll (`q`, `result`, `actor`, `limit`, `before`) |
| `PUT /api/v1/audit/retention` | admin | `{ days }`, `0` = unbegrenzt |
| `GET /api/v1/notify/settings`, `PUT` | admin | Benachrichtigungen |
| `POST /api/v1/notify/test` | admin | `{ channel }`: `email`, `webhook` |
| `GET /api/v1/auth/sso` | admin | Stand von Jellyfin- und Microsoft-Anmeldung |
| `PUT /api/v1/auth/sso/jellyfin`, `/microsoft` | admin | einstellen |
| `GET /api/v1/auth/sso/jellyfin/users`, `POST /api/v1/auth/sso/jellyfin/test` | admin | Jellyfin-Benutzer, Probe-Anmeldung |
| `GET`, `PUT /api/v1/auth/sso/jellyfin-url` | admin | öffentliche Jellyfin-Adresse |
| `POST /api/v1/auth/sso/release`, `DELETE /api/v1/auth/sso/release/:id` | admin | Konten freigeben, Freigabe entfernen |

## System und Updates

| Methode und Pfad | Recht | Zweck |
|---|---|---|
| `GET /api/v1/system/info` | read | Version, Laufzeit, Update-Modus |
| `GET /api/v1/system/update` | read | neuestes Release |
| `POST /api/v1/system/update/check` | admin | sofort prüfen |
| `POST /api/v1/system/update` | admin | Managarr aktualisieren |
| `GET /api/v1/system/update/status` | admin | Stand des Updaters |
| `PUT /api/v1/system/settings` | admin | `{ updateMode }`: `off`, `notify`, `auto` |
| `POST /api/v1/system/services/update` | admin | `{ id }`: `radarr`, `sonarr`, `prowlarr`, `sabnzbd`, `seerr` |
| `GET /api/v1/system/services/status` | admin | `{ phase, message, target }` |

Der Updater selbst (`127.0.0.1:8421`, `UPDATER_TOKEN`) ist eine interne Schnittstelle und gehört nicht nach außen.
