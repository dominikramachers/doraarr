# Sicherheit

DORAarr hält Administrator-Schlüssel für Radarr, Sonarr, Prowlarr, SABnzbd, Seerr und Jellyfin. Bitte behandle es wie diese Dienste selbst.

## Sicherheitslücke melden

Bitte **kein öffentliches Issue** öffnen. Nutze auf GitHub den Reiter *Security → Report a vulnerability* dieses Repositories.

## Grundsätze

- Kein `docker.sock` im Hauptcontainer. Nur der separate Updater-Container hat Zugriff, hört nur auf `127.0.0.1`, verlangt ein Token und fasst nur den eigenen Container an.
- Das Medienverzeichnis wird nur lesend eingehängt. Gelöscht wird über die APIs der Dienste.
- Konnektor-Schlüssel liegen verschlüsselt in der Datenbank, der Hauptschlüssel in einer Datei außerhalb davon.
- Passwörter werden mit scrypt gehasht, Sitzungen liegen als Hash in der Datenbank, Cookies sind HttpOnly und SameSite=Strict.
- Schreibende Aktionen werden im Audit-Log protokolliert.
