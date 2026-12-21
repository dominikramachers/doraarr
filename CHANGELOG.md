# Changelog

## Unreleased

- **Anmeldeseite**: Der Umschalter der Anmeldeart ist nur noch so breit wie seine Einträge. Die Einträge heißen jetzt „Lokal“ und „Jellyfin“.
- **Konto**: Wer sich über Jellyfin oder Microsoft anmeldet, kann sein Passwort nicht in DORAarr ändern (auch nicht über die API). Statt des Formulars steht ein Hinweis, wo es geht: bei Jellyfin unter Benutzermenü, Profil, Passwort (mit Link), bei Microsoft unter myaccount.microsoft.com. Im Profil steht die Anmeldeart. Die Adresse von Jellyfin für diesen Hinweis stellen Admins im Reiter **Anmeldung** ein (ohne Eintrag gilt die Adresse des Konnektors, sofern sie nicht lokal ist).
- **Seitenleiste**: Lange Namen werden gekürzt, die Karte ragt nicht mehr aus der Leiste.

## 0.0.7

- **Anmeldung über Jellyfin und Microsoft Entra (Phase 4)**: Beide Wege sind ab Werk aus. Im neuen Reiter **Anmeldung** der Einstellungen führt ein Assistent Schritt für Schritt durch Einrichtung, Test und Einschalten. Einschalten geht erst nach gelungenem Test; ändert sich danach etwas Wesentliches (Zugangsdaten, Adresse), ist die Anmeldung wieder aus, bis erneut getestet wurde. Die Anmeldung mit Benutzername und Passwort bleibt immer als Notzugang bestehen.
- **Jellyfin-Anmeldung**: Benutzer melden sich mit ihren vorhandenen Jellyfin-Daten an. Admins wählen Jellyfin-Benutzer in einer Liste aus und vergeben die Rolle. Jellyfin-Administratoren können wahlweise automatisch DORAarr-Admin werden. Passwörter und Jellyfin-Tokens werden nicht gespeichert.
- **Microsoft Entra**: Der Assistent liefert die Redirect-URI zum Kopieren, beschreibt App-Registrierung, Geheimnis und Token-Ansprüche und führt eine echte Probe-Anmeldung durch. Es gibt zwei Freigabemodelle: einzelne E-Mail-Adressen oder das ganze Verzeichnis mit Standardrolle. Das Client-Geheimnis wird verschlüsselt gespeichert und nie wieder ausgegeben.
- **Anmeldeseite**: Zeigt nur aktivierte Wege. Lokal und Jellyfin sind als Umschalter im Formular, Microsoft ist ein eigener Knopf. Fehler des Microsoft-Rücksprungs werden auf der Seite angezeigt.
- **Benutzerverwaltung**: Freigegebene Jellyfin- und Microsoft-Konten stehen zusammen mit den lokalen Benutzern in einer Liste. Rolle ändern und Freigabe entfernen sind möglich; der letzte aktive Admin ist geschützt.
- **Sicherheit**: Zustände und Nonces für OIDC sind kurzlebig und einmalig, ID-Tokens werden gegen Microsofts Signaturschlüssel und Pflicht-Claims geprüft, Fehlversuche werden begrenzt, Cookies bleiben HttpOnly/SameSite=Lax/Secure. SSO-Änderungen stehen im Audit-Log.
- **Dokumentation**: Einrichtung und Prüfplan stehen in `docs/AUTH.md`.
- **Katalog**: „anzeigen“ in der Warnung „Seerr verfügbar ohne Datei“ und in „Unstimmigkeiten“ öffnet jetzt direkt die gefilterte Übersicht der betroffenen Titel. Im Detail stehen TMDB- und Seerr-Nummer.

## 0.0.6

- **Abgleich**: Der Jellyfin-Abruf blendet Filme, die in einer Sammlung liegen (z. B. Insidious, Transformers, Jumanji, Hitman, Fall), nicht mehr aus (`collapseBoxSetItems=false`). Diese Filme fehlten bisher im Katalog, in den Abrufzahlen und in „Nie gesehen“, und ihre Seerr-Einträge wurden fälschlich als „verfügbar, obwohl keine Datei existiert“ gemeldet.

