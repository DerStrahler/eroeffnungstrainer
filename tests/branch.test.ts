import { describe, expect, it } from 'vitest';
import london from '../src/data/packs/london.json';
import caro from '../src/data/packs/caro-kann.json';
import { buildBranch, fittingMove, type BranchDeps } from '../src/lib/branch';
import { START, after, walk } from '../src/lib/chess';
import type { Pack } from '../src/lib/pack';
import { echoGame, type EchoItem } from '../src/lib/repertoire';
import type { Color, Game, Line } from '../src/lib/types';

const L = london as Pack;
const C = caro as Pack;
const item = (p: Pack, sans: string, color: Color = p.side): EchoItem => {
  const s = sans.split(' ');
  const st = walk(s);
  const g: Game = { id: 'g', user: 'x', url: '', t: 0, tc: 'blitz', base: 180, color, score: 1, reason: '', my: 1000, opp: 1000, oppName: 'Anna', plies: s.length, sans: s, ucis: st.map((x) => x.uci), epds: [START, ...st.map((x) => x.epd)], spent: [] };
  return echoGame(p, g)!;
};
const l = (uci: string, cp: number): Line => ({ uci, cp, pv: [] });

describe('Der eigene Zug in einem neuen Ast', () => {
  // Halbzug 4: dein dritter Zug nach 1.d4 d5 2.Bf4 h5
  it('nimmt unter fast gleich guten Zügen den, der zur Eröffnung passt', () => {
    expect(fittingMove(L, 4, [l('c2c4', 60), l('e2e3', 45), l('b1d2', 40)])).toBe('e2e3');
  });
  it('bleibt beim besten Zug, wenn die anderen deutlich schlechter sind', () => {
    expect(fittingMove(L, 4, [l('c2c4', 120), l('e2e3', 45)])).toBe('c2c4');
  });
  it('rechnet für Schwarz andersherum', () => {
    // 4…cxd5 nach 1.e4 c6 2.d4 d5 3.exd5: für Schwarz ist kleiner besser
    expect(fittingMove(C, 5, [l('g8f6', 0), l('c6d5', 20), l('d8d5', 25)])).toBe('c6d5');
    expect(fittingMove(C, 5, [l('g8f6', -50), l('c6d5', 20)])).toBe('g8f6');
  });
  it('nimmt ein Matt immer und kommt mit einer leeren Liste zurecht', () => {
    expect(fittingMove(L, 4, [{ uci: 'd1h5', mate: 1, pv: [] }, l('e2e3', 900)])).toBe('d1h5');
    expect(fittingMove(L, 4, [])).toBeUndefined();
  });
});

describe('Neuer Ast', () => {
  const deps = (over: Partial<BranchDeps> = {}): BranchDeps => ({
    lines: async (epd) => (after(epd, 'c2c4') ? [l('c2c4', 60), l('e2e3', 50)] : [l('g1f3', 40)]).filter((x) => after(epd, x.uci)),
    best: async () => 'g8f6',
    common: async () => undefined,
    ...over,
  });
  it('spielt zwei eigene Züge und erklärt die Wahl ehrlich', async () => {
    const b = (await buildBranch(L, item(L, 'd4 d5 Bf4 h5 a3'), deps()))!;
    expect(b.sans.slice(0, 6)).toEqual(['d4', 'd5', 'Bf4', 'h5', 'e3', 'Nf6']);
    expect(b.sans).toHaveLength(7);
    expect(b.notes).toEqual([
      { ply: 3, text: 'Diesen Zug hat Anna in deiner Partie gespielt.' },
      { ply: 4, text: 'e3 passt zu deiner Eröffnung und ist laut Stockfish fast so gut wie c4.' },
    ]);
  });
  it('nennt Stockfish, wenn es dessen bester Zug ist', async () => {
    const b = (await buildBranch(L, item(L, 'd4 d5 Bf4 h5 a3'), deps({ lines: async () => [l('c2c4', 200), l('e2e3', 50)] })))!;
    expect(b.sans[4]).toBe('c4');
    expect(b.notes[1].text).toBe('Stockfish empfiehlt hier c4.');
  });
  it('spielt, was die Pfeile für diesen Gegnerzug schon zeigen', async () => {
    const asked: string[] = [];
    const b = (await buildBranch(L, item(L, 'd4 d5 Bf4 h5 a3'), deps({ promised: (_, san) => (asked.push(san), san === 'h5' ? 'h2h3' : undefined) })))!;
    expect(asked).toEqual(['h5', 'Nf6']);
    expect(b.sans[4]).toBe('h3');
    expect(b.notes[1].text).toBe('h3 kennst du schon als Antwort aus deinem Kurs.');
  });
  it('gibt es ohne Antwort von Stockfish nicht', async () => {
    expect(await buildBranch(L, item(L, 'd4 d5 Bf4 h5 a3'), deps({ lines: async () => [] }))).toBeNull();
  });
});
