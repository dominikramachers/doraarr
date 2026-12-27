# Hygiene (Phase 5, Schritt 2)

Die Seite **Hygiene** zeigt Unstimmigkeiten zwischen Jellyfin, Radarr, Sonarr und Seerr. Behoben wird nur in Seerr (Eintrag zurücksetzen), nur durch Admins und nur nach Bestätigung. Dateien, Radarr, Sonarr und Jellyfin fasst die Seite nie an.

## Routen

| Route | Recht | Zweck |
| --- | --- | --- |
| `GET /api/v1/hygiene` | lesen | Auswertung aus dem Katalog (bis 200 Einträge je Gruppe, dazu die Gesamtzahl) |
| `POST /api/v1/hygiene/seerr-reset` | Admin | Body `{ ids: [Katalog-IDs] }`, höchstens 50 |

## Gruppen

- **Fehlzuordnung in Seerr**: reiner Seerr-Eintrag, dessen `jellyfinMediaId` auf einen Jellyfin-Titel zeigt, den der Katalog unter anderer TMDB-Nummer führt (Rest einer früheren falschen Zuordnung in Jellyfin).
- **Seerr „verfügbar“ ohne Datei**: reiner Seerr-Eintrag mit Status 4 oder 5 ohne Fehlzuordnung.
- **Leere Seerr-Einträge**: reiner Seerr-Eintrag, weder verfügbar (4, 5) noch offen oder in Bearbeitung (2, 3).
- **Leere Hüllen**: in Radarr/Sonarr, ohne Datei, nicht überwacht, nicht in Jellyfin. Löschen im Katalog mit dem üblichen Popup.
- **Ohne deutsche Tonspur**: nur Radarr- und Sonarr-Dateien (siehe unten).

## Zurücksetzen in Seerr

`DELETE /api/v1/media/{seerrId}` (wie „Daten löschen“ in Seerr). Vorher prüft Managarr je Eintrag: reiner Seerr-Eintrag, Status nicht offen oder in Bearbeitung, und `mediaInfo.requests` im Titeldetail ist leer. Gibt es Anfragen oder sind sie nicht prüfbar, wird übersprungen. Danach wird nachgeprüft, dass Seerr den Eintrag nicht mehr führt; erst dann verschwindet er aus dem Katalog. Jede Runde steht im Protokoll (`hygiene.seerr-reset`).

## Tonspur-Prüfung

Geprüft wird je Datei in Radarr (`movieFile`) und Sonarr (`/api/v3/episodefile?seriesId=`): zuerst `mediaInfo.audioLanguages` (echte Tonspur), ersatzweise `languages` (Release-Name). Sind beide unbestimmt (`und`, leer, `Unknown`), gilt die Datei als nicht bestimmbar und wird nie als fehlend gemeldet. Eine Serie zählt als fehlend, sobald eine Folgendatei eine bestimmte Sprache ohne Deutsch hat.

Titel nur in Jellyfin werden nicht geprüft: Gemessen am 21.12.2026 tragen dort 1.079 von 1.194 Filmen und 2.811 von 3.000 Folgen nur die Sprache `und`.

## Neue Spalten im Katalog (Migration 2)

`seerr_jf_id` (Jellyfin-ID laut Seerr), `audio_de` (1 deutsch, 0 fehlt, leer unbestimmt), `audio_missing`, `audio_total`. Sie füllt der Abgleich; nach dem Update stehen sie erst nach dem ersten Abgleich (Knopf „Abgleich starten“ oder stündlich automatisch).
