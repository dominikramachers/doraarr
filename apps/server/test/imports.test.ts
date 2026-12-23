import { describe, expect, it } from 'vitest';
import { blockReason, isStuck, onlyIdMessage } from '../src/imports-util.js';

const ID = 'Found matching series via grab history, but release was matched to series by ID. Automatic import is not possible. See the FAQ for details.';
const rec = (messages: string[], extra: Record<string, unknown> = {}) => ({ status: 'completed', trackedDownloadState: 'importBlocked', trackedDownloadStatus: 'warning', statusMessages: [{ title: 'Release', messages }], ...extra });
const file = (extra: Partial<{ targetIds: number[]; existing: boolean; rejections: string[] }> = {}) => ({ targetIds: [1], existing: false, rejections: [], ...extra });
const ok = { idOnly: true, expected: [1, 2], files: [file()] };

describe('Hängende Importe', () => {
  it('erkennt nur fertig geladene, blockierte Downloads', () => {
    expect(isStuck(rec([ID]))).toBe(true);
    expect(isStuck(rec([ID], { status: 'downloading' }))).toBe(false);
    expect(isStuck(rec([], { trackedDownloadState: 'importPending', trackedDownloadStatus: 'ok' }))).toBe(false);
    expect(isStuck(rec(['Fehler'], { trackedDownloadState: 'importPending' }))).toBe(true);
  });

  it('erkennt die ID-Meldung von Sonarr und Radarr nur, wenn sie allein steht', () => {
    expect(onlyIdMessage([rec([ID])])).toBe(true);
    expect(onlyIdMessage([rec(['Found matching movie via grab history, but release was matched to movie by ID. Manual Import required.'])])).toBe(true);
    expect(onlyIdMessage([rec([ID, 'Sample'])])).toBe(false);
    expect(onlyIdMessage([rec([])])).toBe(false);
  });

  it('importiert automatisch nur, wenn alle Bedingungen erfüllt sind', () => {
    expect(blockReason(ok)).toBeNull();
    expect(blockReason({ ...ok, files: [file(), file({ targetIds: [2] })] })).toBeNull();
    expect(blockReason({ ...ok, idOnly: false })).toContain('andere Meldung');
    expect(blockReason({ ...ok, expected: [] })).toContain('Verlauf');
    expect(blockReason({ ...ok, files: [] })).toContain('keine Datei');
    expect(blockReason({ ...ok, files: [file({ rejections: ['Sample'] })] })).toContain('Ablehnungsgrund');
    expect(blockReason({ ...ok, files: [file({ targetIds: [] })] })).toContain('nicht erkannt');
    expect(blockReason({ ...ok, files: [file({ targetIds: [9] })] })).toContain('anderes');
    expect(blockReason({ ...ok, files: [file(), file()] })).toContain('mehrere Dateien');
    expect(blockReason({ ...ok, files: [file({ existing: true })] })).toContain('schon eine Datei');
  });
});
