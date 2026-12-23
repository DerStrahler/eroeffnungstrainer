import { describe, expect, it } from 'vitest';
import whiteRaw from './fixtures/pack-modes.json';
import blackRaw from './fixtures/pack-modes-black.json';
import { walk } from '../src/lib/chess';
import type { Pack, PackTrap } from '../src/lib/pack';
import { TRAP_EQUAL, classify, equallyGood, introSteps, outroSteps, pathWith, trapPlan } from '../src/lib/traps';

const white = whiteRaw as Pack;
const black = blackRaw as Pack;
const trap = (p: Pack, id: string) => p.traps.find((t) => t.id === id)!;

describe('Fallen: Aufbau', () => {
  it('stellt bei "for" den Fehler des Gegners vor und sucht den bestrafenden Zug', () => {
    const p = trapPlan(trap(white, 'bf5-falle'), 'white')!;
    expect(p.task).toBe(12);
    expect(introSteps(p).map((s) => s.san).at(-1)).toBe('Bf5');
    expect(introSteps(p)).toHaveLength(12);
    expect(p.want.san).toBe('Qxf5');
    expect(p.epd).toBe(walk(trap(white, 'bf5-falle').sans.slice(0, 12)).at(-1)!.epd);
    expect(p.trapMove).toBeUndefined();
  });

  it('lässt bei "against" dich am Fehler ziehen und sucht die Antwort', () => {
    const p = trapPlan(trap(white, 'englund-matt'), 'white')!;
    expect(p.task).toBe(10);
    expect(introSteps(p)).toHaveLength(10);
    expect(p.want.san).toBe('Nc3');
    expect(p.trapMove?.san).toBe('Bc3');
    const b = trapPlan(trap(black, 'ersticktes-matt'), 'black')!;
    expect(b.task).toBe(9);
    expect(b.want.san).toBe('Ndf6');
    expect(b.trapMove?.san).toBe('Ngf6');
  });

  it('lehnt Fallen ab, die nicht zur Seite passen oder kaputt sind', () => {
    expect(trapPlan(trap(white, 'bf5-falle'), 'black')).toBeNull();
    expect(trapPlan(trap(black, 'ersticktes-matt'), 'white')).toBeNull();
    const t = trap(white, 'englund-matt');
    expect(trapPlan({ ...t, answer: 'Bc3' }, 'white')).toBeNull();
    expect(trapPlan({ ...t, answer: 'Ke3' }, 'white')).toBeNull();
    expect(trapPlan({ ...t, answer: undefined }, 'white')).toBeNull();
    expect(trapPlan({ ...t, sans: ['d4', 'Ke7'] }, 'white')).toBeNull();
    const f: PackTrap = { ...trap(white, 'bf5-falle') };
    expect(trapPlan({ ...f, mistake: f.sans.length - 1 }, 'white')).toBeNull();
    expect(trapPlan({ ...f, mistake: 99 }, 'white')).toBeNull();
  });
});

describe('Fallen: Züge einordnen', () => {
  it('erkennt den gesuchten Zug, den Fehler und alles andere', () => {
    const p = trapPlan(trap(white, 'englund-matt'), 'white')!;
    expect(classify(p, p.want.uci)).toBe('want');
    expect(classify(p, p.trapMove!.uci)).toBe('trap');
    expect(classify(p, 'a2a3')).toBe('other');
    const f = trapPlan(trap(black, 'fantasy-falle'), 'black')!;
    expect(classify(f, f.want.uci)).toBe('want');
    expect(f.want.san).toBe('Qh4+');
    expect(classify(f, 'd8d1')).toBe('other');
  });

  it('nimmt andere Züge an, die höchstens 2 Prozentpunkte schlechter sind', () => {
    expect(TRAP_EQUAL).toBe(2);
    expect(equallyGood({ cp: 300 }, { cp: 300 }, 'white').ok).toBe(true);
    expect(equallyGood({ cp: 300 }, { cp: 280 }, 'white').ok).toBe(true);
    expect(equallyGood({ cp: 300 }, { cp: 150 }, 'white').ok).toBe(false);
    // Schwarz: Werte aus Sicht von Weiß
    expect(equallyGood({ cp: -300 }, { cp: -290 }, 'black').ok).toBe(true);
    expect(equallyGood({ cp: -300 }, { cp: 0 }, 'black')).toMatchObject({ ok: false });
    expect(equallyGood({ cp: -300 }, { cp: 0 }, 'black').loss).toBeGreaterThan(20);
    // Besser als der Zug der Falle zählt natürlich auch
    expect(equallyGood({ cp: 100 }, { mate: 3 }, 'white')).toEqual({ ok: true, loss: 0 });
    expect(equallyGood({ mate: 2 }, { mate: 5 }, 'white').ok).toBe(true);
    expect(equallyGood({ mate: -2 }, { cp: 500 }, 'black').ok).toBe(false);
  });
});

describe('Fallen: Ablauf', () => {
  it('spielt nach dem Bestrafen den Rest der Falle', () => {
    const f = trapPlan(trap(black, 'fantasy-falle'), 'black')!;
    expect(outroSteps(f, 'want').map((s) => s.san)).toEqual(['g3', 'Qxe4+']);
    expect(outroSteps(f, 'other')).toEqual([]);
    const w = trapPlan(trap(white, 'bf5-falle'), 'white')!;
    expect(outroSteps(w, 'want')).toEqual([]);
  });

  it('zeigt nach dem Hineinfallen die Widerlegung', () => {
    const p = trapPlan(trap(white, 'englund-matt'), 'white')!;
    expect(outroSteps(p, 'trap').map((s) => s.san)).toEqual(['Bb4', 'Qd2', 'Bxc3', 'Qxc3', 'Qc1#']);
    expect(outroSteps(p, 'want')).toEqual([]);
    expect(pathWith(p, p.want.uci)!.map((s) => s.san).slice(-2)).toEqual(['Qxb2', 'Nc3']);
    expect(pathWith(p, 'a1a8')).toBeNull();
  });
});
