from pathlib import Path


def sub(path, old, new):
    p = Path(path)
    s = p.read_text(encoding='utf-8')
    assert s.count(old) == 1, (path, old, s.count(old))
    p.write_text(s.replace(old, new), encoding='utf-8')


def append(path, text):
    p = Path(path)
    p.write_text(p.read_text(encoding='utf-8') + text, encoding='utf-8')


append('apps/server/src/downloads-util.ts', '''
export type LiveState = 'active' | 'waiting' | 'paused';

/**
 * Was SABnzbd mit jedem Eintrag der Warteschlange gerade tut. Es meldet auch Wartende als „Downloading“,
 * geladen wird aber der Reihe nach: nur der erste, der nicht angehalten ist.
 */
export function liveStates(slots: Array<{ status?: unknown; priority?: unknown }>, allPaused: boolean): LiveState[] {
  let busy = false;
  return slots.map((s) => {
    if (s.status === 'Paused' || (allPaused && s.priority !== 'Force')) return 'paused';
    if (busy || (s.status !== 'Downloading' && s.status !== 'Fetching')) return 'waiting';
    busy = true;
    return 'active';
  });
}
''')

sab = 'apps/server/src/sab.ts'
sub(sab, "import { dlSettings, saveDlSettings } from './dlsettings.js';\n", "import { dlSettings, saveDlSettings } from './dlsettings.js';\nimport { liveStates } from './downloads-util.js';\n")
sub(sab, '''  const q = await queue();
  return {
    paused: !!q.paused,''', '''  const q = await queue();
  const slots = (q.slots ?? []) as any[];
  const live = liveStates(slots, !!q.paused);
  return {
    paused: !!q.paused,''')
sub(sab, "order: ((q.slots ?? []) as any[]).map((s) => String(s.nzo_id)),", "order: slots.map((s) => String(s.nzo_id)),")
sub(sab, "jobs: ((q.slots ?? []) as any[]).map((s) => ({", "jobs: slots.map((s, i) => ({ live: live[i],")

ui = 'apps/web/src/pages/QueuePanel.tsx'
sub(ui, '''  paused: boolean;
  labels: string[];
}''', '''  paused: boolean;
  labels: string[];
  /** Vom Server aus der Reihenfolge abgeleitet */
  live: 'active' | 'waiting' | 'paused';
}''')
sub(ui, '''  return 'pausiert' + (why ? ' (' + why + ')' : '');
};
''', '''  return 'pausiert' + (why ? ' (' + why + ')' : '');
};
const jobText = (j: SabJob): string => (j.paused ? pausedText(j) : j.live === 'active' ? 'lädt' : j.live === 'paused' ? 'pausiert' : 'wartet');
''')
sub(ui, "queued: 'in der Schlange',", "queued: 'wartet',")
sub(ui, "jobById.get(d.downloadId)?.paused === true;", "jobById.get(d.downloadId)?.live === 'paused';")
sub(ui, "return j?.paused ? pausedText(j) : stateText(d);", "return j ? jobText(j) : stateText(d);")
sub(ui, "{j?.paused ? pausedText(j) : x.status}", "{j ? jobText(j) : x.status}")
sub(ui, "x.timeLeft && !j?.paused ?", "x.timeLeft && j?.live !== 'paused' ?")

test = 'apps/server/test/downloads.test.ts'
sub(test, "import { byMedia, failuresSince, finished, type Ev }", "import { byMedia, failuresSince, finished, liveStates, type Ev }")
append(test, '''
describe('Status in SABnzbd', () => {
  const slots = [{ status: 'Paused' }, { status: 'Downloading' }, { status: 'Downloading' }, { status: 'Queued' }];

  it('lädt nur beim ersten nicht angehaltenen Eintrag, der Rest wartet', () => {
    expect(liveStates(slots, false)).toEqual(['paused', 'active', 'waiting', 'waiting']);
  });

  it('zeigt bei pausierter Warteschlange alles als pausiert, außer erzwungene Downloads', () => {
    expect(liveStates(slots, true)).toEqual(['paused', 'paused', 'paused', 'paused']);
    expect(liveStates([{ status: 'Downloading' }, { status: 'Downloading', priority: 'Force' }], true)).toEqual(['paused', 'active']);
  });
});
''')

sub('CHANGELOG.md', '## Unreleased\n\n', '## Unreleased\n\n- **Downloads**: In der Warteschlange steht „lädt“ nur noch beim Download, der gerade geladen wird; die anderen zeigen „wartet“, bei angehaltener Warteschlange „pausiert“.\n')
