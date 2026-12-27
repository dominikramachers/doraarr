# API-Prüfung gegen die laufenden Dienste

Geprüft am 20.12.2026 auf `hzfsn-jms01` mit lesenden Aufrufen (`GET`), sowie mit Schreibaufrufen, die nichts bewirken konnten (nicht vorhandene IDs, leere ID-Listen). Dabei wurde keine Datei, kein Film und keine Anfrage verändert. Schlüssel wurden nie ausgegeben.

| Dienst | Version | Basisadresse (Host-Netz) |
|---|---|---|
| Radarr | 7.0.3.10918 | `http://127.0.0.1:7878` |
| Sonarr | 4.0.20.3014 | `http://127.0.0.1:8989` |
| Prowlarr | 3.1.0.5799 | `http://127.0.0.1:9696` |
| SABnzbd | (Version nicht notiert) | `http://127.0.0.1:8085` |
| Seerr | 3.4.1 | `http://127.0.0.1:5055` |
| Jellyfin | 12.4.0 | `http://127.0.0.1:32402` (nicht 8096) |

## Gesichert (Antwort 200, Felder gelesen)

**Radarr** (`X-Api-Key`): `GET /api/v3/system/status`, `health`, `rootfolder`, `diskspace`, `qualityprofile`, `tag`, `queue` (Felder `page, pageSize, sortKey, sortDirection, totalRecords, records`), `queue/status` (`totalCount, count, unknownCount, errors, warnings, unknownErrors, unknownWarnings`), `queue/details`, `history`, `wanted/missing`, `calendar`, `command`, `movie`, `movie/lookup?term=tmdb:603`, `exclusions`.

**Sonarr** (`X-Api-Key`): dieselben Pfade, dazu `series`, `series/lookup?term=tvdb:…`, `importlistexclusion`. `health` liefert `source, type, message, wikiUrl`.

**Prowlarr** (`X-Api-Key`, Pfad `/api/v1`): `system/status`, `health`, `indexer`, `indexerstatus`, `indexerstats` (`indexers, userAgents, hosts`), `history`, `downloadclient`, `applications`.

**SABnzbd** (`?mode=…&output=json&apikey=…`): `version`, `queue`, `history&limit=…`, `qstatus`. Bei falschem Schlüssel kommt `200` mit `{"status": false, "error": …}`. Managarr behandelt das als Fehler.

**Seerr** (`X-Api-Key`, Pfad `/api/v1`): `status` (ohne Schlüssel), `request/count`, `request?take=…&skip=…`, `media?take=…&skip=…&sort=added`, `settings/radarr|sonarr|jellyfin|main`, `user`, `issue/count`. Medieneinträge haben u. a. `id, mediaType, tmdbId, tvdbId, imdbId, status, status4k, serviceId, externalServiceId, jellyfinMediaId, mediaAddedAt`. `status` 5 bedeutet verfügbar.

**Jellyfin** (`Authorization: MediaBrowser Token="…"`): `/System/Info/Public`, `/System/Info`, `/Users`, `/Items` mit `Fields=ProviderIds,Path,Genres,DateCreated,Overview,MediaSources`, `/Library/VirtualFolders`, `/Plugins`, `/api-docs/openapi.json` (632 Pfade).

## Abweichungen und Fallen

1. **Ausschlussliste:** Radarr `/api/v3/exclusions`, Sonarr `/api/v3/importlistexclusion`. In Radarr liefert `importlistexclusion` 404.
2. **Parameter beim Löschen:** Radarr `addImportExclusion`, Sonarr `addImportListExclusion` (aus den OpenAPI-Dateien der Projekte; in Radarr bei der Live-Probe bestätigt, dass der Aufruf angenommen und nur wegen der unbekannten ID mit 404 abgelehnt wird).
3. **Löschen einer nicht vorhandenen ID:** Radarr 404, Sonarr 500, Seerr `DELETE /media/{id}` 200 ohne Inhalt, `DELETE /media/{id}/file` 404 (`Media not found`).
4. **Sammel-Löschen:** `DELETE /api/v3/movie/editor` und `DELETE /api/v3/series/editor` mit leerer ID-Liste antworten 200 `{}` und tun nichts.
5. **Keine API-Beschreibung auf den Instanzen:** `/docs/v3/openapi.json` liefert bei Radarr und Sonarr die Weboberfläche (HTML), nicht die Beschreibung. Die Beschreibungen stammen deshalb aus den Repos der Projekte (`src/Radarr.Api.V3/openapi.json`, `src/Sonarr.Api.V3/openapi.json`, `src/Prowlarr.Api.V1/openapi.json`, Branch `develop`). Jellyfin liefert seine Beschreibung selbst aus.
6. **SABnzbd-Schlüssel** steht in `sabnzbd.ini` und ist nur mit Root lesbar. Managarr bekommt ihn in der Oberfläche eingetragen.
7. **Jellyfin-Port:** intern `32402`. Seerr erreicht Jellyfin über die öffentliche Adresse (HTTPS). Seerr hat einen eigenen Jellyfin-API-Schlüssel. Managarr soll einen **eigenen** bekommen.
8. **Seerr-Rechte:** `DELETE /media/{id}` braucht `MANAGE_REQUESTS`, `DELETE /media/{id}/file` die Rolle `ADMIN` (laut `seerr-api.yml`).

## Aus den API-Beschreibungen (nicht live ausgeführt)

