import pathlib
import subprocess

for path, old, new in (
    ('README.md', '(Version 0.0.19 oder älter)', '(Version 0.0.18 oder älter)'),
    ('docs/UPDATE.md', 'Ein Updater bis Version 0.0.19 kann', 'Ein Updater bis Version 0.0.18 kann'),
):
    p = pathlib.Path(path)
    s = p.read_text()
    assert s.count(old) == 1, path
    p.write_text(s.replace(old, new))
subprocess.run('git add README.md docs/UPDATE.md', shell=True, check=True)
