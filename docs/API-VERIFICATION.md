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

**SABnzbd** (`?mode=…&output=json&apikey=…`): `version`, `queue`, `history&limit=…`, `qstatus`. Bei falschem Schlüssel kommt `200` mit `{"status": false, "error": …}`. DORAarr behandelt das als Fehler.

**Seerr** (`X-Api-Key`, Pfad `/api/v1`): `status` (ohne Schlüssel), `request/count`, `request?take=…&skip=…`, `media?take=…&skip=…&sort=added`, `settings/radarr|sonarr|jellyfin|main`, `user`, `issue/count`. Medieneinträge haben u. a. `id, mediaType, tmdbId, tvdbId, imdbId, status, status4k, serviceId, externalServiceId, jellyfinMediaId, mediaAddedAt`. `status` 5 bedeutet verfügbar.

**Jellyfin** (`Authorization: MediaBrowser Token="…"`): `/System/Info/Public`, `/System/Info`, `/Users`, `/Items` mit `Fields=ProviderIds,Path,Genres,DateCreated,Overview,MediaSources`, `/Library/VirtualFolders`, `/Plugins`, `/api-docs/openapi.json` (632 Pfade).

## Abweichungen und Fallen

1. **Ausschlussliste:** Radarr `/api/v3/exclusions`, Sonarr `/api/v3/importlistexclusion`. In Radarr liefert `importlistexclusion` 404.
2. **Parameter beim Löschen:** Radarr `addImportExclusion`, Sonarr `addImportListExclusion` (aus den OpenAPI-Dateien der Projekte; in Radarr bei der Live-Probe bestätigt, dass der Aufruf angenommen und nur wegen der unbekannten ID mit 404 abgelehnt wird).
3. **Löschen einer nicht vorhandenen ID:** Radarr 404, Sonarr 500, Seerr `DELETE /media/{id}` 200 ohne Inhalt, `DELETE /media/{id}/file` 404 (`Media not found`).
4. **Sammel-Löschen:** `DELETE /api/v3/movie/editor` und `DELETE /api/v3/series/editor` mit leerer ID-Liste antworten 200 `{}` und tun nichts.
5. **Keine API-Beschreibung auf den Instanzen:** `/docs/v3/openapi.json` liefert bei Radarr und Sonarr die Weboberfläche (HTML), nicht die Beschreibung. Die Beschreibungen stammen deshalb aus den Repos der Projekte (`src/Radarr.Api.V3/openapi.json`, `src/Sonarr.Api.V3/openapi.json`, `src/Prowlarr.Api.V1/openapi.json`, Branch `develop`). Jellyfin liefert seine Beschreibung selbst aus.
6. **SABnzbd-Schlüssel** steht in `sabnzbd.ini` und ist nur mit Root lesbar. DORAarr bekommt ihn in der Oberfläche eingetragen.
7. **Jellyfin-Port:** intern `32402`. Seerr erreicht Jellyfin über die öffentliche Adresse (HTTPS). Seerr hat einen eigenen Jellyfin-API-Schlüssel. DORAarr soll einen **eigenen** bekommen.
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
