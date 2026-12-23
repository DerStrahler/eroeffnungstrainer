import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

const run = (file: string): { code: number; out: string } => {
  try {
    return { code: 0, out: execFileSync(process.execPath, ['scripts/check-pack.mjs', file, '--depth', '12'], { encoding: 'utf8' }) };
  } catch (e) {
    const x = e as { status: number; stdout: string };
    return { code: x.status, out: x.stdout };
  }
};

describe('Prüfprogramm für Wissenspakete', () => {
  it('lässt ein stimmiges Paket durch', () => {
    const r = run('tests/fixtures/pack-sample.json');
    expect(r.out).toContain('Alles in Ordnung');
    expect(r.code).toBe(0);
  }, 60_000);

  it('findet Widersprüche, ungültige Züge, Patzer und falsche Fallen', () => {
    const r = run('tests/fixtures/pack-bad.json');
    expect(r.code).toBe(1);
    expect(r.out).toContain('Das Repertoire braucht einen Zug je Stellung');
    expect(r.out).toContain('ungültiger Zug 3.Kxe8');
    expect(r.out).toContain('4.Qh5 kostet');
    expect(r.out).toContain('kein echter Fehler');
    expect(r.out).toContain('Antwort a6 → Qxd5 kostet');
    expect(r.out).toContain('zwei Antworten auf a6');
    expect(r.out).toContain('c4 Kxe8 geht nicht');
  }, 60_000);
});
