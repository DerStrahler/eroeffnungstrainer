import { describe, expect, it } from 'vitest';
import { START, walk } from '../src/lib/chess';
import { ECHO_MAX, answerTo, counts, freeId, freshGames, moveKey, movesMet, openMoves, rankFor, removeLine, repairIds, rerank, timesMet, trimEcho, withTc } from '../src/lib/echo';
import type { Pack, PackLine } from '../src/lib/pack';
import { echoGame, indexPack, learnOrder, type EchoItem } from '../src/lib/repertoire';
import type { Color, Game, TimeClass } from '../src/lib/types';

const NOW = Date.UTC(2026, 11, 26, 12);
const DAY = 86400e3;
const line = (id: string, sans: string, parent: string | null = null, extra: Partial<PackLine> = {}): PackLine => ({ id, name: id, parent, sans: sans.split(' '), priority: 1, notes: [], plan: '', ...extra });
const pack = (lines: PackLine[], side: Color = 'white'): Pack => ({
  schema: 1, id: 'london', name: 'London-System', nameEn: 'London System', side, origin: 'kuratiert', start: ['d4'], eco: [], puzzleTags: [], summary: '', ideas: [], lines, traps: [], videos: [], sources: [], updated: '2026-12-26',
});
let nr = 0;
const game = (sans: string, ago = 1, tc: TimeClass = 'blitz', color: Color = 'white'): Game => {
  const s = sans.split(' ');
  return { id: `g${++nr}`, user: 'x', url: '', t: NOW - ago * DAY, tc, base: 180, color, score: 1, reason: '', my: 1000, opp: 1000, oppName: 'Gegner', plies: s.length, sans: s, ucis: walk(s).map((x) => x.uci), epds: [START, ...walk(s).map((x) => x.epd)], spent: [] };
};
const MAIN = line('haupt', 'd4 d5 Bf4 Nf6 e3 e6 Nf3');
const base = pack([MAIN]);
const echoOf = (p: Pack, g: Game) => echoGame(p, g)!;

describe('Welche Partien zählen', () => {
  const games = [game('d4 d5', 1, 'bullet'), game('d4 d5', 2, 'blitz'), game('d4 d5', 3, 'rapid'), game('d4 d5', 30, 'blitz')];
  it('nimmt nur gewählte Bedenkzeiten und höchstens drei Wochen alte Partien', () => {
    const r = freshGames(games, ['blitz', 'rapid', 'daily'], {}, 0, NOW);
    expect(r.fresh.map((g) => g.id)).toEqual([games[1].id, games[2].id]);
    expect(r.seen).toEqual({ bullet: 0, blitz: games[1].t, rapid: games[2].t, daily: 0 });
  });
  it('holt übersprungene Partien nach, sobald ihre Bedenkzeit wieder zählt, und wertet keine zweimal aus', () => {
    const a = freshGames(games, ['blitz', 'rapid'], {}, 0, NOW);
    const b = freshGames(games, ['bullet', 'blitz', 'rapid'], a.seen, NOW, NOW);
    expect(b.fresh.map((g) => g.id)).toEqual([games[0].id]);
    expect(freshGames(games, ['bullet', 'blitz', 'rapid'], b.seen, NOW, NOW).fresh).toEqual([]);
  });
  it('übernimmt den Stand aus alpha 1.2.2 für jede Bedenkzeit', () => {
    const r = freshGames(games, ['blitz', 'rapid'], {}, games[2].t, NOW);
    expect(r.fresh.map((g) => g.id)).toEqual([games[1].id]);
    expect(r.seen.bullet).toBe(games[2].t);
    // Bullet später eingeschaltet: nur was seit dem alten Stand dazukam
    expect(freshGames(games, ['bullet'], r.seen, NOW, NOW).fresh.map((g) => g.id)).toEqual([games[0].id]);
  });
  it('trägt die Bedenkzeit bei alten Einträgen nach und lässt unbekannte sichtbar', () => {
    const g = game('d4 d5 Bf4 c5', 1, 'bullet');
    const { tc: _, ...old } = echoOf(base, g);
    const [a, b] = withTc([old, { ...old, id: 'weg', game: 'weg' }], [g]);
    expect(a.tc).toBe('bullet');
    expect([counts(a, ['blitz']), counts(b, ['blitz'])]).toEqual([false, true]);
  });
  it('ausgeblendete Einträge verdrängen keine sichtbaren', () => {
    const e = (i: number, tc: TimeClass): EchoItem => ({ ...echoOf(base, game('d4 d5 Bf4 c5', 1, tc)), id: `${tc}${i}`, t: NOW - i });
    const all = [...Array.from({ length: ECHO_MAX + 20 }, (_, i) => e(i, 'bullet')), ...Array.from({ length: ECHO_MAX + 20 }, (_, i) => e(1000 + i, 'blitz'))];
    const out = trimEcho(all, ['blitz']);
    expect(out.filter((x) => x.tc === 'blitz')).toHaveLength(ECHO_MAX);
    expect(out.filter((x) => x.tc === 'bullet')).toHaveLength(ECHO_MAX);
    expect(out.find((x) => x.tc === 'blitz')!.id).toBe('blitz1000');
  });
});

