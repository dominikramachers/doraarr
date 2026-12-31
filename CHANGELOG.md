# Changelog

## Unreleased

## 0.0.24

- **Downloads**: In der Warteschlange steht „lädt“ nur noch beim Download, der gerade geladen wird; die anderen zeigen „wartet“, bei angehaltener Warteschlange „pausiert“.
- **Downloads**: Jeden Download einzeln pausieren und fortsetzen. Pausierte zeigen „pausiert“ statt „lädt“, dazu den Grund, falls SABnzbd selbst angehalten hat (z. B. „Passwortschutz erkannt“).

## 0.0.23

- **Versuchsgrenze einstellbar** (Einstellungen → Downloads): 10 je Film und je Folge statt fest 3, Staffelpakete 3 Mal und danach Einzelfolgen, höchstens 100 Wiederholungen je Tag, aufgegebene Titel nach 14 Tagen erneut. Abweichungen je Film oder Serie im Katalog.
- **Fehler behoben**: Die Versuche wurden nur aus den letzten 1000 Zeilen der Historie gezählt.
- **SABnzbd**: Verbindungen, Tempolimit (auch zeitgesteuert), Prüfung vor dem Laden und Mindestplatz; auf der Downloads-Seite Pause, Tempo, „Nach oben“ und „Versuch x von y“.
- **Fehlend** und **Sperrliste** als neue Bereiche unter Downloads, auf Wunsch nächtliche Suche nach Fehlendem.
- **Je Titel**: Verlauf, Datei ersetzen, neu einlesen, umbenennen, Qualitätsprofil, Ordner, Serientyp und neue Staffeln.
- **Hinzufügen**: Staffelauswahl, neue Staffeln überwachen, Serientyp Anime.
- **Import**: Film bzw. Serie selbst wählen, auch wenn gar nichts erkannt wurde.
- Der Schalter „Automatischer Import“ liegt jetzt unter Einstellungen → Downloads.

## 0.0.22

- **Abhängigkeiten aktualisiert**, unter anderem `@fastify/static` 11, Vite 8 und TypeScript 7. Keine neuen Funktionen.

## 0.0.21

- **Umbenannt in Managarr** (Repository `enhanced-managarr`, Image `ghcr.io/dominikramachers/managarr`). Bestehende Installationen werden einmal von Hand umgestellt: neue `compose.yml` verwenden, in `data/` die Datenbankdateien in `managarr.sqlite*` umbenennen und in `.env` die Versionsvariable in `MANAGARR_TAG`. Danach neu anmelden; die Werte unter `/metrics` beginnen mit `managarr_`.

## 0.0.20

- **Manueller Import**: Hängt ein fertiger Download (z. B. „matched to series by ID“), lässt er sich in Managarr importieren, mit Dateiliste, Folgenwahl und „Alle auswählen“. Link unter „Handlungsbedarf“ und in der Warteschlange.
- **Automatischer Import** (Einstellungen → System, anfangs aus): nur bei reiner ID-Zuordnung, passender Folge bzw. passendem Film, ohne Ablehnungsgrund und ohne vorhandene Datei.

## 0.0.19

- **E-Mail**: Neues Design mit Cover und Details zur Anfrage (Bilder stecken in der Mail, keine Links). Die Test-Mail zeigt die neueste Anfrage als Beispiel.
- **Updater**: Wird nach einem Managarr-Update automatisch mit erneuert, bei einem Fehlschlag läuft der alte weiter. Einmalig muss er nach diesem Release noch von Hand neu erstellt werden.
- **Texte**: „1 Anfrage wartet“ statt „warten“.
- **Navigation**: Zähler an „Anfragen“ (offene Anfragen) und „Downloads“ (Einträge in der SABnzbd-Warteschlange); am Desktop rechts in der Zeile, am Handy als Kreis am Symbol. Bei null keine Zahl.

## 0.0.18

