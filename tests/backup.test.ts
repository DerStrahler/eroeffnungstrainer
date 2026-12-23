import { describe, expect, it } from 'vitest';
import { BACKUP_APP, backupName, readBackup } from '../src/lib/backup';

const ok = {
  app: BACKUP_APP,
  version: 1,
  exported: '2026-12-21T20:00:00.000Z',
  settings: { user: 'jemand', repertoire: ['london'], depth: 14, maxMove: 12, workers: 2, theme: 'light', filter: {} },
  cards: [{ id: 'white|x', epd: 'x', best: 'e2e4', box: 1, due: 1 }],
  courses: [],
  packs: [{ id: 'auto-white-x', lines: [] }],
  meta: [{ key: 'traps', value: ['london|a'] }],
};

describe('Sicherung', () => {
  it('liest eine gültige Sicherung', () => {
    const b = readBackup(JSON.stringify(ok));
    expect(b.cards).toHaveLength(1);
    expect(b.settings.repertoire).toEqual(['london']);
    expect(backupName(b)).toBe('eroeffnungstrainer-lernstand-2026-12-21.json');
  });
  it('lehnt fremde und beschädigte Dateien mit verständlicher Meldung ab', () => {
    expect(() => readBackup('kein json')).toThrow(/kein gültiges JSON/);
    expect(() => readBackup(JSON.stringify({ ...ok, app: 'anders' }))).toThrow(/keine Sicherung/);
    expect(() => readBackup(JSON.stringify({ ...ok, version: 2 }))).toThrow(/neueren Version/);
    expect(() => readBackup(JSON.stringify({ ...ok, cards: [{ id: 'x' }] }))).toThrow(/Karten/);
    expect(() => readBackup(JSON.stringify({ ...ok, settings: undefined }))).toThrow(/Einstellungen/);
    expect(() => readBackup(JSON.stringify({ ...ok, evals: [{}] }))).toThrow(/Analyse/);
    expect(() => readBackup(JSON.stringify({ ...ok, meta: 'x' }))).toThrow(/Fortschritt/);
  });
});
