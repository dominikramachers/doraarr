# Phase 3: Anfragen, Queue-Details, Übernehmen, Teil-Löschen

Alle Aufrufe wurden am 21.12.2026 auf `hzfsn-jms01` gegen Radarr 7.0.3, Sonarr 4.0.20, Seerr 3.4.1 und Jellyfin 12.4.0 geprüft, bevor sie geschrieben wurden. Prüfung heißt: lesend, mit wirkungslosen Aufrufen (unbekannte IDs), oder ein Testlauf mit sofortigem, dateischonendem Rückbau.

## Routen (alle unter `/api/v1`)

| Route | Recht | Wirkung |
|---|---|---|
| `GET /requests?filter=&page=` | read | Seerr-Anfragen (`pending`, `approved`, `processing`, `completed`, `failed`, `declined`, `all`) mit Zählern |
| `POST /requests/:id/approve\|decline\|retry` | write | Anfrage entscheiden bzw. erneut senden |
| `POST /requests/bulk` | write | `approve` oder `decline` für bis zu 50 Anfragen |
| `GET /queue` | read | Radarr/Sonarr-Warteschlange mit allen Einzelheiten (Serie → Staffel → Download) |
| `POST /media/adopt` | write | Titel aus Jellyfin in Radarr/Sonarr übernehmen (`ids`, `monitored`, `radarrProfileId`, `sonarrProfileId`) |
| `POST /media/:id/delete-parts` | admin | Staffeln/Folgen löschen (`seasons`, `episodeIds`, `unmonitor`, `resetSeerr`, `confirmWord`); Fortschritt über `GET /jobs/:id` |

## Geprüfte Aufrufe

| Dienst | Aufruf | Ergebnis |
|---|---|---|
| Seerr | `GET /api/v1/request?take&skip&filter&sort` | `pageInfo.results` ist die Gesamtzahl. Filter: `all, approved, available, pending, processing, unavailable, failed, deleted, completed`. **Kein Filter für abgelehnte**: Managarr holt dazu alle Anfragen und filtert `status = 3` |
| Seerr | `POST /api/v1/request/{id}/approve`, `/decline`, `/retry` | laut Beschreibung; mit unbekannter ID **404**. Echte Entscheidung nicht ausgeführt (würde Radarr/Sonarr anstoßen). Eine neue Anfrage zum Testen anzulegen scheidet aus: Als Admin wird sie sofort genehmigt |
| Seerr | Status-Zahlen | Anfrage: 1 offen, 2 genehmigt, 3 abgelehnt, 4 fehlgeschlagen, 5 abgeschlossen. Medium: 2 ausstehend, 3 in Bearbeitung, 4 teilweise, 5 verfügbar |
| Radarr/Sonarr | `GET /api/v3/queue` | Felder laut Beschreibung: `indexer`, `downloadClient`, `protocol`, `added`, `estimatedCompletionTime`, `statusMessages[{title,messages}]`, `errorMessage`, `outputPath`, `quality`, `languages`, `customFormatScore`, `downloadId`. Queue war bei der Prüfung leer, die Felder sind nicht an echten Einträgen gesehen |
| Radarr | `POST /api/v3/movie` mit `path` statt `rootFolderPath` | 201; die vorhandene Datei war nach **4 Sekunden** erkannt (`hasFile`), Eintrag nicht überwacht, ohne Suche |
| Sonarr | `POST /api/v3/series` mit `path`, `addOptions.monitor=none` | 201; 100 Folgen von „The 100“ nach etwa **16 Sekunden** erkannt, ohne Rescan-Befehl |
| Radarr/Sonarr | `DELETE …?deleteFiles=false` | 200, danach 404, **Dateien blieben liegen** (Testlauf mit je einem echten Titel) |
| Radarr/Sonarr | `GET /api/v3/filesystem?path=…` | Ohne abschließenden Schrägstrich wird der **übergeordnete** Ordner aufgelistet (Autovervollständigung). Für den Inhalt eines Ordners `path` mit `/` beenden |
| Sonarr | `DELETE /api/v3/episodefile/bulk` `{episodeFileIds}` | mit leerer Liste **500**, mit unbekannter ID **500** („Expected query to return 1 rows“). Deshalb nie leer aufrufen und bei Fehler einzeln löschen (`DELETE /episodefile/{id}`, unbekannt = 404) |
| Sonarr | `GET /api/v3/episode?seriesId&includeEpisodeFile=true` | liefert `episodeFileId`, `hasFile`, `episodeFile.size` |
| Jellyfin | `POST /Items/{id}/Refresh?MetadataRefreshMode=ValidationOnly&ImageRefreshMode=None` | 204; Modi laut Beschreibung `None, ValidationOnly, Default, FullRefresh` (`Recursive` kennt Jellyfin 12 nicht mehr) |
| Jellyfin | `GET /Items?ParentId=<Serie>&IncludeItemTypes=Episode&Recursive=true&Fields=Path` | liefert `ParentIndexNumber` (Staffel), `IndexNumber` (Folge), `Path` |