- **Sicherheit**: Die MFA-Endpunkte für Stand und Bestätigung nehmen keine API-Tokens mehr an, nur angemeldete Benutzer.
- **Updates**: Auch Seerr im Docker-Container lässt sich über „Jetzt aktualisieren“ installieren. Vorher werden Datenbank und Einstellungen gesichert, bei einem Fehlschlag zurückgespielt. Voraussetzungen: Image-Tag `latest` (kein fester Versions-Tag) und der Updater-Container einmal neu erstellt.

## 0.0.17

- **Downloads**: Fortschritt live aus SABnzbd, abgebrochene Downloads verschwinden. „Zuletzt abgeschlossen“ bleibt erhalten, ein Eintrag je Titel mit Zahl der Versuche.
- **Grenze von 3 Versuchen**: Managarr sucht selbst neu (in Radarr/Sonarr wird „Redownload Failed“ abgeschaltet), gibt danach auf und listet den Fall unter „Fehlgeschlagene Downloads“. Neu in der Monitoring-API: `alerts.stopped`.
- **Updates**: neue Versionen auf der Startseite; Radarr, Sonarr, Prowlarr und SABnzbd lassen sich dort installieren (Updater-Container einmal neu erstellen, siehe `docs/DOWNLOADS.md`).
- **Handy**: Vorlagen-Knöpfe verrutschen nicht mehr, „Als Regel speichern“ liegt im Filter-Popup.

## 0.0.16

- **Handy**: Untere Leiste mit vier Zielen und „Mehr“; Abmelden unter Einstellungen → Konto. Filter öffnen sich als Popup, Vorgaben lassen sich seitlich wischen. Flachere Kennzahlen, keine Seite ragt mehr über den Bildschirm, Eingabefelder zoomen nicht mehr.

## 0.0.15

- **App-Symbol iPhone**: Das Manifest enthält nur noch PNG-Symbole, weitere von iOS abgefragte Adressen liefern das Bild statt der Startseite.

## 0.0.14

- **App-Symbol**: „Zum Home-Bildschirm“ auf dem iPhone zeigt jetzt das Managarr-Symbol (PNG-Symbole, auch für Android und ältere Browser).
- **Umschalter** (z. B. „Befunde / Aufräumen“): Der aktive rechte Knopf hat jetzt auch links den gelben Rahmen.
- **Aufräumen**: „Nicht gesehen seit“ (auch in „Beendete Serien“ und „Serien, lange nicht gesehen“) zeigt nie abgespielte Titel erst, wenn sie mindestens so lange im Bestand sind.

## 0.0.13

- **MFA** (Authenticator-App) je Benutzer, auch für Jellyfin- und Microsoft-Konten, mit QR-Code und 10 Wiederherstellungscodes. Admins können MFA zurücksetzen und für Admins zur Pflicht machen. Notfall: `apps/server/dist/mfa-reset.js`.
- **Sicherheit**: Die Client-IP lässt sich nicht mehr über `X-Forwarded-For` fälschen (`TRUST_PROXY`, Standard `loopback`). Die Anmeldesperre gilt zusätzlich je Konto und übersteht Neustarts. Sitzungen enden spätestens nach 30 Tagen. HSTS-Header.
- **E-Mail-Empfänger** als Blöcke im Eingabefeld.
- **Aufräumen**: Vorlagen „Duplikate“, „Niedrige Qualität“ (mit Suche) und „Beendete Serien“. Sie greifen nach dem ersten Katalogabgleich.
- **Monitoring-API**: `hygiene` mit den Anzahlen der Befunde.
- **Protokoll** mit lesbaren Texten; die interaktive Suche nennt einzelne gesperrte Indexer.
- **Monitoring-API**: `alerts` liefert offene Anfragen, fehlgeschlagene Downloads und wöchentliche Aufräum-Regeln mit Namen, damit Zabbix je Eintrag eine eigene Meldung erzeugen kann.

## 0.0.12

- **Updates der Dienste**: Die Monitoring-API meldet je Dienst, ob es eine neuere Version gibt (`components[].update`). Der Update-Hinweis von Radarr, Sonarr und Prowlarr zählt nicht mehr als Warnung.
- **Hygiene** hat ein Besen-Symbol.
- **Benutzerliste**: Lange Namen und die Rollenknöpfe überlappen nicht mehr.