describe('Neue Gegnerzüge', () => {
  it('zählt, was deine Gegner in einer Stellung gespielt haben, nur mit deiner Farbe und gewählten Bedenkzeit', () => {
    const games = [game('d4 d5 Bf4 h5'), game('d4 d5 Bf4 h5'), game('d4 d5 Bf4 a6'), game('d4 d5 Bf4 a5', 1, 'bullet'), game('d4 d5 Bf4 c5', 1, 'blitz', 'black'), game('d4 d5 Bf4')];
    const epd = walk(['d4', 'd5', 'Bf4']).at(-1)!.epd;
    expect([...movesMet(games, 'white', ['blitz'], epd)]).toEqual([['h5', 2], ['a6', 1]]);
  });
  it('meldet eine bloße Zugumstellung nicht als neu', () => {
    // 1…Nf6 2.Bf4 d5 führt in dieselbe Stellung wie 1…d5 2.Bf4 Nf6; 1…Nf6 ist hier bekannt, 2…d5 nicht
    const p = pack([MAIN, line('indisch', 'd4 Nf6 Bf4 g6 e3', 'haupt')]);
    expect(echoOf(p, game('d4 Nf6 Bf4 d5 e3 e6 Nf3'))).toMatchObject({ kind: 'gehalten', san: 'Nf3' });
    expect(echoOf(p, game('d4 Nf6 Bf4 d5 e3 c5 c3'))).toMatchObject({ kind: 'neuland', san: 'c5', ply: 5 });
  });
  it('nennt jeden offenen Zug einmal und lässt beantwortete, entfernte und nicht gezählte weg', () => {
    const a = echoOf(base, game('d4 d5 Bf4 c5'));
    const b = echoOf(base, game('d4 d5 Bf4 c5', 2));
    const c = echoOf(base, game('d4 d5 Bf4 Bf5', 3));
    const d = echoOf(base, game('d4 d5 Bf4 e6', 4, 'bullet'));
    const held = echoOf(base, game('d4 d5 Bf4 Nf6 e3 e6 Nf3'));
    const open = (packs: Pack[], skip: string[] = []) => openMoves([held, a, b, c, d], packs, ['blitz'], skip).map((e) => e.id);
    expect(open([base])).toEqual([a.id, c.id]);
    expect(open([base], [moveKey('london', c.epd, 'Bf5')])).toEqual([a.id]);
    expect(open([pack([MAIN, line('x', 'd4 d5 Bf4 c5 e3', 'haupt')])])).toEqual([c.id]);
    expect(open([])).toEqual([]);
  });
  it('kennt die Antwort, sobald es einen Ast gibt', () => {
    const e = echoOf(base, game('d4 d5 Bf4 c5'));
    expect(answerTo(base, e)).toBeUndefined();
    expect(answerTo(pack([MAIN, line('x', 'd4 d5 Bf4 c5 e3', 'haupt')]), e)).toBe('e3');
  });
  it('stuft einmalige Züge als Vertiefung ein und wertet sie auf, wenn sie wiederkommen', () => {
    const g = [game('d4 d5 Bf4 c5'), game('d4 d5 Bf4 c5', 2, 'bullet'), game('d4 d5 Bf4 c5', 2, 'blitz', 'black')];
    const e = echoOf(base, g[0]);
    expect(timesMet(g, 'white', ['blitz'], e.epd, 'c5')).toBe(1);
    expect(timesMet(g, 'white', ['blitz', 'bullet'], e.epd, 'c5')).toBe(2);
    expect([rankFor(1), rankFor(2)]).toEqual([3, 2]);
    const lines = [line('echo-3-c5', 'd4 d5 Bf4 c5 e3', 'haupt', { priority: 3, notes: [{ ply: 3, text: '' }] }), line('fremd', 'd4 d5 Bf4 c5 e3', 'haupt', { priority: 3 })];
    expect(rerank(lines, 'white', g, ['blitz'])).toBe(lines);
    expect(rerank(lines, 'white', g, ['blitz', 'bullet']).map((l) => l.priority)).toEqual([2, 3]);
  });
  it('lernt einmalige Züge erst nach den Kursvarianten', () => {
    const p = pack([MAIN, line('kurs', 'd4 d5 Bf4 e6 e3', 'haupt', { priority: 2, share: 5 }), line('echo-3-c5', 'd4 d5 Bf4 c5 e3', 'haupt', { priority: 3 })]);
    expect(learnOrder(p).map((l) => l.id)).toEqual(['haupt', 'kurs', 'echo-3-c5']);
  });
});

