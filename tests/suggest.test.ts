import { beforeAll, describe, expect, it } from 'vitest';
import raw from '../src/data/openings.json';
import caro from '../src/data/packs/caro-kann.json';
import dutch from '../src/data/packs/leningrad-dutch.json';
import london from '../src/data/packs/london.json';
import slav from '../src/data/packs/slav.json';
import { AFTER_PLY } from '../src/lib/analysis';
import { walk } from '../src/lib/chess';
import { GUIDES } from '../src/lib/guides';
import { setOpenings } from '../src/lib/openings';
import type { Pack } from '../src/lib/pack';
import { guidePack, indexPack, supersede } from '../src/lib/repertoire';
import { MAIN, advise, baseGames, fitText, groupOfFit, groupsOf, newcomers, suits, tally, type MainSlot } from '../src/lib/suggest';
import { cardId } from '../src/lib/srs';
import type { Card, Color, Eval, Game } from '../src/lib/types';

const curated = [london, caro, dutch] as unknown as Pack[];
const packs = [...curated, ...supersede(curated, GUIDES.map(guidePack)).basis];
const byId = new Map(packs.map((p) => [p.id, p]));
beforeAll(() => setOpenings(raw as string[][]));

const LONG = {
  caro: 'e4 c6 d4 d5 e5 Bf5 Nf3 e6 Be2 c5 O-O Nc6 c3 cxd4 cxd4 Nge7 Nc3 Nc8 Be3 Nb6 Rc1',
  sicilian: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be2 e5 Nb3 Be7 O-O O-O Be3 Be6 Qd2 Nbd7 a4',
  philidor: 'e4 e5 Nf3 d6 d4 exd4 Nxd4 Nf6 Nc3 Be7 Be2 O-O O-O Re8 Re1 Bf8 Bf3 Nbd7 b3 Ne5 Bb2',
  italian: 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6 O-O O-O Re1 a6 Bb3 Ba7 h3 h6 Nbd2 Re8 Nf1',
  london: 'd4 d5 Bf4 Nf6 e3 e6 Nf3 c5 c3 Nc6 Nbd2 Bd6 Bg3 O-O Bd3 b6 Qe2 Bb7 Rd1 Re8 O-O',
  modern4: 'd4 g6 e4 Bg7 Nc3 d6 Be3 a6 Qd2 b5 f3 Nd7 Nh3 Bb7 Be2 c5 O-O Ngf6 a3 O-O Rad1',
  qgd: 'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3 h6 Bh4 b6 cxd5 Nxd5 Bxe7 Qxe7 Nxd5 exd5 Rc1',
  slavWhite: 'd4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4 a4 Bf5 e3 e6 Bxc4 Bb4 O-O O-O Qe2 Nbd7 e4 Bg6 Bd3',
};
let id = 0;
function game(line: keyof typeof LONG | string, color: Color, score: 0 | 0.5 | 1 = 0.5): Game {
  const sans = (LONG[line as keyof typeof LONG] ?? line).split(' ');
  const steps = walk(sans);
  if (steps.length !== sans.length) throw new Error(`Zugfolge ungültig: ${sans.slice(0, steps.length + 1).join(' ')}`);
  const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -';
  return { id: `g${id++}`, user: 'x', url: '', t: Date.now(), tc: 'blitz', base: 300, color, score, reason: '', my: 1000, opp: 1000, oppName: '', plies: sans.length, sans, ucis: steps.map((s) => s.uci), epds: [start, ...steps.map((s) => s.epd)], spent: [] };
}
const many = (n: number, line: string, color: Color, score: 0 | 0.5 | 1 = 0.5) => Array.from({ length: n }, () => game(line, color, score));
/** cp aus Sicht von Weiß für die Stellung nach 10 Zügen */
const evalsFor = (o: Record<string, number>) => new Map<string, Eval>(Object.entries(o).map(([l, cp]) => { const epd = game(l, 'white').epds[AFTER_PLY]; return [epd, { epd, cp, pv: [], depth: 12 }]; }));
const run = (games: Game[], slot: MainSlot, evals = new Map<string, Eval>(), from = packs) => advise(tally(games, from, slot), new Map(from.map((p) => [p.id, p])), evals);

