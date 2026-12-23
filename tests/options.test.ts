import { describe, expect, it } from 'vitest';
import { START, after, walk } from '../src/lib/chess';
import { mergeOptions } from '../src/lib/options';
import type { Eval, Line, MoveStat, TreeNode } from '../src/lib/types';

const stat = (epd: string, uci: string, n: number): MoveStat => {
  const st = after(epd, uci)!;
  return { uci, san: st.san, child: st.epd, n, w: 0, d: 0, l: n, timeShare: 0, timeSecs: 0, timeN: 0, last: 0, games: [] };
};
const node = (epd: string, moves: [string, number][]): TreeNode => ({
  epd,
  ply: 0,
  n: moves.reduce((a, [, n]) => a + n, 0),
  moves: new Map(moves.map(([u, n]) => [u, stat(epd, u, n)])),
  line: [],
});
const line = (uci: string, cp: number): Line => ({ uci, cp, pv: [uci] });

describe('Zugmöglichkeiten', () => {
  // 1.d4 e5: nur 2.dxe5 ist gut
  const epd = walk(['d4', 'e5']).at(-1)!.epd;
  const lines = [line('d4e5', 110), line('e2e3', -20), line('d4d5', -30), line('c2c3', -40), line('e2e4', -45)];

  it('stellt am eigenen Zug den besten nach oben und zeigt die eigenen Fehlzüge mit', () => {
    const bad = after(epd, 'c1f4')!.epd;
    const evals = new Map<string, Eval>([[bad, { epd: bad, cp: -400, pv: [], depth: 18 }]]);
    const rows = mergeOptions(epd, true, { lines, evals, node: node(epd, [['c1f4', 3], ['d4e5', 40]]) });
    expect(rows[0]).toMatchObject({ san: 'dxe5', loss: 0, own: 40 });
    const own = rows.find((r) => r.san === 'Bf4')!;
    expect(own.own).toBe(3);
    expect(own.loss).toBeGreaterThan(30);
    expect(rows.at(-1)).toBe(own);
  });

  it('rechnet den Verlust immer aus Sicht der Seite am Zug', () => {
    const e = walk(['e4']).at(-1)!.epd;
    const rows = mergeOptions(e, true, { lines: [line('e7e5', 25), line('g7g5', 150)], evals: new Map() });
    expect(rows.map((r) => r.san)).toEqual(['e5', 'g5']);
    expect(rows[1].loss).toBeGreaterThan(8);
  });

  it('ordnet Gegnerzüge nach Häufigkeit, nicht nach Güte', () => {
    const rows = mergeOptions(epd, false, { lines, evals: new Map(), node: node(epd, [['c1f4', 9], ['d4e5', 2]]) });
    expect(rows.slice(0, 2).map((r) => r.san)).toEqual(['Bf4', 'dxe5']);
    expect(rows[0].loss).toBeNull();
  });

  it('nimmt Meisterzüge dazu und erkennt die Rochade in beiden Schreibweisen', () => {
    const e = walk('e4 e5 Nf3 Nc6 Bc4 Bc5'.split(' ')).at(-1)!.epd;
    const book = { n: 100, top: [], moves: [{ uci: 'e1g1', san: 'O-O', w: 10, d: 10, b: 10, n: 30, avg: 2500 }, { uci: 'a2a4', san: 'a4', w: 1, d: 0, b: 0, n: 1, avg: 2500 }] };
    const rows = mergeOptions(e, true, { lines: [line('c2c3', 30), line('e1h1', 25)], evals: new Map(), book });
    expect(rows.filter((r) => r.san === 'O-O')).toHaveLength(1);
    expect(rows.find((r) => r.san === 'O-O')?.book).toBe(30);
    expect(rows.some((r) => r.san === 'a4')).toBe(false);
  });

  it('behält Pflichtzüge auch jenseits der Obergrenze', () => {
    const own: [string, number][] = ['a2a3', 'b2b3', 'c2c3', 'd2d3', 'e2e3', 'f2f3', 'g2g4', 'h2h3'].map((u, i) => [u, 9 - i]);
    const l = ['e2e4', 'd2d4', 'g1f3', 'c2c4', 'g2g3'].map((u, i) => line(u, 30 - i));
    const rows = mergeOptions(START, false, { lines: l, evals: new Map(), node: node(START, own), must: ['h2h4'] });
    expect(rows).toHaveLength(11);
    // jeder Gegnerzug, der wirklich vorkam, bleibt drin
    expect(rows.filter((r) => r.own > 0)).toHaveLength(8);
    expect(rows.at(-1)?.san).toBe('h4');
  });
});
