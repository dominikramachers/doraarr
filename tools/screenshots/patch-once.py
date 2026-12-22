import pathlib

def sub(path, old, new):
    p = pathlib.Path(path)
    s = p.read_text(encoding='utf-8')
    assert s.count(old) == 1, (path, old, s.count(old))
    p.write_text(s.replace(old, new), encoding='utf-8')

U = 'apps/server/src/updater.ts'
sub(U, r'''  sabnzbd: 'lscr.io/linuxserver/sabnzbd',
};
''', r'''  sabnzbd: 'lscr.io/linuxserver/sabnzbd',
  seerr: 'ghcr.io/seerr-team/seerr',
};

/** Dienste ohne eigene Sicherungsfunktion: Datenbank und Einstellungen bei gestopptem Container wegpacken. */
const DATA_BACKUP: Record<string, { dir: string; save: string; restore: string }> = {
  seerr: {
    dir: '/app/config',
    save: 'set -e; mkdir -p backups; [ ! -f backups/pre-update.tar.gz ] || mv -f backups/pre-update.tar.gz backups/pre-update.prev.tar.gz; tar czf backups/pre-update.tar.gz db settings.json',
    restore: 'set -e; tar tzf backups/pre-update.tar.gz >/dev/null; rm -rf db; tar xzf backups/pre-update.tar.gz',
  },
};
''')

sub(U, r'''async function runUpdate(''', r'''/** Ein Befehl in einem Wegwerf-Container aus dem alten Image, mit denselben Datenordnern und ohne Netz. */
async function runOnData(name: string, info: any, dir: string, script: string): Promise<void> {
  const tmp = `${name}-backup`;
  await docker('DELETE', `/containers/${tmp}?force=true`);
  const cr = await docker('POST', `/containers/create?name=${tmp}`, {
    Image: info.Image,
    User: info.Config.User,
    WorkingDir: dir,
    Entrypoint: ['sh', '-c'],
    Cmd: [script],
    Healthcheck: { Test: ['NONE'] },
    HostConfig: { VolumesFrom: [info.Id], NetworkMode: 'none', CapDrop: ['ALL'] },
  });
  if (cr.status !== 201) throw new Error(`Hilfscontainer: HTTP ${cr.status} ${cr.text.slice(0, 200)}`);
  try {
    const st = await docker('POST', `/containers/${tmp}/start`);
    if (st.status >= 300) throw new Error(`Hilfscontainer: Start HTTP ${st.status}`);
    const w = await docker('POST', `/containers/${tmp}/wait`, undefined, 300_000);
    const code = w.status === 200 ? JSON.parse(w.text).StatusCode : null;
    if (code !== 0) throw new Error(`Hilfscontainer endete mit ${code}`);
  } finally {
    await docker('DELETE', `/containers/${tmp}?force=true`);
  }
}

async function runUpdate(''')

sub(U, r'''  let newCreated = false;
''', r'''  let newCreated = false;
  // gesetzt, sobald eine Sicherung zum Zurückspielen vorliegt
  let restore: (() => Promise<void>) | null = null;
''')

sub(U, r'''    oldRenamed = true;
''', r'''    oldRenamed = true;

    const data = DATA_BACKUP[NAME];
    if (data) {
      log('Sichere Datenbank und Einstellungen');
      await runOnData(NAME, info, data.dir, data.save);
      restore = () => runOnData(NAME, info, data.dir, data.restore);
    }
''')

sub(U, r'''        if (newCreated) await docker('DELETE', `/containers/${NAME}?force=true`);
''', r'''        if (newCreated) await docker('DELETE', `/containers/${NAME}?force=true`);
        let note = '';
        // Die neue Version kann die Datenbank schon umgebaut haben
        if (newCreated && restore) {
          try {
            await restore();
            log('Sicherung zurückgespielt');
          } catch (e3) {
            note = ' (Sicherung in backups/pre-update.tar.gz nicht zurückgespielt)';
            log(`Zurückspielen fehlgeschlagen: ${e3 instanceof Error ? e3.message : String(e3)}`);
          }
        }
''')
sub(U, r'''        state.message = `Zurückgesetzt: ${msg}`;''', r'''        state.message = `Zurückgesetzt: ${msg}${note}`;''')

S = 'apps/server/src/services.ts'
sub(S, "'prowlarr', 'sabnzbd'] as const;", "'prowlarr', 'sabnzbd', 'seerr'] as const;")
sub(S, "if (r.status === 404) throw", "if (r.status === 404 || (r.status === 400 && path === '/service')) throw")
sub(S, r'''async function backupService(id: Installable): Promise<void> {
''', r'''async function backupService(id: Installable): Promise<void> {
  // Seerr hat keine Sicherungsfunktion: das übernimmt der Updater bei gestopptem Container
  if (id === 'seerr') return;
''')

W = 'apps/web/src/pages/ServiceUpdate.tsx'
sub(W, "'prowlarr', 'sabnzbd'];", "'prowlarr', 'sabnzbd', 'seerr'];")
sub(W, 'laufende Downloads setzen danach fort.', "${id === 'seerr' ? 'Anfragen sind so lange nicht möglich.' : 'Laufende Downloads setzen danach fort.'}")

sub('CHANGELOG.md', '## Unreleased\n', '## Unreleased\n\n- **Updates**: Auch Seerr im Docker-Container lässt sich über „Jetzt aktualisieren“ installieren. Vorher werden Datenbank und Einstellungen gesichert, bei einem Fehlschlag zurückgespielt. Voraussetzungen: Image-Tag `latest` (kein fester Versions-Tag) und der Updater-Container einmal neu erstellt.\n')
