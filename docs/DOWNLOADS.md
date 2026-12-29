# Downloads

## Live-Stand
Fortschritt und Restzeit kommen direkt aus SABnzbd (`nzo_id` = `downloadId`). Ein Eintrag, den SABnzbd weder in der Warteschlange noch im Verlauf kennt, gilt als abgebrochen und wird ausgeblendet. Laufende Downloads zeigen „Versuch x von y“.

## Versuchsgrenze
Einstellbar unter **Einstellungen → Downloads** (nur Admin).

| Einstellung | Standard | Bedeutung |
|---|---|---|
| Versuche je Film | 10 | |
| Versuche je Folge | 10 | |
| Versuche je Staffelpaket | 3 | danach nur noch Einzelfolgen; 0 = gleich Einzelfolgen |
| Wiederholungen je Tag | 100 | 0 = unbegrenzt |
| Aufgegebene erneut versuchen nach | 14 Tagen | 0 = nie |

- Managarr schaltet in Radarr/Sonarr „Redownload Failed“ aus und sucht selbst neu.
- Gezählt werden Fehlschläge seit dem letzten Import, aus der ganzen Historie.
- Reagiert wird nur auf neue Fehlschläge. Alte Einträge der Historie lösen nach einem Neustart oder Update nichts aus.
- Was wegen der Tagesbremse oder gesperrter Indexer nicht gesucht werden kann, bleibt vorgemerkt.
- Ist die Grenze erreicht, wird der Titel (bei Serien die Folge) nicht mehr überwacht und als Fall gelistet. Titel mit vorhandener Datei bleiben unberührt.
- Aufgegebene Titel werden nach der Wartezeit von selbst erneut versucht, höchstens 10 je Stunde.
- Ein Fall schließt sich bei erfolgreichem Import, wenn der Titel gelöscht wird, mit „Verwerfen“ oder wenn während eines neuen Versuchs die Überwachung ausgeschaltet wird.
- Wird der Titel wieder überwacht, zählt die Grenze von vorn.
- Je Film oder Serie lässt sich im Katalog ein eigener Wert oder „unbegrenzt“ setzen.

## SABnzbd
- Auf der Downloads-Seite: Pause, Tempolimit, „Nach oben“.
- Unter Einstellungen → Downloads: Verbindungen je Server, Tempolimit dauerhaft oder nach Uhrzeit (Europe/Berlin), Prüfung vor dem Laden, Mindestplatz.
- Nötig ist der vollständige API-Schlüssel, nicht der NZB-Schlüssel.
- Eine Änderung der Verbindungen unterbricht den laufenden Download kurz.

## Fehlend und Sperrliste
- **Fehlend**: überwachte Filme und Folgen ohne Datei, mit Suche für die Auswahl (höchstens 25).
- Nächtliche Suche (anfangs aus): zwischen 3 und 5 Uhr, standardmäßig 20 Titel, die am längsten nicht gesuchten zuerst.
- **Sperrliste**: gesperrte Releases ansehen und wieder freigeben.

## Je Titel
| Aktion | Recht | Wirkung |
|---|---|---|
| Verlauf | lesen | Was wann geladen, importiert oder gescheitert ist |
| Neu einlesen | Verwalter | Radarr/Sonarr liest den Ordner neu |
| Datei ersetzen | Admin | nach Rückfrage: Release sperren (sofern der Download im Verlauf steht), Datei löschen, neu suchen; zählt nicht als Fehlversuch |
| Umbenennen | Admin | mit Vorschau |
| Profil, Ordner, Serientyp, neue Staffeln | Admin | wie in Radarr/Sonarr |

Beim Hinzufügen einer Serie lassen sich die Staffeln (alle, erste, neueste, nur künftige), das Überwachen neuer Staffeln und der Serientyp Anime wählen.

## Manueller und automatischer Import
Ein fertig geladener Download, den Radarr/Sonarr nicht selbst importieren, erscheint unter „Handlungsbedarf“. Im Popup stehen alle Dateien mit erkannter Folge bzw. Film, Qualität, Sprache und Größe; bei Serien lässt sich die Folge wählen. Wurde der Film oder die Serie falsch oder gar nicht erkannt, lässt sich der Titel selbst wählen. Importiert wird über den Befehl `ManualImport` des Dienstes.

Der automatische Import (Einstellungen → Downloads, anfangs aus) greift nur, wenn alles zutrifft:
- einzige Meldung ist die Zuordnung über die ID
- erkannt wird genau das, wofür der Download gestartet wurde (Grab im Verlauf)
- kein Ablehnungsgrund, noch keine Datei vorhanden

Je Download gibt es einen automatischen Versuch.

## Was in Radarr, Sonarr und Prowlarr bleibt
Qualitätsprofile, Custom Formats, Dateibenennung, Indexer und Download-Client.

## Monitoring
`alerts.stopped` in `/api/v1/monitor/summary`: `id`, `app`, `title`, `state`, `attempts`, `message`.

## Dienst-Updates
Radarr, Sonarr, Prowlarr, SABnzbd (Images von LinuxServer) und Seerr (`ghcr.io/seerr-team/seerr`) aktualisiert der Container `managarr-updater`. Gesichert wird vorher über den Dienst selbst, bei Seerr durch den Updater. Der Updater aktualisiert sich nicht selbst:

    cd /opt/managarr && docker compose pull managarr-updater && docker compose up -d managarr-updater
