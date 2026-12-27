# Downloads

## Live-Stand
Fortschritt und Restzeit kommen direkt aus SABnzbd (`nzo_id` = `downloadId`). Ein Eintrag, den SABnzbd weder in der Warteschlange noch im Verlauf kennt, gilt als abgebrochen und wird ausgeblendet.

## Grenze von 3 Versuchen
- Managarr schaltet in Radarr/Sonarr „Redownload Failed“ aus und sucht selbst neu.
- Gezählt werden Fehlschläge seit dem letzten Import. Nach 3 Versuchen wird der Titel (bei Serien die Folge) nicht mehr überwacht und als Fall gelistet. Titel mit vorhandener Datei bleiben unberührt.
- Ein Fall schließt sich bei erfolgreichem Import, wenn der Titel gelöscht wird, mit „Verwerfen“ oder wenn während eines neuen Versuchs die Überwachung ausgeschaltet wird.
- Wird der Titel wieder überwacht, zählt die Grenze von vorn.

## Manueller und automatischer Import
Ein fertig geladener Download, den Radarr/Sonarr nicht selbst importieren, erscheint unter „Handlungsbedarf“. Im Popup stehen alle Dateien mit erkannter Folge bzw. Film, Qualität, Sprache und Größe; bei Serien lässt sich die Folge wählen. Importiert wird über den Befehl `ManualImport` des Dienstes.

Der automatische Import (Einstellungen → System, anfangs aus) greift nur, wenn alles zutrifft:
- einzige Meldung ist die Zuordnung über die ID
- erkannt wird genau das, wofür der Download gestartet wurde (Grab im Verlauf)
- kein Ablehnungsgrund, noch keine Datei vorhanden

Je Download gibt es einen automatischen Versuch.

## Monitoring
`alerts.stopped` in `/api/v1/monitor/summary`: `id`, `app`, `title`, `state`, `attempts`, `message`.

## Dienst-Updates
Radarr, Sonarr, Prowlarr, SABnzbd (Images von LinuxServer) und Seerr (`ghcr.io/seerr-team/seerr`) aktualisiert der Container `managarr-updater`. Gesichert wird vorher über den Dienst selbst, bei Seerr durch den Updater. Der Updater aktualisiert sich nicht selbst:

    cd /opt/managarr && docker compose pull managarr-updater && docker compose up -d managarr-updater
