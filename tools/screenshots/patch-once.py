def sub(path, old, new):
    s = open(path, encoding='utf-8').read()
    assert s.count(old) == 1, (path, old)
    open(path, 'w', encoding='utf-8').write(s.replace(old, new))

m = 'apps/server/src/monitor.ts'
sub(m, "import { getUpdateInfo } from './update.js';", "import { getUpdateInfo } from './update.js';\nimport { serviceUpdate } from './service-updates.js';")
sub(m, "const components = comps.map((c) => ({ ...c, state: state(c) }));", "const components = await Promise.all(\n    comps.map(async (c) => ({ ...c, state: state(c), update: c.ok ? await serviceUpdate(c.id, c.version) : null })),\n  );")

sub('apps/server/src/connectors/index.ts', "  for (const h of list as Array<{ type?: string; source?: string; message?: string }>) {\n", "  for (const h of list as Array<{ type?: string; source?: string; message?: string }>) {\n    // Ein verfügbares Update ist keine Störung; es wird als Update gemeldet (service-updates.ts)\n    if (h.source === 'UpdateCheck') {\n      s.messages.push(`${h.source}: ${h.message ?? ''}`.slice(0, 300));\n      continue;\n    }\n")

sub('apps/web/src/ui.tsx', "  check: 'M5 12.5l4.5 4.5L19 7.5',", "  check: 'M5 12.5l4.5 4.5L19 7.5',\n  broom: 'M20 4l-7.5 7.5 M9.5 9.5l5 5 M9.5 9.5C8 11 6 11.5 3.5 11.5c.5 4.5 4.5 8.5 9 9 0-2.5.5-4.5 2-6 M6.5 15l2.5-2.5 M9.5 18l2-2',")
sub('apps/web/src/App.tsx', "['hygiene', 'Hygiene', 'check'],", "['hygiene', 'Hygiene', 'broom'],")

c = 'apps/web/src/pages/settings.css'
sub(c, ".person { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 16px;", ".person { display: flex; flex-wrap: wrap; gap: 12px 16px;")
sub(c, ".pinfo { display: flex; flex-direction: column; min-width: 0; gap: 2px; }", ".person > .av, .keyic { flex: none; }\n.pinfo { display: flex; flex: 1 1 240px; flex-direction: column; min-width: 0; gap: 2px; overflow-wrap: anywhere; }")
sub(c, ".pact { display: flex;", ".pact { margin-left: auto; display: flex;")
sub(c, "  .person { grid-template-columns: auto 1fr; }\n  .pact { grid-column: 1 / -1; justify-content: flex-start; }\n", "  .pact { width: 100%; margin-left: 0; justify-content: flex-start; }\n")

sub('CHANGELOG.md', '## Unreleased\n', '## Unreleased\n\n- **Updates der Dienste**: Die Monitoring-API meldet je Dienst, ob es eine neuere Version gibt (`components[].update`). Der Update-Hinweis von Radarr, Sonarr und Prowlarr zählt nicht mehr als Warnung.\n- **Hygiene** hat ein Besen-Symbol.\n- **Benutzerliste**: Lange Namen und die Rollenknöpfe überlappen nicht mehr.\n')
