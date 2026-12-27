# Löschkonzept

Stand: Entwurf. Phase 2. Die Aufrufe sind am 20.12.2026 gegen die laufenden Dienste geprüft, soweit es ohne echtes Löschen ging (siehe [API-VERIFICATION.md](API-VERIFICATION.md)). Der gesamte Ablauf wird zuerst mit einem Testfilm durchgespielt.

## Entscheidungen

- Medien dürfen **direkt gelöscht** werden, immer mit **Bestätigungs-Popup**, das alle betroffenen Titel, die Größe und die Wirkung je System auflistet.
- **Mehrfachauswahl** im Katalog mit Sammellöschen. Die Titel werden nacheinander verarbeitet, mit Abbruchmöglichkeit. Bei ganzen Serien und ab fünf Titeln muss ein Wort eingetippt werden.
- Nur die Rolle **Admin** darf löschen.
- Managarr hat das Medienverzeichnis nur lesend. Dateien löscht Radarr/Sonarr (`deleteFiles=true`) oder Jellyfin.

## Warum nicht einfach die Datei löschen

Jedes System merkt sich seinen Stand: Seerr hält „Verfügbar“ in der eigenen Datenbank, Radarr sieht eine fehlende Datei und lädt neu, solange der Film überwacht wird. Nur das Zusammenspiel in der richtigen Reihenfolge räumt alles auf.

## Film in Radarr (verwaltet)

| # | Schritt | Aufruf | Wirkung |
|---|---|---|---|
| 0 | Vorschau | lesend | Datei, Größe, Anfrager, Abrufe, Wirkung je System |
| 1 | Queue bereinigen | `DELETE /api/v3/queue/{id}?removeFromClient=true&blocklist=false&skipRedownload=true` (Queue-Einträge des Films aus `GET /api/v3/queue?includeMovie=true`) | laufender Download stoppt, SABnzbd-Job weg |
| 2 | Radarr | `DELETE /api/v3/movie/{id}?deleteFiles=true&addImportExclusion=true` | Datei und Ordner weg, nicht mehr überwacht, kein erneutes Anlegen durch Listen |
| 3 | Seerr | `DELETE /api/v1/media/{mediaId}` (Seerr-ID aus `GET /api/v1/media`) | „Verfügbar“ verschwindet, Titel wieder anfragbar |
| 4 | Jellyfin | Teil-Aktualisierung (`POST /Library/Movies/Updated?tmdbId=…` oder `POST /Library/Media/Updated`), sonst `POST /Library/Refresh` | Titel verschwindet in Jellyfin |
| 5 | Prüfung | Radarr: 404 auf den Film; Seerr: kein Eintrag; Jellyfin: Titel nicht gefunden; Pfad weg | Ergebnis je System grün oder Rest-Problem |
| 6 | Journal | Audit-Eintrag mit Ergebnis je Schritt | Nachvollziehbarkeit |

## Serie, Staffel, Folge (Sonarr)

- **Ganze Serie:** `DELETE /api/v3/series/{id}?deleteFiles=true&addImportListExclusion=true`.
- **Staffel oder Folge:** Dateien löschen (`DELETE /api/v3/episodefile/bulk`, Body mit den Datei-IDs) **und** die Folgen auf „nicht überwacht“ setzen (`PUT /api/v3/episode/monitor`, Body `{episodeIds, monitored:false}`). Sonst holen die automatische Suche und der Dienst `sonarr-missing-search.service` sie zurück.
- Seerr: Staffeln werden je Staffel geführt. Bei Teillöschung wird nur der Status der betroffenen Staffel zurückgesetzt.

## Nicht verwaltete Titel (Bestand ohne Radarr/Sonarr)

Beide Wege sind erlaubt:

1. **Übernehmen, dann normal löschen.** Managarr legt den Titel mit vorhandenem Pfad in Radarr/Sonarr an (ohne Verschieben, ohne Download), danach gilt der Ablauf oben.
2. **Direkt über Jellyfin löschen:** `DELETE /Items/{id}` bzw. `DELETE /Items?ids=…`. Jellyfin braucht dafür Schreibrechte auf dem Medienordner. Danach Seerr bereinigen (Schritt 3) und prüfen. Höhere Warnstufe im Popup.

## Wichtig beim Bauen (aus der Live-Prüfung)

- Die Parameter heißen **unterschiedlich**: Radarr `addImportExclusion`, Sonarr `addImportListExclusion`. Die Ausschlussliste liegt bei Radarr unter `/api/v3/exclusions`, bei Sonarr unter `/api/v3/importlistexclusion`.
- Ein Löschaufruf für eine nicht vorhandene ID liefert bei **Radarr 404**, bei **Sonarr 500** („Expected query to return 1 rows but returned 0“) und bei **Seerr 200** ohne Inhalt. Fehlerbehandlung und Prüfung dürfen sich deshalb nicht auf den Statuscode verlassen, sondern fragen danach den Stand ab.
- Die Prüfung in Schritt 5 ist verbindlich. Ein Vorgang gilt erst als erledigt, wenn jedes System bestätigt. Sonst bleibt er „teilweise erledigt“ mit Knopf „Wiederholen“.
- Schritte sind wiederholbar (idempotent) und tragen einen Idempotenz-Schlüssel (Doppelklick löscht nicht doppelt).
