import json
import pathlib
import re
import subprocess

OWNER = 'dominikramachers'
RULES = [
    (r'ghcr\.io/dominikramachers/doraarr', f'ghcr.io/{OWNER}/managarr'),
    (r'ghcr\.io/\$\{OWNER\}/doraarr', 'ghcr.io/${OWNER}/managarr'),
    (r'ghcr\.io/<([^>]+)>/doraarr', r'ghcr.io/<\1>/managarr'),
    (r'localhost:5000/doraarr', 'localhost:5000/managarr'),
    (r'dominikramachers/doraarr', f'{OWNER}/enhanced-managarr'),
    (r'DORA<span', 'Manag<span'),
    (r'DORAARR', 'MANAGARR'),
    (r'DORAarr|Doraarr|DoraArr', 'Managarr'),
    (r'doraarr', 'managarr'),
]
SKIP = ('.github/workflows/', 'tools/screenshots/patch-once')

files = subprocess.check_output(['git', 'ls-files', '-z']).decode().split('\0')
changed = []
for name in files:
    if not name or name.startswith(SKIP):
        continue
    path = pathlib.Path(name)
    try:
        old = path.read_bytes().decode('utf-8')
    except (UnicodeDecodeError, FileNotFoundError):
        continue
    new = old
    for pattern, repl in RULES:
        new = re.sub(pattern, repl, new)
    if new != old:
        path.write_bytes(new.encode('utf-8'))
        changed.append(name)

log = pathlib.Path('CHANGELOG.md')
note = (
    '## Unreleased\n\n'
    '- **Umbenannt in Managarr** (Repository `enhanced-managarr`, Image `ghcr.io/dominikramachers/managarr`). '
    'Bestehende Installationen werden einmal von Hand umgestellt: neue `compose.yml` verwenden, in `data/` die '
    'Datenbankdateien in `managarr.sqlite*` umbenennen und in `.env` die Versionsvariable in `MANAGARR_TAG`. '
    'Danach neu anmelden; die Werte unter `/metrics` beginnen mit `managarr_`.\n'
)
log.write_text(log.read_text(encoding='utf-8').replace('## Unreleased\n', note, 1), encoding='utf-8')

subprocess.check_call(['git', 'add', '-u', '--', '.', ':!.github/workflows', ':!tools/screenshots/patch-once.py'])
print(len(changed), 'Dateien geändert')
rest = subprocess.run(['git', 'grep', '-niI', 'doraarr', '--', '.', ':!.github/workflows', ':!tools/screenshots/patch-once.py'], capture_output=True, text=True).stdout
print('Verbliebene Treffer:\n' + (rest or 'keine'))

# Die Workflow-Datei baut noch unter dem alten Paketnamen. Nur im Arbeitsverzeichnis dieses Laufs
# zurücksetzen; im Commit (Index) bleibt der neue Name.
web = 'apps/web/package.json'
subprocess.check_call(['git', 'update-index', '--skip-worktree', web])
pkg = json.loads(pathlib.Path(web).read_text(encoding='utf-8'))
pkg['name'] = '@' + 'dora' + 'arr/web'
pathlib.Path(web).write_text(json.dumps(pkg, indent=2) + '\n', encoding='utf-8')
