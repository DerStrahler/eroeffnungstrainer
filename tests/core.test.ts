import { beforeAll, describe, expect, it } from 'vitest';
import raw from '../src/data/openings.json';
import { START, after, evalText, lineText, squares, walk, winProb } from '../src/lib/chess';
import { convertGame, parseMovetext, type RawGame } from '../src/lib/pgn';
import { de, groupOf, nameOf, setOpenings } from '../src/lib/openings';
import { analyse, lossOf, positionsToEvaluate } from '../src/lib/analysis';
import { applyFilter, buildTree, sampleMove } from '../src/lib/tree';
import { nameLines, spread } from '../src/lib/course';
import { review, dueCards, STEPS } from '../src/lib/srs';
import type { Card, Eval, Game } from '../src/lib/types';

beforeAll(() => setOpenings(raw as string[][]));

const pgn = (moves: string, extra = '') => `[Event "Live Chess"]\n[Link "https://x/[a]"]\n${extra}\n${moves}\n`;
const game = (id: string, moves: string, over: Partial<RawGame> = {}, me: 'white' | 'black' = 'white', result = 'win'): Game =>
  convertGame(
    {
      url: `https://x/${id}`, uuid: id, pgn: pgn(moves), end_time: 1_790_000_000, time_class: 'blitz', time_control: '180+2', rules: 'chess',
      white: { username: me === 'white' ? 'Me' : 'Other', rating: 900, result: me === 'white' ? result : 'win' },
      black: { username: me === 'black' ? 'Me' : 'Other', rating: 910, result: me === 'black' ? result : 'resigned' },
      ...over,
    },
    'me',
  )!;

describe('PGN', () => {
  it('liest Züge und Uhren im chess.com-Format', () => {
    const m = parseMovetext(pgn('1. d4 {[%clk 0:03:01.3]} 1... g6 {[%clk 0:02:55.4]} 2. c4 {[%clk 1:00:01]} 1-0'));
    expect(m.sans).toEqual(['d4', 'g6', 'c4']);
    expect(m.clocks).toEqual([181.3, 175.4, 3601]);
  });
  it('rechnet die Bedenkzeit je Zug mit Zeitgutschrift aus', () => {
    const g = game('a', '1. d4 {[%clk 0:03:01]} 1... d5 {[%clk 0:02:52]} 2. Bf4 {[%clk 0:02:53]} 2... Nf6 {[%clk 0:02:50]} 1-0');
    expect(g.spent).toEqual([1, 10, 10, 4]);
  });
  it('überspringt Varianten und wertet Ergebnisse richtig', () => {
    expect(convertGame({ ...({} as RawGame), rules: 'chess960', pgn: 'x' }, 'me')).toBeNull();
    expect(game('b', '1. e4 c6 2. d4 d5 1-0', {}, 'black', 'timeout').score).toBe(0);
    expect(game('c', '1. e4 c6 2. d4 d5 1/2-1/2', {}, 'black', 'stalemate').score).toBe(0.5);
  });
});

