# Selbst-Update

## Ablauf

1. Managarr fragt alle 30 Minuten `https://api.github.com/repos/dominikramachers/enhanced-managarr/releases/latest` ab (ohne Anmeldung) und vergleicht mit der eigenen Version. Entwicklungsstände (`-dev`) prüfen zwar, aktualisieren sich aber nie.
2. Ist eine neuere Version da, steht ein Hinweis in der Übersicht und unter **Einstellungen → System** (mit den Notizen aus dem Changelog).
3. **Update installieren** (oder der Modus *Automatisch*, nachts zwischen 3 und 5 Uhr):
   1. Managarr sichert die Datenbank (`/data/backups/vor-update-…`, die letzten 10 bleiben).
   2. Managarr bittet den Updater (`127.0.0.1:8421`, Token) um das Update auf genau diese Version.
   3. Der Updater lädt `ghcr.io/dominikramachers/managarr:<Version>`, stoppt den alten Container, benennt ihn in `managarr-old` um, legt den neuen mit derselben Konfiguration an und startet ihn.
   4. Er wartet bis zu zwei Minuten auf „gesund“ (Healthcheck). Dann wird der alte Container entfernt.
   5. Wird der neue Container nicht gesund oder startet nicht, wird er entfernt und **der alte Container startet wieder**. Der Zustand (`ok`, `failed`, `rolled_back`) steht unter *Updater* in den Einstellungen.
4. Die Oberfläche lädt sich nach dem Neustart selbst neu.
5. Danach erneuert sich der Updater: Er startet aus dem neuen Image den Hilfscontainer `managarr-updater-helper` (ohne Netz, nur mit dem Docker-Socket). Dieser ersetzt `managarr-updater` auf demselben Weg wie oben. Wird der neue Updater nicht gesund, läuft der alte wieder, und der Hilfscontainer bleibt für die Fehlersuche liegen (`docker logs managarr-updater-helper`). Sonst wird er entfernt.

Die Konfiguration (Umgebung, Volumes, Netz, Healthcheck) wird vom alten Container übernommen. Einstellungen, die nur aus dem alten Image stammen (z. B. eingebaute Umgebungsvariablen, Startbefehl), werden nicht mitgenommen, damit das neue Image seine eigenen Vorgaben nutzt.

## Updates der angebundenen Dienste

Denselben Weg nutzt **Jetzt aktualisieren** für die Container `radarr`, `sonarr`, `prowlarr`, `sabnzbd` und `seerr`, mit dem Image-Tag aus ihrer Konfiguration. Radarr, Sonarr, Prowlarr und SABnzbd legen vorher selbst eine Sicherung an. Bei Seerr packt der Updater bei gestopptem Container Datenbank und Einstellungen nach `backups/pre-update.tar.gz` im Konfigurationsordner und spielt sie zurück, wenn die neue Version nicht startet. Bei den anderen Diensten wird nur der alte Container wieder gestartet.

## Getestet

Am 20.12.2026 mit einer lokalen Test-Registry und zwei Test-Images (1.0.0 und 1.0.1): Update von 1.0.0 auf 1.0.1 (die Versionsanzeige von `/healthz` wechselte), ein nicht vorhandener Tag bricht mit Fehler ab, ohne den laufenden Container anzufassen, und ein absichtlich kaputtes Image führt zum Zurücksetzen auf den alten Container. Das Selbst-Update mit Images aus GHCR funktioniert im Betrieb. Noch nicht getestet: der Automatik-Modus in der Nachtzeit und die Updates der angebundenen Dienste.

Die Erneuerung des Updaters samt Zurücksetzen prüft `tools/updater-test.py` mit einer lokalen Registry und `deploy/compose.example.yml` (zuletzt am 23.12.2026 bestanden).

## Sicherheit

Der Docker-Socket ist praktisch Root-Zugriff auf den Server. Deshalb:

- Er ist nur im **Updater-Container** eingehängt, nie im Hauptcontainer.
- Der Updater hört nur auf `127.0.0.1` und verlangt `UPDATER_TOKEN` (mindestens 16 Zeichen, Vergleich in konstanter Zeit).
- Er fasst nur den Container `CONTAINER_NAME` (Standard `managarr`) mit Images aus `ALLOWED_IMAGE` (Standard `ghcr.io/dominikramachers/managarr`) und die fünf Dienste oben mit ihrem jeweils fest hinterlegten Image an, dazu nach einem Update sich selbst. Tags müssen dem Muster `[A-Za-z0-9_][A-Za-z0-9_.-]*` entsprechen.
- Er läuft ohne Zusatzrechte (`cap_drop: ALL`, `no-new-privileges`, nur lesbares Dateisystem), aber in der Gruppe `docker`.
- Wer das nicht möchte, entfernt den Dienst `managarr-updater` aus der `compose.yml` und aktualisiert von Hand.

## Von Hand aktualisieren

```bash
cd /opt/managarr
docker compose pull
docker compose up -d
```

Der Updater selbst wird dabei mit erneuert. Ein Updater bis Version 0.0.18 kann sich noch nicht selbst tauschen: einmalig `docker compose pull managarr-updater && docker compose up -d managarr-updater` ausführen.

## Feste Version

Mit `MANAGARR_TAG=0.1.0` in der `.env` bleibt Compose bei dieser Version. Ein Update über die Oberfläche setzt den Container trotzdem auf die neue Version. Beim nächsten `docker compose up -d` gilt wieder der Tag aus der `.env`.

## Erste Veröffentlichung (einmalig)

1. Die Workflow-Dateien aus `deploy/workflows/` nach `.github/workflows/` verschieben (siehe dort).
2. In den Repository-Einstellungen das Secret **`RELEASE_TOKEN`** anlegen (Token des Besitzers mit Schreibrecht auf den Inhalt, wie in den anderen Repos).
3. Optional: Actions → **Lockfile** → Run workflow. Das legt `package-lock.json` an, danach nutzen CI und Docker-Build `npm ci`.
4. Actions → **Release** → Run workflow, Version z. B. `0.1.0`.
5. Nach dem ersten Image auf GitHub unter *Packages → managarr → Package settings* die Sichtbarkeit auf **Public** stellen, sonst kann der Server das Image ohne Anmeldung nicht laden. (Das lässt sich nicht per Workflow einstellen.)
