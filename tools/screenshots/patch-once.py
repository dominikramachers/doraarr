from pathlib import Path

p = Path('apps/web/src/pages/Dashboard.tsx')
s = p.read_text(encoding='utf-8')
old = 'Download(s) nach 3 Versuchen aufgegeben.'
assert s.count(old) == 1, 'Stelle nicht gefunden'
p.write_text(s.replace(old, 'Download(s) nach zu vielen Fehlversuchen aufgegeben.'), encoding='utf-8')