## 0.0.11

- **Kalender**: Kommende Titel aus Seerr zeigen jetzt ihr Cover (über den eigenen Server geladen).
- **Übersicht**: Veralteter Hinweis bei den offenen Anfragen durch einen Verweis auf „Anfragen“ ersetzt.
- **README** mit Screenshots aus erfundenen Demo-Daten.

## 0.0.10

- **Hygiene mit zwei Reitern**: **Befunde** (die bisherige Diagnose) und **Aufräumen**. Der Menüpunkt „Aufräumen“ entfällt, alte Links führen in den Reiter. „Nie gesehen“ bleibt als Liste in Views (mit Verweis „Als Aufräum-Regel“).
- **Seerr-Altlasten (Befunde)**: Die 935 „leeren Seerr-Einträge“ waren Titel, die Seerr als „gelöscht“ (Status 7) oder „unbekannt“ (Status 1) führt, also der Normalzustand nach dem Löschen in Jellyfin. Sie stehen jetzt in einer eigenen ruhigen Karte „Seerr-Altlasten“ und in keiner Warnung. Zurücksetzen ist optional: **Vorschau prüfen** (prüft jeden Eintrag, ändert nichts), Bestätigung, dann in kleinen Schritten mit Fortschritt. Titel mit Anfragen werden übersprungen. Der Status „gelöscht“ hieß in der Anzeige fälschlich „6“; Seerr führt ihn als 7 (6 = blockiert).
- **Aufräumen mit Filtern, Vorschau und Regeln**: Filter nach Art, Tagen im Bestand, Größe, Bewertung (höchstens), Abrufen (höchstens, 0 = nie gesehen), „nicht gesehen seit“, verwaltet und überwacht. Die Vorschau zeigt Treffer, Summe in GB und die Liste; einzelne Titel lassen sich abwählen. Vorlagen: Nie gesehen und alt, Schlecht bewertet und nie gesehen, Speicherfresser, Serien lange nicht gesehen, eigener Filter. Gelöscht wird nie von selbst, nur über das bekannte Lösch-Popup (Admin). Filter lassen sich als **Regel** speichern; eine Regel kann **wöchentlich** prüfen und meldet über die Benachrichtigungen nur Titel, die seit der letzten Prüfung neu dazukamen (neues Ereignis „Aufräum-Regel hat neue Treffer“). Neu: `GET /api/v1/cleanup/preview`, `GET/POST /api/v1/cleanup/rules`, `DELETE /api/v1/cleanup/rules/:id`.
- **Kalender**: Neuer Schalter „kommende Titel aus Seerr (TMDB)“ zeigt kommende Filme und Serien, die es bei uns noch nicht gibt (`discover/movies|tv/upcoming`), markiert als „nicht bei uns“ oder „angefragt“. Admins können sie mit **Anfragen** und Bestätigung über Seerr anfragen (Seerr genehmigt für Admins sofort). Neu: `POST /api/v1/calendar/request`. Cover gibt es für diese Titel nicht, weil die Oberfläche keine fremden Bilder lädt.
- **Übersicht**: Die Begrüßung lautet nur noch „Guten Abend“ (bzw. Morgen, Tag, Nacht), ohne Namen.
- **Knopf „Neu laden“**: Das Symbol sitzt jetzt auf einer Linie mit dem Text und mittig. Das gilt für alle Knöpfe mit Symbol.

## 0.0.9