## Übernehmen

- Der Pfad in Jellyfin (`/jellyfin/media/…`) entspricht dem in Radarr/Sonarr (`/data/…`). Beide Anfänge sind über `ADOPT_JELLYFIN_ROOT` und `ADOPT_ARR_ROOT` änderbar.
- Bei **Filmen** ist der Katalogpfad die Datei. Der Ordner muss ein eigener Titelordner sein (mindestens `<Bibliothek>/<Ordner>`) und darf keinen weiteren Katalogfilm enthalten. Sonst bricht Übernehmen mit einer Erklärung ab (Beispiel: Sammelordner „FAST AND FURIOUS“).
- **Serien** unter `/var/lib/jellyfin` (5 Stück) und alles außerhalb von `/jellyfin/media` lassen sich nicht zuordnen.
- Filme in `/jellyfin/media/Animes` gehen nur, wenn Radarr den Pfad akzeptiert (Radarr kennt nur den Wurzelordner `/data/Movies`). Nicht getestet; Radarr meldet sonst einen Fehler.
- Einzelne Titel: Managarr wartet auf die Dateierkennung. Film ohne erkannte Datei: Eintrag wird ohne Löschen von Dateien wieder entfernt. Mehrfachauswahl: ohne Warten, der Katalog wird nach 45 Sekunden abgeglichen.

## Teil-Löschen

Reihenfolge: Warteschlange → Nicht mehr überwachen (empfohlen, sonst lädt `sonarr-missing-search.service` die Folgen neu) → `DELETE /episodefile/bulk` → Jellyfin (`/Library/Media/Updated` mit `Deleted` je Datei, Refresh der Serie, Reste einzeln entfernen, nie bei vorhandener Datei) → Seerr-Eintrag zurücksetzen → Prüfung in Sonarr und Jellyfin.

Seerr kennt keine Staffelstatus-Aktion. Bleibt die Serie als „verfügbar“ stehen, hilft nur der Eintrag mit `DELETE /api/v1/media/{id}`; Seerr legt ihn beim nächsten Jellyfin-Abgleich mit dem aktuellen Stand neu an. Dabei entfällt die Anfrage der Serie.

## Nicht live getestet

- Genehmigen, Ablehnen und Erneut senden mit einer echten Anfrage (löst Radarr/Sonarr aus).
- Die Queue-Felder an echten Einträgen und Staffelpakete (Queue war leer).
- Der komplette Teil-Löschen-Ablauf mit echten Dateien, insbesondere `POST /Library/Media/Updated` und das Entfernen der Jellyfin-Folgen. Erst an einer kleinen Staffel einer unwichtigen Serie testen.
- Übernehmen für Filme in `/Animes` und in Unterordnern.
