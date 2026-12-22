# Einmalig: PNG-Symbole aus favicon.svg rendern (Chromium) und Changelog ergänzen.
import pathlib, subprocess

js = r"""
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
const svg = readFileSync('apps/web/public/favicon.svg', 'utf8');
// iOS rundet selbst ab und füllt Transparenz schwarz: dafür ohne abgerundete Ecken
const square = svg.replace("rx='56'", "rx='0'");
const browser = await chromium.launch();
const page = await browser.newPage();
for (const [name, size, source] of [['favicon-32.png', 32, svg], ['apple-touch-icon.png', 180, square], ['icon-192.png', 192, square], ['icon-512.png', 512, square]]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${source}`);
  await page.screenshot({ path: `apps/web/public/${name}`, omitBackground: true });
}
await browser.close();
"""
subprocess.run('npm i --no-save playwright@1 && npx playwright install --with-deps chromium', shell=True, check=True)
subprocess.run(['node', '--input-type=module', '-e', js], check=True)

log = pathlib.Path('CHANGELOG.md')
text = log.read_text(encoding='utf-8')
head = '## Unreleased\n\n'
assert head in text
line = '- **App-Symbol**: „Zum Home-Bildschirm“ auf dem iPhone zeigt jetzt das DORAarr-Symbol (PNG-Symbole, auch für Android und ältere Browser).\n'
log.write_text(text.replace(head, head + line, 1), encoding='utf-8')