- **Löschvorschläge (Phase 5, Schritt 3)**: neue Seite **Aufräumen**. Sie listet Titel, die nie gesehen wurden und länger als 90 Tage, 180 Tage, 1 oder 2 Jahre im Bestand liegen, die größten zuerst, mit der Summe des Platzes, den sie belegen. Titel mit offener oder laufender Seerr-Anfrage fehlen. Managarr löscht nie von selbst: Die Auswahl öffnet das bekannte Lösch-Popup (nur Admin).
- **Indexer-Limit-Wächter (Schritt 4)**: Sind alle Indexer von Radarr oder Sonarr gesperrt (z. B. Abruflimit, HTTP 429), lehnt Managarr Suchen ab (interaktive Suche, Suche starten, Mehrfachsuche) und nennt die Indexer samt Ende der Sperre. Neu: `GET /api/v1/indexers`. Radarr und Sonarr haben keinen Endpunkt für den Indexer-Status; Managarr liest die Health-Meldungen und den Status in Prowlarr.
- **Benachrichtigungen (Schritt 5)**: neuer Reiter in den Einstellungen. Kanäle E-Mail (SMTP mit TLS oder STARTTLS) und Webhook (JSON). Ereignisse einzeln wählbar: neue Anfrage, fehlgeschlagener Download, gesperrter Indexer, Speicher knapp, Dienst nicht erreichbar, Abgleich fehlgeschlagen, neue Version. Mehrere Meldungen kommen gebündelt, nichts wird doppelt gemeldet, auch nicht nach einem Neustart. Mit Testknopf je Kanal. Details: `docs/PHASE5.md`.
- **Kalender (Schritt 6)**: neue Seite mit Kinostart, Digital- und Disc-Terminen der Filme (Radarr) und den Sendeterminen der Folgen (Sonarr), nach Tagen gegliedert. Zeitraum wählbar, auf Wunsch auch nicht überwachte Titel. Folgen vom selben Tag werden je Serie zusammengefasst.
- **Handy**: Mit neun Einträgen lässt sich die untere Leiste seitlich wischen.
- **Hygiene (Phase 5, Schritt 2)**: neue Seite **Hygiene** in der Seitenleiste. Sie zeigt Unstimmigkeiten zwischen den Systemen:
  - **Fehlzuordnung in Seerr**: Seerr führt zu einer Jellyfin-Datei einen Eintrag unter anderer TMDB-Nummer als Jellyfin (Rest einer früheren falschen Zuordnung, z. B. Oben 2012 neben Oben 2009).
  - **Seerr „verfügbar“ ohne Datei** und **leere Seerr-Einträge**.
  - **Leere Hüllen** in Radarr und Sonarr (ohne Datei, nicht überwacht, nicht in Jellyfin), mit Verweis in den Katalog zum Löschen.
  - **Ohne deutsche Tonspur**: geprüft werden die Dateien in Radarr und Sonarr nach der echten Tonspur, ersatzweise nach dem Release-Namen. Unbestimmte Sprachen („und“) gelten nie als fehlend. Titel nur in Jellyfin lassen sich nicht prüfen.
- **Seerr-Einträge zurücksetzen** (nur Admin, mit Vorschau und Bestätigung): entfernt nur den Eintrag in Seerr, nie Dateien. Einträge mit Anfragen, offene und laufende werden übersprungen; danach wird nachgeprüft. Details: `docs/HYGIENE.md`.
- **Abgleich**: merkt sich die Jellyfin-ID, die Seerr zu jedem Eintrag führt, und das Ergebnis der Tonspur-Prüfung (Datenbank-Migration, die neuen Werte stehen nach dem ersten Abgleich nach dem Update).
- **Protokoll (Phase 5, Schritt 1)**: Der Reiter **Protokoll** in den Einstellungen wurde ausgebaut. Suche in Person, Aktion, Ziel und Einzelheiten, Filter nach Ergebnis und Person, „Mehr laden“ mit Gesamtzahl, lesbare Aktionsnamen, aufklappbare Einzelheiten und CSV-Export (Zellen, die Excel als Formel liest, sind entschärft). Die Aufbewahrung ist wählbar (90 Tage, 180 Tage, 1 Jahr, 2 Jahre, unbegrenzt; Standard 1 Jahr), aufgeräumt wird höchstens einmal am Tag.

## 0.0.8

