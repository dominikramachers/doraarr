from pathlib import Path
import re

def sub(path, old, new, count=1):
    p = Path(path)
    s = p.read_text(encoding='utf-8')
    assert s.count(old) == count, f'{path}: {old!r} {s.count(old)}x'
    p.write_text(s.replace(old, new), encoding='utf-8')

CAL = 'apps/server/src/calendar.ts'
UI = 'apps/web/src/pages/Calendar.tsx'
for f in (CAL, UI):
    sub(f, '  seerrStatus: number | null;\n}', '  seerrStatus: number | null;\n  poster: string | null;\n}')
sub(CAL, '        seerrStatus: st,\n', "        seerrStatus: st,\n        poster: typeof x.posterPath === 'string' && x.posterPath.startsWith('/') ? 'https://image.tmdb.org/t/p/original' + x.posterPath : null,\n")
p = Path(CAL)
s, n = re.subn(r'^( +)seerrStatus: null,$', r'\1seerrStatus: null,\n\1poster: null,', p.read_text(encoding='utf-8'), flags=re.M)
assert n == 2, n
p.write_text(s, encoding='utf-8')
sub(UI, '{e.mediaId && (', '{(e.mediaId || e.poster) && (')
sub(UI, "src={'/api/v1/media/' + e.mediaId + '/image?w=80'}", "src={e.mediaId ? '/api/v1/media/' + e.mediaId + '/image?w=80' : '/api/v1/lookup/image?u=' + encodeURIComponent(e.poster ?? '')}")
sub('apps/web/src/pages/Dashboard.tsx', 'Genehmigen und Ablehnen kommt in Phase 3; bis dahin in Seerr.', "<a href='#/anfragen'>Zu den Anfragen</a>")
sub('CHANGELOG.md', '## Unreleased\n', '## Unreleased\n\n- **Kalender**: Kommende Titel aus Seerr zeigen jetzt ihr Cover (über den eigenen Server geladen).\n- **Übersicht**: Veralteter Hinweis bei den offenen Anfragen durch einen Verweis auf „Anfragen“ ersetzt.\n- **README** mit Screenshots aus erfundenen Demo-Daten.\n')
