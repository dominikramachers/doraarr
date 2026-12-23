import pathlib, re

p = pathlib.Path('tools/screenshots/shoot.mjs')
s = p.read_text()
s, n = re.subn(r"  if \(width < 500\) \{\n    const html = await page\.evaluate.*?writeFileSync\('tools/screenshots/tmp-import\.html', html\);\n  \}\n", '', s, flags=re.S)
assert n == 1, n
s = s.replace("import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';", "import { mkdirSync, readFileSync } from 'node:fs';")
p.write_text(s)
pathlib.Path('tools/screenshots/tmp-import.html').unlink()
