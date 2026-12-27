# Phase 5, Schritte 3 bis 6

Löschvorschläge, Indexer-Limit-Wächter, Benachrichtigungen und Kalender. Die Endpunkte von Radarr und Sonarr wurden vorher live geprüft (21.12.2026, Radarr 7.0.3, Sonarr 4.0.20).

## Live geprüft

- `GET /api/v3/indexerstatus` gibt es in Radarr und Sonarr **nicht** (404). Gesperrte Indexer erkennt Managarr deshalb über die Health-Meldungen (`/api/v3/health`, Quelle `IndexerStatusCheck` und `IndexerLongTermStatusCheck`, die Meldung nennt die Namen) und über Prowlarr (`/api/v1/indexerstatus` mit `disabledTill`). Die Namen der Indexer stehen in `/api/v3/indexer` (z. B. „Treasure-Maps (Prowlarr)“).
- `GET /api/v3/calendar?start&end&unmonitored=false` (Radarr): Felder `title`, `year`, `inCinemas`, `digitalRelease`, `physicalRelease`, `hasFile`, `monitored`, `id`. Die Daten sind Mitternacht UTC.
- `GET /api/v3/calendar?start&end&unmonitored=false&includeSeries=true` (Sonarr): Felder `seriesId`, `title`, `seasonNumber`, `episodeNumber`, `airDateUtc`, `hasFile`, `monitored`, `series.title`. Eine ganze Staffel mit gleichem Sendetag liefert viele Einträge; Managarr fasst sie je Serie und Tag zusammen.

## Löschvorschläge (Seite „Aufräumen“)

Kriterium: Titel in Jellyfin, `play_count = 0`, Größe bekannt, vor mehr als 90, 180, 365 oder 730 Tagen hinzugefügt (Standard 180). Offene und laufende Seerr-Anfragen (Status 2 und 3) sind ausgenommen. Sortiert nach Größe, höchstens 200 Zeilen, die Summe gilt für alle Treffer. Titel ohne Hinzufüge-Datum tauchen nicht auf, weil das Alter unbekannt ist.

Managarr löscht nie von selbst. Die Auswahl öffnet das bekannte Lösch-Popup (nur Admin, Bestätigungswort ab fünf Titeln oder bei Serien, Ablauf siehe `DELETION.md`).

## Indexer-Limit-Wächter

`GET /api/v1/indexers` zeigt je Dienst, welche Indexer gesperrt sind (eine Minute zwischengespeichert). Sind **alle** nutzbaren Indexer eines Dienstes gesperrt, antworten diese Endpunkte mit HTTP 429 und einer Erklärung samt Ende der Sperre:

- `GET /api/v1/media/:id/releases` (interaktive Suche)
- `POST /api/v1/media/:id/search` (Suche starten)
- `POST /api/v1/media/bulk` mit `action=search`

Sind nur einige gesperrt, läuft die Suche normal. Lässt sich der Zustand nicht lesen, wird nicht blockiert. „Laden“ eines bereits gefundenen Releases bleibt möglich.

## Benachrichtigungen

Kanäle: E-Mail (eigener SMTP-Client: TLS 465, STARTTLS 587 oder unverschlüsselt, Anmeldung PLAIN oder LOGIN, Zertifikate werden geprüft) und Webhook (POST mit JSON, Felder `title`, `message`, `text`, `content`, `events`). Passwort und Webhook-Adresse liegen verschlüsselt (AES-256-GCM) in der Datenbank und werden nie wieder ausgegeben.

Ereignisse (einzeln abschaltbar): neue Anfrage wartet, Download fehlgeschlagen, Indexer gesperrt, Speicher knapp (Grenze einstellbar, Standard 5 %), Dienst nicht erreichbar (erst beim zweiten Fehlschlag in Folge), Abgleich fehlgeschlagen, neue Version.

Ablauf: Alle fünf Minuten (erster Lauf 90 Sekunden nach dem Start) werden die aktuellen Zustände gesammelt. Gemeldet wird, was seit dem letzten Lauf neu ist, gebündelt in einer Nachricht je Kanal. Die bekannten Zustände stehen in der Datenbank (`notify.seen`) und überstehen Neustarts. Der erste Lauf merkt sich den Bestand nur. Liest eine Quelle nicht, bleiben ihre bekannten Zustände erhalten, damit sie nicht doppelt gemeldet werden. Ging eine Nachricht über keinen Kanal hinaus, wird sie im nächsten Lauf erneut versucht.

## Kalender

`GET /api/v1/calendar?days=30&unmonitored=1`: Filme mit Kinostart, Digital- und Disc-Termin, Folgen mit Sendetermin (Europe/Berlin). Standard sind nur überwachte Titel.
