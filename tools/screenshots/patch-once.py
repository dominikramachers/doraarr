import pathlib

p = pathlib.Path('CHANGELOG.md')
s = p.read_text(encoding='utf-8')
old = '## Unreleased\n'
assert s.count(old) == 1
new = old + '\n- **Aufräumen**: „Nicht gesehen seit“ (auch in „Beendete Serien“ und „Serien, lange nicht gesehen“) zeigt nie abgespielte Titel erst, wenn sie mindestens so lange im Bestand sind.\n'
p.write_text(s.replace(old, new), encoding='utf-8')
