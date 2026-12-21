# Aktionen: Suche, Monitoring, Queue, Hinzufügen, Löschen

Phase 2. Alle Aufrufe wurden am 21.12.2026 auf `hzfsn-jms01` gegen Radarr 7.0.3, Sonarr 4.0.20, Seerr 3.4.1 und Jellyfin 12.4.0 geprüft, bevor sie geschrieben wurden. Geprüft heißt hier: lesend, mit wirkungslosen Aufrufen (unbekannte IDs, leere Listen) oder mit einem Testfilm und einer Testserie, die ohne Suche und ohne Dateien angelegt und danach samt Ausschlusslisten-Eintrag wieder entfernt wurden. Ergebnisse zurück in [API-VERIFICATION.md](API-VERIFICATION.md) → „Noch offen“: Queue-Aufrufe sind nun bestätigt, Seerr-Anfrage-Aktionen weiterhin offen.

## Routen (alle unter `/api/v1`)

| Route | Recht | Wirkung |
|---|---|---|
| `GET /media/:id/arr` | read | Radarr/Sonarr-Stand (Überwachung, Datei, Staffeln, Folgen, Warteschlange) |
| `POST /media/:id/search` | write | Suche starten (`seasonNumber`, `episodeIds` optional) |
| `POST /media/:id/monitor` | write | Überwachung setzen (`monitored`, optional `seasonNumber`/`episodeIds`, `removeFromQueue`) |
| `POST /media/bulk` | write | `search`, `monitor`, `unmonitor` für mehrere Titel (Suche höchstens 25) |
| `GET /media/:id/releases` | write | interaktive Suche |
| `POST /media/:id/grab` | write | Release laden (`guid`, `indexerId`) |
| `POST /queue/remove` | write | Einträge aus der Warteschlange nehmen (`unmonitor`, `remove`, `blocklist`) |
| `GET /lookup`, `GET /add/options`, `POST /add` | write | Titel suchen und hinzufügen |
| `POST /media/delete`, `GET /jobs/:id`, `POST /jobs/:id/cancel` | admin | Löschen als Vorgang mit Fortschritt |

## Geprüfte Aufrufe

| Dienst | Aufruf | Ergebnis der Prüfung |
|---|---|---|
| Radarr | `POST /api/v3/command` `{name:MoviesSearch, movieIds}` | 201; mit leerer Liste ohne Wirkung, mit unbekannter ID endet der Befehl als `failed` |
| Sonarr | `POST /api/v3/command` `EpisodeSearch {episodeIds}`, `SeriesSearch {seriesId}`, `SeasonSearch {seriesId, seasonNumber}` | 201; `SeriesSearch`/`SeasonSearch` mit unbekannter ID enden mit „Series with ID … does not exist“ (Feldnamen stimmen, im Quelltext bestätigt) |
| Radarr | `PUT /api/v3/movie/editor` `{movieIds, monitored}` | 200, Zustand danach gelesen |
| Sonarr | `PUT /api/v3/series/editor`, `PUT /api/v3/episode/monitor`, `PUT /api/v3/series/{id}` (Staffel über `seasons[].monitored`) | 202, Staffelwert danach gelesen |
| Radarr/Sonarr | `GET /api/v3/release` mit unbekannter ID | 500 mit Meldung (kein 404); belastet keinen Indexer |
| Radarr/Sonarr | `POST /api/v3/release` mit unbekannter `guid` | 404 „couldn't find requested release in cache“, ohne Wirkung |
| Radarr/Sonarr | `DELETE /api/v3/queue/bulk?removeFromClient&blocklist&skipRedownload`, Body `{ids}` | 200 mit leerer Liste |
| Radarr | `POST /api/v3/movie` (Lookup-Objekt plus `qualityProfileId`, `rootFolderPath`, `monitored`, `minimumAvailability`, `addOptions.searchForMovie`) | 201 |
| Sonarr | `POST /api/v3/series` (Lookup-Objekt plus `qualityProfileId`, `rootFolderPath`, `monitored`, `seasonFolder`, `addOptions`) | 201, Ordner wird nicht angelegt |
| Radarr | `DELETE /api/v3/movie/{id}?deleteFiles&addImportExclusion` | 200, danach `GET` 404, Eintrag unter `/api/v3/exclusions` |
| Sonarr | `DELETE /api/v3/series/{id}?deleteFiles&addImportListExclusion` | 200, danach `GET` 404, Eintrag unter `/api/v3/importlistexclusion` |
| Seerr | `GET /api/v1/movie/{tmdb}` und `/tv/{tmdb}` | enthält `mediaInfo` mit `id` und `status`, solange Seerr den Titel kennt; ohne Eintrag fehlt das Feld. Darauf stützt sich die Löschprüfung |
| Jellyfin | `POST /Library/Media/Updated` `{Updates:[{Path, UpdateType}]}`, `DELETE /Items/{id}`, `GET /Items?ids=` | Schemas aus der OpenAPI-Datei der Instanz; nicht mit echten Daten ausgeführt |

## Lokale Vorgaben der Instanz

- Qualitätsprofil: nur **4** („HD 720p/1080p Deutsch“). Medienordner: Radarr `/data/Movies`, Sonarr `/data/Series` und `/data/Animes`.
- Die Warteschlange war bei der Prüfung leer. Die Felder `movieId`, `seriesId`, `episodeId`, `seasonNumber` und `downloadId` stammen aus der API-Beschreibung; Abweichungen zeigen sich als leere Abschnitte.

## Was nicht live getestet werden konnte

- **Interaktive Suche und „Laden“** mit echten Releases: Die Suche verbraucht Indexer-Abfragen (Treasure-Maps erlaubt 5 pro Tag). Der Aufruf wurde nur mit unbekannten IDs geprüft. Beim Laden sendet DORAarr die von Radarr/Sonarr gelieferte Release-Beschreibung unverändert zurück (wie deren Oberfläche), bei abgelehnten Releases mit `shouldOverride`.
- **Der echte Löschpfad** mit Dateien: Zuerst mit einem Testfilm durchspielen. Jellyfin braucht Schreibrechte auf dem Medienordner (Storage Box).
- **Jellyfin nach dem Löschen:** `POST /Library/Media/Updated` mit `UpdateType: Deleted` und der Pfad aus dem Katalog. Entfernt Jellyfin den Eintrag nicht innerhalb von zwölf Sekunden, löscht DORAarr den Bibliothekseintrag per `DELETE /Items/{id}` (die Dateien sind dann schon weg).

## Entscheidungen beim Bauen

- Die Ausschlussliste ist beim Löschen vorausgewählt, im Popup abwählbar.
- Beim Ausschalten der Überwachung für eine ganze Serie werden Serie, Staffeln und Folgen ausgeschaltet. Beim Einschalten bleiben Specials (Staffel 0) aus.
- Eine Teillöschung einzelner Staffeln oder Folgen (Dateien) gibt es noch nicht; sie braucht den Abgleich je Staffel mit Seerr.