- **Anmeldeseite**: Der Umschalter der Anmeldeart ist nur noch so breit wie seine Einträge. Die Einträge heißen jetzt „Lokal“ und „Jellyfin“.
- **Konto**: Wer sich über Jellyfin oder Microsoft anmeldet, kann sein Passwort nicht in Managarr ändern (auch nicht über die API). Statt des Formulars steht ein Hinweis, wo es geht: bei Jellyfin unter Benutzermenü, Profil, Passwort (mit Link), bei Microsoft unter myaccount.microsoft.com. Im Profil steht die Anmeldeart. Die Adresse von Jellyfin für diesen Hinweis stellen Admins im Reiter **Anmeldung** ein (ohne Eintrag gilt die Adresse des Konnektors, sofern sie nicht lokal ist).
- **Seitenleiste**: Lange Namen werden gekürzt, die Karte ragt nicht mehr aus der Leiste.

## 0.0.7

- **Anmeldung über Jellyfin und Microsoft Entra (Phase 4)**: Beide Wege sind ab Werk aus. Im neuen Reiter **Anmeldung** der Einstellungen führt ein Assistent Schritt für Schritt durch Einrichtung, Test und Einschalten. Einschalten geht erst nach gelungenem Test; ändert sich danach etwas Wesentliches (Zugangsdaten, Adresse), ist die Anmeldung wieder aus, bis erneut getestet wurde. Die Anmeldung mit Benutzername und Passwort bleibt immer als Notzugang bestehen.
  - **Jellyfin**: Es kommen nur freigegebene Jellyfin-Benutzer hinein (Auswahl aus der Jellyfin-Benutzerliste, mit Rolle). Optional werden Jellyfin-Administratoren automatisch als Admin zugelassen. Das Passwort prüft Jellyfin, Managarr speichert keines. Auf der Anmeldeseite erscheint die Auswahl „Managarr-Konto / Jellyfin-Konto“.
  - **Microsoft Entra**: Anmeldung mit Authorization-Code-Ablauf, PKCE, Client-Geheimnis und signaturgeprüftem ID-Token (nur ein Mandant). Der Assistent erklärt die App-Registrierung in Entra mit kopierbarer Umleitungs-URI, prüft per Probe-Anmeldung und lässt entweder nur freigegebene Konten (Anmeldeadresse) oder alle Konten des Verzeichnisses zu (neue Konten nie als Admin). Auf der Anmeldeseite erscheint „Mit Microsoft anmelden“.
  - Details: `docs/PHASE4.md`.
- **Katalog**: neuer Filter „Seerr „verfügbar“ ohne Datei“ (`scope=stale`). Die Warnung „Seerr-Einträge stehen auf verfügbar, obwohl keine Datei existiert“ und die Zahl unter „Unstimmigkeiten“ führen jetzt mit „anzeigen“ direkt auf diese Liste. Der Filter nutzt dieselbe Bedingung wie die Zählung, Liste und Zahl stimmen also überein. Im Detail eines Titels stehen jetzt TMDB- und Seerr-Nummer (für „Daten löschen“ in Seerr).

## 0.0.6

- **Abgleich**: Der Jellyfin-Abruf blendet Filme, die in einer Sammlung liegen (z. B. Insidious, Transformers, Jumanji, Hitman, Fall), nicht mehr aus (`collapseBoxSetItems=false`). Diese Filme fehlten bisher im Katalog, in den Abrufzahlen und in „Nie gesehen“, und ihre Seerr-Einträge wurden fälschlich als „verfügbar, obwohl keine Datei existiert“ gemeldet.

## 0.0.5

