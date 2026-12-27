# Phase 4: Anmeldung über Jellyfin und Microsoft Entra

Beide Wege sind ab Werk **aus**. Sie lassen sich nur in den Einstellungen (Reiter „Anmeldung“) einrichten und erst einschalten, wenn ein Test gelungen ist. Die lokale Anmeldung mit Benutzername und Passwort bleibt immer bestehen (Notzugang) und lässt sich nicht abschalten.

## Ablauf im Assistenten

**Jellyfin**
1. Verbindung prüfen (nutzt den Jellyfin-Konnektor, die Benutzerliste kommt per `GET /Users`).
2. Festlegen, wer hinein darf: Jellyfin-Benutzer einzeln **freigeben** (mit Rolle). Optional werden Jellyfin-Administratoren automatisch als Admin zugelassen.
3. Testen: Zugangsdaten eines Jellyfin-Benutzers eingeben. Geprüft wird mit `POST /Users/AuthenticateByName`, danach wird die Jellyfin-Sitzung sofort mit `POST /Sessions/Logout` beendet. Es wird nichts gespeichert und niemand angemeldet.
4. Einschalten.

**Microsoft Entra** (OpenID Connect, Authorization-Code-Ablauf mit PKCE und Client-Geheimnis)
1. App-Registrierung in Entra anlegen (Einzelmandant, Plattform **Web**, Umleitungs-URI `https://<adresse>/api/v1/auth/microsoft/callback`).
2. Verzeichnis-ID, Anwendungs-ID und Geheimnis (Wert) eintragen. Das Geheimnis liegt verschlüsselt (AES-256-GCM) in den Einstellungen und wird nie wieder ausgegeben.
3. Festlegen, wer hinein darf: nur freigegebene Konten (Eingabe der Anmeldeadresse/UPN) oder alle Konten des Verzeichnisses (neue Konten werden als Verwalter oder Betrachter angelegt, nie als Admin; Einschränkung dann in Entra über „Zuweisung erforderlich“).
4. Probe-Anmeldung: Der Admin meldet sich über Microsoft an und kommt zurück in die Einstellungen. Das prüft Geheimnis, Umleitungs-URI und Verzeichnis. Es entsteht keine Sitzung und kein Konto.
5. Einschalten.

## Einschalten nur nach Test
- Jellyfin: `sso.jf.tested` hält die Adresse des Jellyfin-Konnektors, mit der der Test gelang. Ändert sich die Adresse, gilt der Test nicht mehr.
- Microsoft: `sso.ms.tested` hält einen Fingerabdruck aus Verzeichnis-ID, Client-ID, verschlüsseltem Geheimnis und Adresse. Ändert sich eines davon, gilt der Test nicht mehr und die Anmeldung ist wieder aus.
- `PUT /api/v1/auth/sso/<anbieter>` mit `enabled: true` liefert 400, solange der Test fehlt. Auch `GET /auth/providers` meldet einen Anbieter nur, wenn er getestet **und** eingeschaltet ist.

## Routen
| Route | Berechtigung | Zweck |
|---|---|---|
| `GET /api/v1/auth/providers` | public | `{local, jellyfin, microsoft}` für die Anmeldeseite |
| `POST /api/v1/auth/login` | public | Body `{username, password, provider?: "jellyfin"}` |
| `GET /api/v1/auth/microsoft/start` | public | Weiterleitung zu Microsoft; `?mode=test` nur für Admins |
| `GET /api/v1/auth/microsoft/callback` | public | Rückkehr von Microsoft |
| `GET /api/v1/auth/sso` | admin | Zustand beider Anbieter und Liste der Freigaben |
| `GET /api/v1/auth/sso/jellyfin/users` | admin | Jellyfin-Benutzer mit Freigabestatus |
| `PUT /api/v1/auth/sso/jellyfin` | admin | `{enabled?, autoAdmins?}` |
| `POST /api/v1/auth/sso/jellyfin/test` | admin | `{username, password}` |
| `PUT /api/v1/auth/sso/microsoft` | admin | `{tenantId?, clientId?, clientSecret?, publicUrl?, mode?, defaultRole?, enabled?}` |
| `POST /api/v1/auth/sso/release` | admin | `{provider, role, jellyfinId \| upn}` |
| `DELETE /api/v1/auth/sso/release/:id` | admin | Freigabe entfernen (löscht das Managarr-Konto) |

## Datenmodell
Keine neue Migration. Freigaben liegen in `identities` (`provider`, `subject` → Benutzer), das Konto in `users` ohne Passwort-Hash (lokale Anmeldung damit unmöglich).
- `jellyfin`: Subject = Jellyfin-Benutzer-ID (32 Zeichen, ohne Bindestriche, klein).
- `microsoft`: Subject = `<tid>:<oid>` (beides klein).
- `microsoft-pending`: Vorab-Freigabe per Anmeldeadresse (klein). Beim ersten Login wird sie in `microsoft` umgewandelt. Danach zählt nur noch die `oid`, nicht mehr die Adresse.
- Einstellungen in `settings`: `sso.jf.*` und `sso.ms.*`.

## Sicherheit
- Das ID-Token wird **mit Signatur** geprüft (RS256, Schlüssel von `https://login.microsoftonline.com/<tenant>/discovery/v2.0/keys`, eine Stunde im Speicher) sowie Aussteller, Verzeichnis (`tid`), Zielgruppe (`aud`), Gültigkeit und `nonce` (`apps/server/src/jwt.ts`, Test in `test/jwt.test.ts`). Es wird nur ein einzelner Mandant (GUID) unterstützt, kein `common`.
- `state` und `nonce` sind einmalig und zehn Minuten gültig, der `state` ist zusätzlich an ein kurzlebiges Cookie (`managarr_oidc`, httpOnly) gebunden. PKCE (S256) ist aktiv.
- Die Sitzung nach Microsoft-Login hat `SameSite=Lax` (nicht `Strict`), weil der Browser von `login.microsoftonline.com` zurückkommt und Strict-Cookies dabei nicht mitgeschickt würden. Schreibende Aufrufe schützt weiter der Header `X-Managarr`.
- Jellyfin-Anmeldung: Fehlversuche je IP und Benutzername werden wie bei der lokalen Anmeldung gesperrt (5 Versuche, 15 Minuten).
- Zuordnung nie über den Namen, immer über Jellyfin-ID bzw. `oid`.
- Freigaben entfernen löscht das Konto; der letzte aktive Admin bleibt geschützt.

## Noch nicht mit Echtdaten getestet
- Jellyfin: `AuthenticateByName` und `Sessions/Logout` gegen den echten Server, Format der Benutzer-ID (mit oder ohne Bindestriche, der Code nimmt beides).
- Entra: kompletter Durchlauf mit echter App-Registrierung (Umleitung, Token-Tausch, Signaturprüfung gegen echte Schlüssel).
