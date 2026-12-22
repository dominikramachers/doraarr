from pathlib import Path

def sub(path, old, new):
    p = Path(path)
    s = p.read_text(encoding='utf-8')
    assert s.count(old) == 1, (path, old, s.count(old))
    p.write_text(s.replace(old, new), encoding='utf-8')

css = 'apps/web/src/styles.css'
sub(css, '.viewtoggle button:last-child { border-radius: 0 6px 6px 0; border-left: 0; }', '.viewtoggle button:last-child { border-radius: 0 6px 6px 0; }\n.viewtoggle button + button { margin-left: -1px; }')
sub(css, '.viewtoggle button.active { background', '.viewtoggle button.active { position: relative; z-index: 1; background')
sub(css, '.viewtoggle button.active + button { border-left: 0; }\n', '')
sub('CHANGELOG.md', '## Unreleased\n\n', '## Unreleased\n\n- **Umschalter** (z. B. „Befunde / Aufräumen“): Der aktive rechte Knopf hat jetzt auch links den gelben Rahmen.\n')
