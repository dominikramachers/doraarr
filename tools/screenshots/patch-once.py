import pathlib
import subprocess


def patch(path, old, new):
    p = pathlib.Path(path)
    s = p.read_text(encoding='utf-8')
    assert s.count(old) == 1, f'{path}: {old!r}'
    p.write_text(s.replace(old, new), encoding='utf-8')


guard = "    if (p.kind !== 'user') return reply.code(400).send({ error: 'Nur für angemeldete Benutzer' });\n"
m = 'apps/server/src/routes/mfa.ts'
patch(
    m,
    "  app.get('/api/v1/auth/mfa', read, async (req) => ({ ...status(req.principal!.id), requireAdmins: requireAdmins() }));\n",
    "  app.get('/api/v1/auth/mfa', read, async (req, reply) => {\n    const p = req.principal!;\n" + guard + "    return { ...status(p.id), requireAdmins: requireAdmins() };\n  });\n",
)
patch(
    m,
    "    const p = req.principal!;\n    const codes = confirmSetup(",
    "    const p = req.principal!;\n" + guard + "    const codes = confirmSetup(",
)
patch('CHANGELOG.md', '## Unreleased\n\n', '## Unreleased\n\n- **Sicherheit**: Die MFA-Endpunkte für Stand und Bestätigung nehmen keine API-Tokens mehr an, nur angemeldete Benutzer.\n')
patch('docs/API.md', '| read | MFA-Stand |', '| read | MFA-Stand, nur Benutzer (kein Token) |')
patch('docs/API.md', 'MFA einrichten, bestätigen, abschalten |', 'MFA einrichten, bestätigen, abschalten, nur Benutzer (kein Token) |')
# docs/API.md nimmt der Workflow nicht selbst mit
subprocess.run(['git', 'add', 'docs/API.md'], check=True)