describe('Stellungen', () => {
  it('erkennt Zugumstellungen', () => {
    expect(walk(['d4', 'd5', 'Bf4', 'Nf6', 'e3', 'e6']).at(-1)!.epd).toBe(walk(['d4', 'Nf6', 'Bf4', 'e6', 'e3', 'd5']).at(-1)!.epd.replace(' d6', ' -'));
  });
  it('schreibt Rochaden einheitlich und zeigt sie als Königszug', () => {
    const s = walk(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5']).at(-1)!.epd;
    expect(after(s, 'e1g1')!.uci).toBe('e1h1');
    expect(after(s, 'e1h1')!.san).toBe('O-O');
    expect(squares(s, 'e1h1')).toEqual(['e1', 'g1']);
  });
  it('schreibt Zugfolgen lesbar', () => {
    expect(lineText(['d4', 'd5', 'Bf4'])).toBe('1.d4 d5 2.♗f4');
    expect(evalText({ cp: -3 })).toBe('0,0');
    expect(lineText(['Nf6', 'e3'], 3)).toBe('2…♘f6 3.e3');
  });
  it('rechnet Gewinnchancen aus der richtigen Sicht', () => {
    expect(winProb({ cp: 0 }, 'white')).toBe(50);
    expect(winProb({ cp: 100 }, 'white')).toBeCloseTo(59.1, 1);
    expect(winProb({ cp: 100 }, 'black')).toBeCloseTo(40.9, 1);
    expect(winProb({ mate: -2 }, 'black')).toBe(100);
  });
});

describe('Eröffnungsnamen', () => {
  const grp = (s: string, c: 'white' | 'black') => {
    const sans = s.split(' ');
    return groupOf([START, ...walk(sans).map((x) => x.epd)], sans, c);
  };
  it('fasst das London-System über alle Zugfolgen zusammen', () => {
    for (const s of ['d4 d5 Bf4 Nc6', 'd4 g6 Bf4 Bg7', 'd4 c6 Bf4 d5', 'd4 Nf6 Nf3 e6 Bf4']) expect(grp(s, 'white')).toBe('London System');
    expect(grp('d4 d5 Nc3 Nf6 Bf4', 'white')).toBe('Rapport-Jobava System');
  });
  it('ordnet Schwarz nach dem eigenen Aufbau ein', () => {
    expect(grp('d4 g6 Bf4 Bg7', 'black')).toBe('Modern Defense');
    expect(grp('e4 c6 Nf3 d5', 'black')).toBe('Caro-Kann Defense');
    expect(grp('d4 e5 Bf4 exf4', 'white')).toBe('Englund Gambit');
    expect(grp('d4 e5 dxe5 Nc6', 'white')).toBe('Englund Gambit');
  });
  it('findet die letzte benannte Stellung', () => {
    expect(nameOf(walk(['e4', 'c6', 'd4', 'd5', 'e5', 'Bf5', 'h4', 'a6']).map((x) => x.epd))!.name).toMatch(/^Caro-Kann Defense: Advance/);
  });
});

describe('Auswertung', () => {
  const games = [
    game('1', '1. d4 e5 2. dxe5 Nc6 3. Bf4 Qe7 1-0', {}, 'white', 'checkmated'),
    game('2', '1. d4 e5 2. dxe5 Nc6 3. Bf4 Qe7 1-0', {}, 'white', 'checkmated'),
    game('3', '1. d4 e5 2. dxe5 Nc6 3. Nf3 Qe7 1-0'),
  ];
  const tree = buildTree(games, 'white', 24);
  const s = walk(['d4', 'e5', 'dxe5', 'Nc6']).at(-1)!.epd;
  const bf4 = after(s, 'c1f4')!.epd;
  const nf3 = after(s, 'g1f3')!.epd;
  const ev = (epd: string, cp: number, best: string): [string, Eval] => [epd, { epd, cp, best, pv: [best], depth: 14 }];
  const evals = new Map([ev(s, 110, 'g1f3'), ev(bf4, -60, 'g7g5'), ev(nf3, 80, 'd8e7')]);

  it('zählt Züge und Ergebnisse je Stellung', () => {
    const n = tree.get(s)!;
    expect(n.n).toBe(3);
    expect(n.moves.get('c1f4')).toMatchObject({ n: 2, w: 0, l: 2 });
    expect(n.line).toEqual(['d4', 'e5', 'dxe5', 'Nc6']);
  });
  it('berechnet den Verlust und bestraft den besten Zug nie', () => {
    expect(lossOf(s, 'c1f4', bf4, 'white', evals)).toBeCloseTo(15.5, 0);
    expect(lossOf(s, 'g1f3', nf3, 'white', evals)).toBe(0);
  });
  it('findet wiederholte Fehler mit Gewicht', () => {
    const r = analyse(tree, games, 'white', evals);
    expect(r.mistakes).toHaveLength(1);
    expect(r.mistakes[0]).toMatchObject({ san: 'Bf4', n: 2, total: 3, group: 'Englund Gambit' });
    expect(r.openings[0]).toMatchObject({ group: 'Englund Gambit', n: 3, w: 1, l: 2 });
    expect(positionsToEvaluate(tree, games, 'white')).toContain(s);
  });
  it('filtert nach Zeitraum und Bedenkzeit', () => {
    const now = 1_790_000_000_000 + 40 * 86400e3;
    expect(applyFilter(games, { months: 1, tcs: ['blitz'] }, now)).toHaveLength(0);
    expect(applyFilter(games, { months: 3, tcs: ['blitz'] }, now)).toHaveLength(3);
    expect(applyFilter(games, { months: 3, tcs: ['rapid'] }, now)).toHaveLength(0);
  });
  it('zieht Gegnerzüge nach Häufigkeit', () => {
    const n = tree.get(walk(['d4']).at(-1)!.epd);
    expect(sampleMove(n, () => 0.99)!.san).toBe('e5');
    expect(sampleMove(undefined)).toBeNull();
  });
});

describe('Zugwiederholung', () => {
  it('zählt eine Stellung je Partie nur einmal', () => {
    const g = game('r', '1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. Ng1 Ng8 1/2-1/2');
    const t = buildTree([g], 'white', 24);
    expect(t.get(START)!.n).toBe(1);
    expect([...t.values()].every((n) => n.n === 1)).toBe(true);
  });
});

describe('Kurs aus beliebiger Eröffnung', () => {
  it('verteilt die Plätze anteilig auf die Gegnerzüge', () => {
    const xs = [
      ...[0.2, 0.15, 0.1, 0.05].map((p) => ({ p, branch: 'Be3', bw: 0.5 })),
      ...[0.15, 0.05].map((p) => ({ p, branch: 'Bg5', bw: 0.2 })),
      { p: 0.01, branch: 'Be2', bw: 0.13 },
    ];
    expect(spread(xs, 4).map((x) => x.branch)).toEqual(['Be3', 'Be3', 'Bg5', 'Be3']);
    expect(new Set(spread(xs, 5).map((x) => x.branch)).size).toBe(3);
  });
  it('gibt gleichnamigen Varianten unterscheidbare Namen', () => {
    const base = 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6'.split(' ');
    const title = 'Sizilianische Verteidigung: Najdorf-Variante';
    const names = nameLines([[...base, 'Be3', 'e5', 'Nb3'], [...base, 'Be3', 'e5', 'Nf3'], [...base, 'Bg5', 'e6']], title, base.length);
    expect(names).toEqual(['Englischer Angriff mit 7.♘b3', 'Englischer Angriff mit 7.♘f3', 'Mit 6.♗g5']);
  });
  it('schneidet den Kurstitel sauber ab: kein Leerzeichen, großer Anfang', async () => {
    const { de } = await import('../src/lib/openings');
    const title = de('Indian Defense: Budapest Gambit');
    const names = nameLines([['d4', 'Nf6', 'c4', 'e5', 'dxe5', 'Ng4', 'Bf4'], ['d4', 'Nf6', 'c4', 'e5', 'dxe5', 'Ng4', 'Nf3'], ['d4', 'Nf6', 'c4', 'e5', 'd5']], title, 4);
    for (const n of names) expect(n).toMatch(/^[^\s\p{Ll}]/u);
    expect(names.some((n) => /^Angenommen/.test(n))).toBe(true);
  });
});

describe('Wiederholung', () => {
  const c = { id: 'x', box: 2, due: 0, reps: 0, lapses: 0, source: 'kurs' } as Card;
  it('vergrößert bei Erfolg den Abstand und verkleinert ihn bei Fehlern', () => {
    expect(review(c, true, 1000)).toMatchObject({ box: 3, due: 1000 + STEPS[3], reps: 1 });
    expect(review(c, false, 1000)).toMatchObject({ box: 0, due: 1000 + STEPS[0], lapses: 1 });
  });
  it('zeigt echte Fehler vor Kurszügen', () => {
    const f = { ...c, id: 'f', source: 'fehler', wrongCount: 3, loss: 10, due: 5 } as Card;
    expect(dueCards([c, f], 10).map((x) => x.id)).toEqual(['f', 'x']);
  });
});

describe('Deutsche Variantennamen', () => {
  it('macht aus Herkunftswörtern Adjektive mit passender Endung', () => {
    expect(de('Caro-Kann Defense: Scandinavian Variation')).toBe('Caro-Kann-Verteidigung: Skandinavische Variante');
    expect(de("Queen's Gambit Declined: Austrian Attack")).toBe('Abgelehntes Damengambit: Österreichischer Angriff');
    expect(de('Ruy Lopez: Spanish Countergambit')).toBe('Spanische Partie: Spanisches Gegengambit');
    expect(de('Sicilian Defense: Viennese Variation')).toBe('Sizilianische Verteidigung: Wiener Variante');
    expect(de('English Opening: Anglo-Scandinavian Defense')).toBe('Englische Eröffnung: Anglo-skandinavische Verteidigung');
    expect(de('French Defense: Winawer Variation')).toBe('Französische Verteidigung: Winawer-Variante');
  });
});