describe('Eigene Äste', () => {
  it('vergibt freie IDs und repariert doppelte', () => {
    expect(freeId('echo-5-c5', ['haupt'])).toBe('echo-5-c5');
    expect(freeId('echo-5-c5', ['echo-5-c5', 'echo-5-c5-2'])).toBe('echo-5-c5-3');
    const ok = [line('a', 'd4'), line('b', 'd4')];
    expect(repairIds(ok)).toBe(ok);
    expect(repairIds([line('a', 'd4'), line('a', 'd4 d5'), line('a-2', 'd4 c5')]).map((l) => l.id)).toEqual(['a', 'a-2', 'a-2-2']);
  });
  it('entfernt einen Ast mit seinen Stellungen und merkt sich den Gegnerzug', () => {
    const own = [line('echo-3-c5', 'd4 d5 Bf4 c5 e3 Nc6 Nf3', 'haupt')];
    const p = pack([MAIN, ...own]);
    const r = removeLine(p, own, 'echo-3-c5')!;
    const at = (n: number) => indexPack(p).lines[1].epds[n];
    expect(r.extra).toEqual([]);
    expect(r.gone.map((x) => x.epd)).toEqual([at(4), at(6)]);
    expect(r.skip).toBe(moveKey('london', at(3), 'c5'));
    expect(removeLine(p, own, 'haupt')).toBeNull();
  });
  it('hängt Abzweigungen an den Elternast und behält, was sie noch brauchen', () => {
    const own = [line('echo-3-c5', 'd4 d5 Bf4 c5 e3 Nc6 Nf3', 'haupt'), line('echo-5-Qb6', 'd4 d5 Bf4 c5 e3 Qb6 Nc3', 'echo-3-c5')];
    const p = pack([MAIN, ...own]);
    const r = removeLine(p, own, 'echo-3-c5')!;
    const at = (n: number) => indexPack(p).lines[1].epds[n];
    expect(r.extra).toEqual([{ ...own[1], parent: 'haupt' }]);
    // 3…c5 und die Antwort 4.e3 stehen noch im zweiten Ast, weg ist nur 4…Nc6 mit 5.Nf3
    expect(r.gone.map((x) => x.epd)).toEqual([at(6)]);
    expect(r.skip).toBe(moveKey('london', at(5), 'Nc6'));
  });
});