## 0.0.5

- **Phase 3 – Anfragen**: Eigene Seite mit Filtern für offen, genehmigt, in Bearbeitung, abgeschlossen, fehlgeschlagen und abgelehnt. Genehmigen und Ablehnen einzeln oder gesammelt; abgelehnte Anfragen lassen sich später genehmigen, fehlgeschlagene erneut senden.
- **Phase 3 – Queue**: Serien-Downloads werden in Serie, Staffel, Staffelpaket und Folge gegliedert. Ein Aufklapper zeigt Release, Status, Indexer, Downloader, Qualität, Sprache, Größe, Punkte, Zeiten und Meldungen. Entfernen ist je Serie, Staffel, Paket oder Folge möglich.
- **Phase 3 – Übernehmen**: Titel, die nur in Jellyfin liegen, lassen sich in Radarr oder Sonarr übernehmen. DORAarr zeigt dabei auf den bestehenden Ordner; Dateien werden weder verschoben noch neu geladen. Standard ist „nicht überwachen“.
- **Phase 3 – Teil-Löschen**: Admins können einzelne Staffeln oder Folgen auswählen. DORAarr entfernt dazugehörige Downloads, setzt sie auf nicht überwacht, löscht die gewählten Dateien in Sonarr, bereinigt Jellyfin und prüft das Ergebnis. Die Serie bleibt bestehen.
- **Dokumentation**: Geprüfte Endpunkte, Testfälle und Einschränkungen stehen in `docs/PHASE3.md`.

## 0.0.4

- **Oberfläche**: Eigene Seiten für Downloads und Abrufe. Die Startseite ist kompakter; Abruf- und Speicherdetails wurden von dort entfernt.
- **Katalog**: Fehlende Jellyfin-Cover werden über Radarr oder Sonarr nachgeladen.
- **Aktionen**: Titel löschen (nur Admin), hinzufügen, neu suchen, interaktive Suche, Überwachung einzeln oder gesammelt sowie Queue-Einträge mit drei Modi entfernen.
- **Dokumentation**: Geprüfte Endpunkte und Einschränkungen stehen in `docs/ACTIONS.md`.

## 0.0.3

- **API**: Schreibende JSON-Endpunkte akzeptieren jetzt auch Anfragen ohne Body.
- **Release**: Das Release-Skript legt den Abschnitt `Unreleased` nach einem Release automatisch neu an.

## 0.0.2

- **Oberfläche**: Der Katalog nutzt einen Zwischenspeicher mit Detailansicht, Filterung, Sortierung, Mehrfachauswahl und fehlertoleranten Covern.
- **Abgleich**: Radarr, Sonarr, Seerr und Jellyfin werden alle 60 Minuten zusammengeführt; Zuordnung über TMDB- und TVDB-IDs.
- **Speicher und Nutzer**: Belegung der Medienpfade, Abrufe und „Nie gesehen“ stammen aus Jellyfin-Nutzerdaten und dem Playback-Reporting-Plugin.
- **Monitor-API**: Token mit dem Bereich `monitor` liefern `/api/v1/monitor/summary`, Detailinformationen und den Prometheus-Endpunkt `/metrics`; die API deckt Dienste, Queue, Indexer, Speicher, Abgleich, Katalog und Update ab.
- **Selbst-Update**: Lädt das neueste GHCR-Abbild, legt eine Sicherung an, startet neu und führt bei Fehlern automatisch ein Rollback aus. Der Updater ist ein eigener Container und hat als einziger den Docker-Socket.
- **Sicherheit**: Setup, Sitzungen, Rollen, Audit-Log und verschlüsselte Konnektor-Schlüssel.

## 0.0.1

- Erste Version: Fastify-API, React-Oberfläche, Docker-Abbild und Release-Workflow.
