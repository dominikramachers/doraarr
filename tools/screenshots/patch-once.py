p = 'apps/web/src/pages/settings.css'
s = open(p, encoding='utf-8').read()
old = '.person.dis { opacity: 0.55; }'
assert s.count(old) == 1
open(p, 'w', encoding='utf-8').write(s.replace(old, '.person .pact button { padding: 7px 11px; font-size: 12.5px; }\n' + old))