| Dienst | Aufruf | Parameter |
|---|---|---|
| Radarr | `DELETE /api/v3/movie/{id}` | `deleteFiles`, `addImportExclusion` |
| Radarr | `DELETE /api/v3/movie/editor` | Body `movieIds, deleteFiles, addImportExclusion` |
| Radarr/Sonarr | `DELETE /api/v3/queue/{id}` | `removeFromClient`, `blocklist`, `skipRedownload`, `changeCategory` |
| Radarr/Sonarr | `DELETE /api/v3/queue/bulk` | Body `ids`, dieselben Parameter |
| Radarr | `GET /api/v3/release?movieId=…`, `POST /api/v3/release` | interaktive Suche und Abruf |
| Sonarr | `DELETE /api/v3/series/{id}` | `deleteFiles`, `addImportListExclusion` |
| Sonarr | `DELETE /api/v3/episodefile/bulk` | Body mit Datei-IDs |
| Sonarr | `PUT /api/v3/episode/monitor` | Body `episodeIds, monitored` |
| Sonarr | `GET /api/v3/release?seriesId=…\|episodeId=…\|seasonNumber=…` | interaktive Suche |
| Prowlarr | `GET /api/v1/search` | `query, type, indexerIds, categories, limit, offset` |
| Jellyfin | `DELETE /Items/{itemId}`, `DELETE /Items?ids=…` | Elemente löschen |
| Jellyfin | `POST /Library/Media/Updated`, `POST /Library/Movies/Updated?tmdbId=`, `POST /Library/Series/Updated?tvdbId=`, `POST /Library/Refresh`, `POST /Items/{id}/Refresh` | Bibliothek aktualisieren |

Diese Aufrufe sind in den Beschreibungen vorhanden, aber noch nicht mit echten Daten ausgeführt. Das geschieht in Phase 2 mit einem Testfilm.

## Jellyfin-Daten für Katalog und Abrufe

- Film-`ProviderIds`: `Imdb, Tmdb, TmdbCollection`. Serien: `Imdb, Tmdb, TvRage, Tvdb`.
- `UserData` je Nutzer: `PlayCount, LastPlayedDate, Played, IsFavorite, PlaybackPositionTicks, Key, ItemId`.
- Folgen tragen `SeriesId`. `Filters=IsPlayed` mit `userId` liefert je Nutzer die abgespielten Filme und Folgen (11 aktive Nutzer, bis mehrere hundert Filme und über tausend Folgen je Nutzer). Daraus entstehen die Abrufe.
- Das Plugin *Playback Reporting* (19.0.0.0) ist installiert und kann später Zeitreihen liefern.
- Bestand am 20.12.2026: Jellyfin 1.256 Filme, 152 Serien, 6.082 Folgen. Radarr 33 Filme, Sonarr 8 Serien, Seerr 2.389 Medieneinträge.

## Noch offen

- Seerr-Statuswerte außer 5 (verfügbar) und Anfrage-Aktionen (`POST /request/{id}/approve|decline`) live prüfen.
- Verhalten von `POST /Library/Media/Updated` bei gelöschten Pfaden auf dem CIFS-Share.
- Queue-Aufrufe mit einem echten Eintrag.

## Aktionen: Suche, Monitoring, Queue, Hinzufügen, Löschen

Phase 2. Alle Aufrufe wurden am 21.12.2026 auf `hzfsn-jms01` gegen Radarr 7.0.3, Sonarr 4.0.20, Seerr 3.4.1 und Jellyfin 12.4.0 geprüft, bevor sie geschrieben wurden. Geprüft heißt hier: lesend, mit wirkungslosen Aufrufen (unbekannte IDs, leere Listen) oder mit einem Testfilm und einer Testserie, die ohne Suche und ohne Dateien angelegt und danach samt Ausschlusslisten-Eintrag wieder entfernt wurden. Stand zu „Noch offen“: Queue-Aufrufe sind nun bestätigt, Seerr-Anfrage-Aktionen weiterhin offen.

### Routen (alle unter `/api/v1`)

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

### Geprüfte Aufrufe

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

### Lokale Vorgaben der Instanz

- Qualitätsprofil: nur **4** („HD 720p/1080p Deutsch“). Medienordner: Radarr `/data/Movies`, Sonarr `/data/Series` und `/data/Animes`.
- Die Warteschlange war bei der Prüfung leer. Die Felder `movieId`, `seriesId`, `episodeId`, `seasonNumber` und `downloadId` stammen aus der API-Beschreibung; Abweichungen zeigen sich als leere Abschnitte.

### Was nicht live getestet werden konnte

- **Interaktive Suche und „Laden“** mit echten Releases: Die Suche verbraucht Indexer-Abfragen (Treasure-Maps erlaubt 5 pro Tag). Der Aufruf wurde nur mit unbekannten IDs geprüft. Beim Laden sendet Managarr die von Radarr/Sonarr gelieferte Release-Beschreibung unverändert zurück (wie deren Oberfläche), bei abgelehnten Releases mit `shouldOverride`.
- **Der echte Löschpfad** mit Dateien: Zuerst mit einem Testfilm durchspielen. Jellyfin braucht Schreibrechte auf dem Medienordner (Storage Box).
- **Jellyfin nach dem Löschen:** `POST /Library/Media/Updated` mit `UpdateType: Deleted` und der Pfad aus dem Katalog. Entfernt Jellyfin den Eintrag nicht innerhalb von zwölf Sekunden, löscht Managarr den Bibliothekseintrag per `DELETE /Items/{id}` (die Dateien sind dann schon weg).

### Entscheidungen beim Bauen

- Die Ausschlussliste ist beim Löschen vorausgewählt, im Popup abwählbar.
- Beim Ausschalten der Überwachung für eine ganze Serie werden Serie, Staffeln und Folgen ausgeschaltet. Beim Einschalten bleiben Specials (Staffel 0) aus.
- Eine Teillöschung einzelner Staffeln oder Folgen (Dateien) gibt es noch nicht; sie braucht den Abgleich je Staffel mit Seerr.