describe('Rubriken der Auswahl', () => {
  it('ordnet jeden Kurs nach dem ersten Zug ein', () => {
    const at = (id: string) => groupsOf(byId.get(id)!);
    expect(at('london')).toEqual(['d4']);
    expect(at('basis-italian')).toEqual(['e4']);
    expect(at('basis-english')).toEqual(['andere']);
    expect(at('caro-kann')).toEqual(['e4']);
    expect(at('leningrad-dutch')).toEqual(['d4']);
    expect(at('basis-modern')).toEqual(['e4', 'd4']);
    for (const p of packs) expect(groupsOf(p).length, p.id).toBeGreaterThan(0);
  });
  it('zeigt jeden Vorschlag in einer Rubrik, in der auch der Kurs steht', () => {
    for (const slot of MAIN)
      for (const f of [...run([], slot), ...run(many(30, slot === 'white' ? 'italian' : 'modern4', slot === 'white' ? 'white' : 'black'), slot)]) {
        const g = groupOfFit(f, byId);
        if (f.pack) expect(groupsOf(byId.get(f.pack)!)).toContain(g);
        if (slot !== 'white') expect(g).toBe(slot);
      }
  });
});

describe('Hinweis bei mehreren neuen Eröffnungen', () => {
  const pick = (...ids: string[]) => ids.map((id) => byId.get(id)!);
  const names = (chosen: Pack[], games: Game[], cards = new Map<string, Card>()) => newcomers(chosen, packs, games, cards).map((p) => p.id);
  it('zählt ohne Partien und ohne Übung jede Eröffnung als neu', () => {
    expect(names(pick('london', 'caro-kann', 'basis-english'), [])).toEqual(['london', 'caro-kann', 'basis-english']);
  });
  it('kennt Eröffnungen aus deinen Partien ab fünf Stück', () => {
    expect(names(pick('london', 'caro-kann'), [...many(5, 'london', 'white'), ...many(4, 'caro', 'black')])).toEqual(['caro-kann']);
    // Partien mit der anderen Farbe zählen nicht
    expect(names(pick('caro-kann'), many(9, 'caro', 'white'))).toEqual(['caro-kann']);
  });
  it('kennt Eröffnungen, von denen du hier drei Varianten gelernt hast', () => {
    const p = byId.get('caro-kann')!;
    // Die ersten n Varianten ganz gelernt: alle eigenen Züge haben eine Karte
    const cards = (n: number) => new Map(indexPack(p).lines.slice(0, n).flatMap((l) => l.own.map((epd): [string, Card] => [cardId('black', epd), { id: cardId('black', epd), color: 'black', epd, line: [], source: 'kurs', opening: '', best: l.moves.get(epd)!, bestSan: '', box: 1, due: 0, reps: 1, lapses: 0, added: 0 }])));
    expect(names([p], [], cards(1))).toEqual(['caro-kann']);
    expect(names([p], [], cards(3))).toEqual([]);
  });
});

