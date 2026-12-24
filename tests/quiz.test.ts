import { describe, expect, it } from 'vitest';
import { GUIDES } from '../src/lib/guides';
import { guidePack } from '../src/lib/repertoire';
import { quizQuestions, quizRound } from '../src/lib/quiz';
import sample from './fixtures/pack-sample.json';
import type { Pack } from '../src/lib/pack';

/** feste Zufallsfolge für wiederholbare Tests */
const seeded = (s = 1) => () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
const packs: Pack[] = [sample as unknown as Pack, ...GUIDES.map(guidePack)];

describe('Varianten-Quiz', () => {
  it('jede Frage hat genau eine richtige Antwort und keine doppelten Texte', () => {
    for (const p of packs)
      for (const q of quizQuestions(p, seeded())) {
        expect(q.options.filter((o) => o.ok)).toHaveLength(1);
        expect(q.options.length).toBeGreaterThanOrEqual(3);
        expect(q.options.length).toBeLessThanOrEqual(4);
        const texts = q.options.map((o) => o.text.toLowerCase());
        expect(new Set(texts).size).toBe(texts.length);
        const right = q.options.find((o) => o.ok)!;
        expect(right.line).toBe(q.line.id);
        expect(right.text).toBe((q.kind === 'name' ? q.line.name : q.line.plan).trim());
      }
  });
  it('die Grundkurse geben genug Fragen her', () => {
    const london = guidePack(GUIDES.find((g) => g.id === 'london')!);
    const qs = quizQuestions(london, seeded());
    expect(qs.filter((q) => q.kind === 'name').length).toBeGreaterThanOrEqual(3);
  });
  it('Zugumstellungen werden weder nach dem Plan gefragt noch als falscher Plan angeboten', () => {
    const p = structuredClone(guidePack(GUIDES.find((g) => g.id === 'london')!));
    p.lines[1].plan = `Zugumstellung: Ab hier spielst du wie in „${p.lines[0].name}“.`;
    const plans = quizQuestions(p, seeded()).filter((q) => q.kind === 'plan');
    expect(plans.length).toBeGreaterThan(0);
    expect(plans.some((q) => q.line.id === p.lines[1].id)).toBe(false);
    expect(plans.flatMap((q) => q.options).some((o) => o.text.startsWith('Zugumstellung'))).toBe(false);
  });
  it('eine Runde nimmt jede Variante höchstens einmal und bevorzugt gelernte', () => {
    const p = guidePack(GUIDES.find((g) => g.id === 'caro-kann')!);
    const known = new Set([p.lines[3].id]);
    const r = quizRound(p, 5, known, seeded(7));
    expect(r.length).toBe(Math.min(5, new Set(quizQuestions(p, seeded()).map((q) => q.line.id)).size));
    expect(new Set(r.map((q) => q.line.id)).size).toBe(r.length);
    expect(r.some((q) => q.line.id === p.lines[3].id)).toBe(true);
  });
  it('gleiche Zufallsfolge, gleiche Runde', () => {
    const p = guidePack(GUIDES.find((g) => g.id === 'london')!);
    const a = quizRound(p, 4, new Set(), seeded(3)).map((q) => q.kind + q.line.id + q.options.map((o) => o.line).join());
    const b = quizRound(p, 4, new Set(), seeded(3)).map((q) => q.kind + q.line.id + q.options.map((o) => o.line).join());
    expect(a).toEqual(b);
  });
});
