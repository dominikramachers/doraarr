import pathlib


def patch(path, old, new):
    p = pathlib.Path(path)
    s = p.read_text(encoding='utf-8')
    assert s.count(old) >= 1, (path, old)
    p.write_text(s.replace(old, new, 1), encoding='utf-8')


patch('apps/web/index.html', "href='/apple-touch-icon.png'", "href='/apple-touch-icon.png?v=2'")

patch('apps/server/src/index.ts', "    app.setNotFoundHandler(async (req, reply) => {\n", """    // iOS und ältere Browser fragen diese Adressen auch ohne Verweis ab
    for (const name of ['-precomposed', '-120x120', '-120x120-precomposed']) {
      app.get(`/apple-touch-icon${name}.png`, (_req, reply) => reply.sendFile('apple-touch-icon.png'));
    }
    app.get('/favicon.ico', (_req, reply) => reply.sendFile('favicon-32.png'));
    app.setNotFoundHandler(async (req, reply) => {
      // Fehlende Bilder nie mit der Startseite beantworten
      if (/\\.(png|ico|svg|jpg|webp)(\\?|$)/.test(req.url)) return reply.code(404).send({ error: 'Nicht gefunden' });
""")

patch('CHANGELOG.md', '## Unreleased\n', '## Unreleased\n\n- **App-Symbol iPhone**: Das Manifest enthält nur noch PNG-Symbole, weitere von iOS abgefragte Adressen liefern das Bild statt der Startseite.\n')

pathlib.Path(__file__).unlink()
