# Workflow-Dateien

Die drei Dateien in diesem Ordner gehören nach `.github/workflows/`. Sie liegen hier, weil der Zugang, mit dem das Repository angelegt wurde, keine Workflow-Dateien schreiben darf (GitHub verlangt dafür einen eigenen Berechtigungsbereich).

| Datei | Zweck |
|---|---|
| `ci.yml` | bei jedem Push: Typen prüfen, Tests, Build, Docker-Image baut |
| `release.yml` | von Hand starten: Version eintragen, Image nach GHCR, GitHub-Release (nach dem Muster der anderen Repos) |
| `lockfile.yml` | von Hand starten: `package-lock.json` erzeugen |

## Verschieben

Auf GitHub: je Datei öffnen → Stift (*Edit*) → Dateiname auf `.github/workflows/<name>.yml` ändern → *Commit*. Oder lokal:

```bash
git mv deploy/workflows/*.yml .github/workflows/   # Ordner vorher anlegen
git rm deploy/workflows/README.md
git commit -m "Workflows nach .github/workflows" && git push
```

Danach diesen Ordner löschen. Das Secret `RELEASE_TOKEN` wird gebraucht (siehe [docs/UPDATE.md](../../docs/UPDATE.md)).