- **Anfragen**: neue Seite in der Seitenleiste. Seerr-Anfragen nach Status filtern (offen, genehmigt, in Bearbeitung, abgeschlossen, fehlgeschlagen, abgelehnt, alle) mit Cover, Anfragendem und Staffeln. **Genehmigen** und **Ablehnen** einzeln oder per Mehrfachauswahl, abgelehnte Anfragen lassen sich nachträglich genehmigen, fehlgeschlagene erneut senden.
- **Downloads mit Einzelheiten**: Serien sind jetzt in Serie, Staffel und Download gegliedert (ein Staffelpaket ist ein Download mit allen Folgen). Je Download: Release, Status, Indexer, Downloader, Qualität, Sprache, Punkte, Größe, Zeiten und Meldungen von Radarr/Sonarr. Aus den Downloads nehmen geht für Serie, Staffel, Paket und Folge.
- **Übernehmen**: Titel, die nur in Jellyfin liegen, lassen sich in Radarr oder Sonarr anlegen (einzeln im Detail oder per Mehrfachauswahl im Katalog). Der Eintrag zeigt auf den bestehenden Ordner, Dateien werden nicht verschoben, umbenannt oder neu geladen. Filme prüft Managarr auf erkannte Datei und macht sonst alles rückgängig. Danach lässt sich der Titel korrekt löschen.
- **Teilweise löschen** (nur Admin): einzelne Staffeln oder Folgen einer Serie. Ablauf: Downloads entfernen, nicht mehr überwachen, Dateien in Sonarr löschen, Jellyfin bereinigen, Seerr-Eintrag zurücksetzen, Prüfung. Die Serie bleibt bestehen.
- Neue Pfadzuordnung für Übernehmen: `ADOPT_JELLYFIN_ROOT` (Standard `/jellyfin/media`) und `ADOPT_ARR_ROOT` (Standard `/data`).
- Handy: Die untere Leiste passt mit sechs Einträgen.

## 0.0.4

- **Löschen** (nur Admin) mit Bestätigungs-Popup und **Mehrfachauswahl** im Katalog (Raster und Liste, „Seite auswählen“, Auswahlleiste). Ablauf je Titel: Downloads aus der Warteschlange und SABnzbd entfernen, Radarr/Sonarr (Dateien und Eintrag, auf Wunsch Ausschlussliste), Seerr (Eintrag, Titel wieder anfragbar), Jellyfin (Bibliothekseintrag), danach **Prüfung** in jedem System. Fortschritt je Titel mit Schritten, Abbrechen und „Erneut versuchen“. Ab fünf Titeln oder bei ganzen Serien muss LÖSCHEN eingetippt werden. Titel, die nur in Jellyfin liegen, werden nur mit ausdrücklicher Option direkt über Jellyfin gelöscht.
- **Titel hinzufügen**: Suche nach Filmen (Radarr) und Serien (Sonarr) mit Cover, Qualitätsprofil und Medienordner wählbar, auf Wunsch sofort suchen.
- **Suche starten** für Film, ganze Serie, Staffel oder einzelne Folge; im Katalog auch für mehrere Titel (bis 25).
- **Interaktive Suche** im Popup: Releases der Indexer mit Qualität, Sprache, Größe, Alter, Punkten und Ablehnungsgründen, sortier- und filterbar; ein Klick übergibt das Release an den Downloader (abgelehnte nur nach Rückfrage).
- **Überwachung** umschaltbar für Film, Serie, Staffel und Folge, auch für mehrere Titel. Beim Ausschalten werden passende Downloads aus der Warteschlange genommen.
- **Downloads**: jeder Eintrag lässt sich aus den Downloads nehmen (nicht mehr überwachen, nur entfernen oder Release sperren und neu suchen). Bei Serien für die ganze Serie oder je Folge.
- Im Detail eines Titels: Aktionen mit Staffeln und Folgen (Status, Überwachung, Suche).
- Neue Seiten in der Seitenleiste: **Downloads** (Kennzahlen, Warteschlange mit Serien je Serie und aufklappbaren Folgen, zuletzt abgeschlossen, gesperrte Indexer; aktualisiert alle 5 Sekunden) und **Views** (Abrufe gesamt, nie gesehen, Nutzer, meist gesehen, zuletzt gesehen, größte nie gesehene Titel, Verweise in den Katalog nach Abrufen sortiert).
- Übersicht verschlankt: Kachel „Speicher frei“ entfernt (Warnung bei wenig Platz bleibt unter Handlungsbedarf), Downloads und Nutzungslisten ausgelagert. Es bleiben Kennzahlen, Handlungsbedarf neben den offenen Anfragen, Zuwachs, Genres, zuletzt hinzugefügt, überwacht ohne Datei, Komponenten und Unstimmigkeiten. Die Kacheln „Nie gesehen“ und „Downloads“ führen auf die neuen Seiten.
- Cover: Titel, die nicht in Jellyfin liegen (z. B. „Überwacht, aber noch ohne Datei“), bekommen ihr Bild jetzt von Radarr bzw. Sonarr (`/api/v3/mediacover/<id>/poster-<höhe>.jpg`). Das gilt auch für den Katalog.
- Handy: Die untere Leiste passt jetzt auch mit fünf Einträgen.

