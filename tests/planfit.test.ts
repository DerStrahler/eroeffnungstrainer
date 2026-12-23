import { describe, expect, it } from 'vitest';
import { START, walk } from '../src/lib/chess';
import type { Pack } from '../src/lib/pack';
import { fit, misfits, sentences, textMoves } from '../src/lib/planfit';
import { quizQuestions } from '../src/lib/quiz';
import caro from '../src/data/packs/caro-kann.json';
import dutch from '../src/data/packs/leningrad-dutch.json';
import london from '../src/data/packs/london.json';

const seeded = (s = 1) => () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
const real = [london, caro, dutch] as unknown as Pack[];
const epdAfter = (sans: string): string => walk(sans.split(' ')).at(-1)?.epd ?? START;

describe('Züge in Erklärtexten', () => {
  it('liest Seiten, Zugnummern und Folgen', () => {
    expect(textMoves('Gegen `...O-O` spielst du `Bd3`, dann `4.Nf3 Bg7 5.Bg5`.')).toEqual([
      { san: 'O-O', color: 'black', follows: false },
      { san: 'Bd3', color: null, follows: false },
      { san: 'Nf3', color: 'white', follows: false },
      { san: 'Bg7', color: null, follows: true },
      { san: 'Bg5', color: 'white', follows: true },
    ]);
  });
  it('markiert Figurenzüge ohne Backticks und entfernt Satzzeichen am Zug', () => {
    expect(textMoves('Danach kommt Ne5! mit Angriff.').map((m) => m.san)).toEqual(['Ne5']);
  });
  it('Punkte in Zügen trennen keine Sätze', () => {
    expect(sentences('Nach `...Bxd3` nimmst du mit `Qxd3`. Gegen `6...Be7` hilft `Ne5`.')).toEqual(['Nach `...Bxd3` nimmst du mit `Qxd3`.', 'Gegen `6...Be7` hilft `Ne5`.']);
  });
});

describe('passt ein Text zur Stellung?', () => {
  // Das Beispiel aus der Rückmeldung: Plan der Variante 3...Bf5 in einer Stellung mit ...e6 und ...Bd6
  const bd6 = epdAfter('d4 d5 Bf4 Nf6 e3 e6 Nf3 Bd6 Bg3');
  it('erkennt Züge, die in der Stellung nicht gehen', () => {
    const plan = london.lines.find((l) => l.id === 'nf6-bf5')!.plan;
    const bad = misfits(plan, bd6, 'white');
    expect(bad).toContain('Bxd3');
    expect(bad).toContain('Bxf5');
  });
  it('lässt den eigenen Plan einer Stellung durch', () => {
    const line = london.lines.find((l) => l.id === 'bd6')!;
    expect(misfits(line.plan, epdAfter(line.sans.join(' ')), 'white')).toEqual([]);
  });
  it('Züge dürfen aufeinander aufbauen und Alternativen nennen', () => {
    const start = epdAfter('d4 d5 Bf4 Nf6 e3 e6 Nf3 Bd6');
    expect(misfits('Nach `Bg3` und `...Bxg3` nimmst du mit `hxg3`; `fxg3` wäre schwächer.', start, 'white')).toEqual([]);
  });
  it('Sätze über andere Zugfolgen zählen nicht', () => {
    const r = fit('Kommt `h3` im sechsten Zug statt `Be2`, tauschst du mit `Bxf3`. Wie in `4.Nf3 Bg7 5.Bg5`.', bd6, 'white');
    expect(r).toEqual({ checked: 0, bad: [] });
  });
  it('schon gespielte Züge passen nicht noch einmal', () => {
    expect(misfits('Weiter mit `Nf3` und `...e6`.', bd6, 'white')).toEqual(['Nf3', 'e6']);
  });
});

describe('Quiz mit den echten Paketen', () => {
  it('jede falsche Plan-Antwort nennt nur Züge, die in der gezeigten Stellung gehen', () => {
    for (const p of real)
      for (const q of quizQuestions(p, seeded()))
        if (q.kind === 'plan') {
          const epd = walk(q.sans).at(-1)!.epd;
          for (const o of q.options.filter((x) => !x.ok)) expect(misfits(o.text, epd, p.side), `${p.id} ${q.line.id} ← ${o.line}`).toEqual([]);
        }
  }, 30_000);
  it('jedes Paket hat weiter genug Fragen, auch zum Plan', () => {
    for (const p of real) {
      const qs = quizQuestions(p, seeded());
      expect(qs.filter((q) => q.kind === 'name').length, p.id).toBeGreaterThanOrEqual(20);
      expect(qs.filter((q) => q.kind === 'plan').length, p.id).toBeGreaterThanOrEqual(5);
    }
  }, 30_000);
});