describe('Vorschläge aus eigenen Partien', () => {
  it('schlägt ohne Partien überall einen Kurs zum Einstieg vor und sagt das auch', () => {
    for (const slot of MAIN) {
      const [f, ...rest] = run([], slot);
      expect(rest).toEqual([]);
      expect(f.reason).toBe('einstieg');
      expect(suits(byId.get(f.pack!)!, slot)).toBe(true);
      expect(fitText(f)).toMatchObject({ badge: 'Gut zum Einstieg', text: expect.stringContaining('nicht aus deinen Partien') });
    }
  });

  it('beurteilt eine oft gespielte Eröffnung nach der Stellung nach 10 Zügen', () => {
    const g = many(30, 'caro', 'black');
    // Bewertungen aus Sicht von Weiß: −80 ist gut für Schwarz
    expect(run(g, 'e4', evalsFor({ caro: -80 }))).toMatchObject([{ pack: 'caro-kann', reason: 'stark', n: 30, score: 50 }]);
    expect(run(g, 'e4', evalsFor({ caro: 10 }))).toMatchObject([{ pack: 'caro-kann', reason: 'solide' }]);
    expect(run(many(30, 'caro', 'black', 0), 'e4', evalsFor({ caro: -10 }))).toMatchObject([{ reason: 'spaeter' }]);
    expect(run(g, 'e4')).toMatchObject([{ reason: 'offen' }]);
  });

  it('bietet bei einer schwachen Eröffnung zusätzlich etwas anderes an', () => {
    const weak = run(many(30, 'sicilian', 'black'), 'e4', evalsFor({ sicilian: 90 }));
    expect(weak).toMatchObject([{ pack: 'basis-sicilian', reason: 'schwach' }, { pack: 'caro-kann', reason: 'einstieg' }]);
    // Ist der Einstiegskurs selbst die schwache Eröffnung, kommt der andere
    expect(run(many(30, 'caro', 'black'), 'e4', evalsFor({ caro: 90 }))).toMatchObject([{ pack: 'caro-kann', reason: 'schwach' }, { pack: 'basis-scandinavian', reason: 'einstieg' }]);
  });

  it('stellt eine eigene Eröffnung, die besser läuft, vor die häufigere schwache', () => {
    const g = [...many(40, 'sicilian', 'black'), ...many(20, 'caro', 'black')];
    expect(run(g, 'e4', evalsFor({ sicilian: 90, caro: -20 }))).toMatchObject([{ pack: 'caro-kann', reason: 'solide' }, { pack: 'basis-sicilian', reason: 'schwach' }]);
    // Läuft die häufigere gut, bleibt es bei ihr
    expect(run(g, 'e4', evalsFor({ sicilian: 0, caro: -200 }))).toMatchObject([{ pack: 'basis-sicilian', reason: 'solide' }]);
  });

  it('urteilt erst, wenn fast alle Stellungen geprüft sind', () => {
    const other = 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 h4 h6 Nf3 Nd7 h5 Bh7 Bd3 Bxd3 Qxd3 e6 Bd2';
    const g = [...many(15, 'caro', 'black'), ...many(15, other, 'black')];
    expect(run(g, 'e4', evalsFor({ caro: 90 }))[0].reason).toBe('offen');
    expect(run(g, 'e4', evalsFor({ caro: 90, [other]: 90 }))[0].reason).toBe('schwach');
  });

  it('hält eine Handvoll Partien nicht für ein Urteil', () => {
    const [f] = run([...many(8, 'italian', 'white', 0), ...many(12, 'sicilian', 'white')], 'white', evalsFor({ italian: -300 }));
    expect(f).toMatchObject({ pack: 'basis-italian' });
    expect(['wenig', 'gewohnheit']).toContain(f.reason);
    expect(run(many(6, 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4', 'white'), 'white')).toMatchObject([{ pack: 'basis-scotch', reason: 'wenig', n: 6 }]);
  });

  it('nimmt sonst den üblichen ersten Zug', () => {
    const [w] = run(many(20, 'sicilian', 'white'), 'white');
    expect(w).toMatchObject({ pack: 'basis-italian', reason: 'gewohnheit', habit: { san: 'e4', n: 20, total: 20 } });
    expect(fitText(w).text).toContain('Du beginnst meist mit 1.e4 (20 von 20 Partien)');
    const [b] = run(many(20, 'italian', 'black'), 'e4');
    expect(b).toMatchObject({ pack: 'basis-petrov', reason: 'gewohnheit' });
    expect(fitText(b).text).toContain('Auf 1.e4 antwortest du meist mit 1…e5');
  });

  it('verwechselt die Wahl des Gegners nicht mit der eigenen', () => {
    // Weiß gegen Sizilianisch, Schwarz gegen London und Italienisch: nichts davon hast du dir ausgesucht
    expect(run(many(40, 'sicilian', 'white'), 'white').some((f) => f.opening || f.pack === 'basis-sicilian')).toBe(false);
    expect(run(many(40, 'london', 'black'), 'd4')).toMatchObject([{ pack: 'basis-slav', reason: 'gewohnheit' }]);
    expect(run(many(40, 'd4 e5 dxe5 Nc6 Nf3', 'white'), 'white')).toMatchObject([{ pack: 'london', reason: 'gewohnheit' }]);
  });

  it('zählt Kurse gegen Gegnerzüge mit, ohne sie vorzuschlagen', () => {
    const g = many(40, 'd4 e5 dxe5 Nc6 Nf3', 'white');
    expect(tally(g, packs, 'white').played).toMatchObject([{ pack: 'basis-englund-contra', n: 40 }]);
    expect(tally(many(40, 'london', 'black'), packs, 'd4').played).toMatchObject([{ pack: 'basis-anti-london', n: 40 }]);
  });

  it('kennt die Moderne Verteidigung in beiden Situationen, zählt aber getrennt', () => {
    const g = [...many(25, 'modern4', 'black'), ...many(30, 'caro', 'black'), ...many(3, 'e4 g6 d4 Bg7', 'black')];
    expect(run(g, 'd4')).toMatchObject([{ pack: 'basis-modern', n: 25, reason: 'offen' }]);
    expect(run(g, 'e4')).toMatchObject([{ pack: 'caro-kann', n: 30 }]);
  });

  it('findet einen Kurs auch, wenn er vom Grundkurs zum ausgearbeiteten geworden ist', () => {
    const full = [...curated, slav as unknown as Pack];
    const all = [...full, ...supersede(full, GUIDES.map(guidePack)).basis];
    expect(all.some((p) => p.id === 'basis-slav')).toBe(false);
    // als Tipp ohne Partien und als üblicher erster Zug
    expect(run([], 'd4', undefined, all)).toMatchObject([{ pack: 'slav', reason: 'einstieg' }]);
    expect(run(many(40, 'london', 'black'), 'd4', undefined, all)).toMatchObject([{ pack: 'slav', reason: 'gewohnheit' }]);
    // aus eigenen Partien; der Kurs beginnt schon nach 1.d4 d5, das Abgelehnte Damengambit zählt trotzdem nicht dazu
    expect(run(many(30, 'slavWhite', 'black'), 'd4', undefined, all)).toMatchObject([{ pack: 'slav', n: 30 }]);
    expect(tally(many(30, 'qgd', 'black'), all, 'd4').played).toMatchObject([{ pack: 'basis-qgd', n: 30 }]);
  });

  it('zählt Slawisch mit Weiß als Damengambit', () => {
    expect(run([...many(16, 'slavWhite', 'white'), ...many(5, 'london', 'white')], 'white')).toMatchObject([{ pack: 'basis-queens-gambit', n: 16 }]);
  });

  it('nennt auch eine Eröffnung, für die es noch keinen Kurs gibt', () => {
    const g = [...many(30, 'philidor', 'black'), ...many(6, 'caro', 'black')];
    const [f] = run(g, 'e4');
    expect(f.pack).toBeUndefined();
    expect(f.opening).toMatchObject({ name: 'Philidor Defense', sans: ['e4', 'e5', 'Nf3', 'd6'] });
    // Sobald es einen eigenen Kurs dafür gibt, wird der vorgeschlagen
    const auto = { ...guidePack(GUIDES.find((x) => x.id === 'petrov')!), id: 'auto-black-philidor', origin: 'automatisch' as const, nameEn: 'Philidor Defense', start: ['e4', 'e5', 'Nf3', 'd6'] };
    expect(run(g, 'e4', undefined, [...packs, auto])).toMatchObject([{ pack: 'auto-black-philidor', n: 30 }]);
  });

  it('übergeht seltene Versuche neben einer festen Gewohnheit', () => {
    const g = [...many(200, 'italian', 'black'), ...many(20, 'sicilian', 'black')];
    expect(run(g, 'e4')).toMatchObject([{ pack: 'basis-petrov', reason: 'gewohnheit' }]);
  });

  it('nimmt alle Partien, wenn die Auswahl fast leer ist', () => {
    const all = many(50, 'caro', 'black');
    expect(baseGames(all.slice(0, 3), all)).toMatchObject({ everything: true, games: { length: 50 } });
    expect(baseGames(all.slice(0, 30), all)).toMatchObject({ everything: false, games: { length: 30 } });
    expect(baseGames(all, all)).toMatchObject({ everything: true });
    expect(baseGames([], [])).toMatchObject({ games: [] });
  });

  it('jeder Kurs aus den festen Listen existiert und passt an seinen Platz', () => {
    const lines: Record<MainSlot, Record<string, string>> = {
      white: { e4: 'e4 c5 Nf3', d4: 'd4 b5 e4', c4: 'c4 e5 Nc3' },
      e4: { e5: 'e4 e5 Nf3 Nc6 Bb5', c5: 'e4 c5', e6: 'e4 e6', c6: 'e4 c6', d5: 'e4 d5', d6: 'e4 d6', g6: 'e4 g6' },
      d4: { d5: 'd4 d5 Bf4', f5: 'd4 f5', Nf6: 'd4 Nf6 Bf4', g6: 'd4 g6' },
    };
    for (const slot of MAIN)
      for (const [mv, l] of Object.entries(lines[slot])) {
        const [f] = run(many(12, l, slot === 'white' ? 'white' : 'black'), slot);
        expect(f.pack, `${slot} ${mv}`).toBeDefined();
        const p = byId.get(f.pack!)!;
        expect(suits(p, slot), `${slot} ${mv}`).toBe(true);
        expect(p.lines.some((x) => x.sans[slot === 'white' ? 0 : 1] === mv), `${slot} ${mv} → ${p.id}`).toBe(true);
      }
  });

  it('Texte haben für einzelne und tausende Partien die richtige Form', () => {
    const texts = (['stark', 'solide', 'spaeter', 'offen', 'schwach', 'wenig'] as const).map((reason) => fitText({ slot: 'white', reason, n: 1251, score: 51.4 }).text);
    for (const t of texts) expect(t).toContain('1.251 deiner Partien');
    expect(texts[3]).toContain('51 % der Punkte');
  });
});