## 0.0.3

- Release-Skript legt nach jedem Release automatisch wieder einen `Unreleased`-Abschnitt an.

## 0.0.2

- Oberfläche komplett neu gestaltet: Kino-Look mit Seitenleiste (auf dem Handy untere Leiste), warmem Projektorlicht, Serifenschrift für Titel und Zahlen, Kennzahlen als Eintrittskarten, Aussteuerungs-Balken, Filmkorn und Filmperforation. Neue Anmeldeseite.
- Einstellungen neu aufgebaut: Seitenwahl mit Symbolen, Konnektoren als Karten mit Dienst-Logo, Statuslicht, Version und Antwortzeit, Schalter statt Häkchen, Benutzer mit Avataren und Rollenwahl, Tokens mit Kopierfunktion, System mit großer Versionsanzeige und Wahl des Update-Modus als Karten.
- Logos von Radarr, Sonarr, Prowlarr, SABnzbd, Seerr und Jellyfin bei den Konnektoren, in der Übersicht (Status im Seitenkopf, Komponenten) und im Katalog (beteiligte Systeme).
- Übersicht neu: Kennzahlen (Filme, Serien, nie gesehen, freier Speicher, Downloads, offene Anfragen), Handlungsbedarf (Komponenten, gesperrte Indexer, Downloads mit Problem, Speicher, Abgleich, Update), laufende Downloads aus Radarr, Sonarr und SABnzbd (bei Serien je Serie mit aufklappbaren Folgen), offene Seerr-Anfragen, Zuwachs je Monat, Genres, Nutzerstatistik sowie Listen „Größte nie gesehene Titel“, „Meist gesehen“, „Zuletzt gesehen“, „Zuletzt hinzugefügt“ und „Überwacht, aber noch ohne Datei“. Die Kacheln verweisen mit passenden Filtern in den Katalog.
- Katalog: Filter lassen sich über die Adresse vorgeben (z. B. `#/katalog?played=never&sort=size&dir=desc`).
- Abgleich: Serien, die Sonarr nicht verwaltet, bekommen ihre Größe aus den Folgendateien in Jellyfin.
- Katalog: Umschalter zwischen Raster und Liste (die Auswahl wird im Browser gemerkt). Die Liste zeigt Cover, Art, Jahr, Genres, Größe, Abrufe, Seerr-Status und die beteiligten Systeme.
- Oberfläche: Pfeil in den Auswahlfeldern sitzt jetzt mit Abstand zum Rand.

## 0.0.1

- Erstes Gerüst (Phase 0 und Beginn Phase 1): Fastify-Server mit SQLite, lokale Anmeldung (Rollen Admin, Verwalter, Betrachter), API-Tokens, Audit-Log.
- Konnektoren für Radarr, Sonarr, Prowlarr, SABnzbd, Seerr und Jellyfin mit Verbindungstest. Zugangsdaten liegen verschlüsselt (AES-256-GCM) in der Datenbank.
- Monitoring-API für Zabbix und Prometheus: `/api/v1/monitor/summary`, `/api/v1/monitor/components`, `/metrics`, `/healthz`.
- Katalog (lesend): Jellyfin, Radarr, Sonarr und Seerr werden zusammengeführt (Suche, Filter, Sortierung, Cover, Abrufe je Nutzer aus den Jellyfin-Nutzerdaten).
- Selbst-Update: Prüfung auf neue GitHub-Releases, Installation über den separaten Updater-Container mit Datenbanksicherung und Zurücksetzen bei Fehlern.
- Oberfläche (React) mit Übersicht, Katalog und Einstellungen.
- Release-Workflow (Version eintragen, Docker-Image nach GHCR, GitHub-Release).
