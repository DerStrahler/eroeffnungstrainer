import { describe, expect, it } from 'vitest';
import { gamesOf } from '../src/lib/analysis';
import { START, walk } from '../src/lib/chess';
import { GUIDES } from '../src/lib/guides';
import type { Pack } from '../src/lib/pack';
import {
  dayKey,
  dailyPlan,
  dueQueue,
  inPacks,
  echoGame,
  growthEvents,
  guidePack,
  indexPack,
  inferParents,
  learnOrder,
  lineState,
  nextLine,
  slotOf,
  snapshotOf,
  streakOf,
  treeModel,
} from '../src/lib/repertoire';
import { STEPS, cardId } from '../src/lib/srs';
import type { Card, Game } from '../src/lib/types';
import sample from './fixtures/pack-sample.json';
import caroPack from '../src/data/packs/caro-kann.json';

const pack = sample as Pack;
const NOW = Date.UTC(2026, 11, 21, 12);

function card(epd: string, box: number, due = NOW + 86400e3): Card {
  return { id: cardId('white', epd), color: 'white', epd, line: [], source: 'kurs', opening: '', best: indexPack(pack).mine.get(epd)?.uci ?? '', bestSan: '', box, due, reps: box, lapses: 0, added: 0 };
}
const own = (id: string) => indexPack(pack).lines.find((l) => l.line.id === id)!.own;
const withCards = (epds: string[], box: number, due?: number) => new Map(epds.map((e) => [cardId('white', e), card(e, box, due)]));

function game(sans: string[], color: 'white' | 'black' = 'white'): Game {
  const steps = walk(sans);
  return {
    id: 'g1', user: 'x', url: 'https://example.org/g1', t: NOW, tc: 'rapid', base: 600, color, score: 1, reason: '', my: 1200, opp: 1200, oppName: 'Gegner',
    plies: sans.length, sans, ucis: steps.map((s) => s.uci), epds: [START, ...steps.map((s) => s.epd)], spent: sans.map(() => -1),
  };
}

describe('Paket-Index', () => {
  it('kennt deinen Zug je Stellung und die abgedeckten Gegnerzüge', () => {
    const ix = indexPack(pack);
    expect(ix.lines).toHaveLength(2);
    expect(ix.mine.get(START)?.san).toBe('d4');
    const afterD4 = walk(['d4']).at(-1)!.epd;
    expect([...ix.theirs.get(afterD4)!]).toEqual(['d5']);
    // Stamm: 5 eigene Züge (d4 Bf4 e3 Nf3 c3), Abzweig: 6
    expect(own('stamm')).toHaveLength(5);
    expect(own('qb6')).toHaveLength(6);
    expect(ix.lines[1].fork).toBe(5);
  });
  it('ordnet Pakete den Plätzen im Repertoire zu', () => {
    expect(slotOf(pack)).toBe('white');
    expect(slotOf({ side: 'black', start: ['e4', 'c6'] })).toBe('e4');
    expect(slotOf({ side: 'black', start: ['d4', 'f5'] })).toBe('d4');
    expect(slotOf({ side: 'black', start: ['c4'] })).toBe('andere');
  });
});

describe('Stufen', () => {
  it('Knospe ohne Karten, Wächst bei Teilwissen, dann Bronze, Silber, Gold nach Abständen', () => {
    const info = indexPack(pack).lines[0];
    expect(lineState(info, 'white', new Map(), NOW).stage).toBe('knospe');
    // Startzüge (1.d4 d5 2.Bf4) teilen alle Varianten und lassen allein nichts wachsen
    const start = info.own.filter((e) => !info.seg.includes(e));
    expect(start.length).toBe(2);
    expect(lineState(info, 'white', withCards(start, 3), NOW).stage).toBe('knospe');
    const part = withCards(info.seg.slice(0, 2), 1);
    expect(lineState(info, 'white', part, NOW)).toMatchObject({ stage: 'lernend', known: 2 });
    expect(lineState(info, 'white', withCards(info.own, 1), NOW).stage).toBe('bronze');
    expect(lineState(info, 'white', withCards(info.own, 3), NOW).stage).toBe('silber');
    expect(lineState(info, 'white', withCards(info.own, 6), NOW)).toMatchObject({ stage: 'gold', progress: 1 });
    // Eine nicht bestandene erste Abfrage (Stufe 0) ist noch keine Bronze
    expect(lineState(info, 'white', withCards(info.own, 0), NOW).stage).toBe('lernend');
  });
  it('zählt fällige Stellungen', () => {
    const info = indexPack(pack).lines[0];
    expect(lineState(info, 'white', withCards(info.own, 3, NOW - 1), NOW).due).toBe(3);
  });
  it('Gold braucht echte Abstände: die Stufen liegen mindestens 7 und 35 Tage auseinander', () => {
    expect(STEPS[3]).toBeGreaterThanOrEqual(7 * 86400e3);
    expect(STEPS[5]).toBeGreaterThanOrEqual(35 * 86400e3);
  });
});

describe('Baum und Wachstum', () => {
  it('baut den Baum aus den Varianten', () => {
    const m = treeModel(pack, new Map(), NOW);
    expect(m.branches.map((b) => [b.id, b.parent, b.fork, b.plies])).toEqual([
      ['stamm', null, 0, 9],
      ['qb6', 'stamm', 5, 11],
    ]);
  });
  it('meldet Spross, Stufe und Gießen, aber nichts beim ersten Ansehen', () => {
    const before = treeModel(pack, withCards(own('stamm'), 1, NOW - 1), NOW);
    expect(growthEvents(undefined, before)).toEqual([]);
    const snap = snapshotOf(before);
    const cards = new Map([...withCards(own('stamm'), 3), ...withCards(own('qb6').slice(-1), 1)]);
    const ev = growthEvents(snap, treeModel(pack, cards, NOW));
    expect(ev).toEqual([
      { branch: 'stamm', kind: 'gegossen' },
      { branch: 'qb6', kind: 'spross', from: 'knospe', to: 'lernend' },
      { branch: 'stamm', kind: 'stufe', from: 'bronze', to: 'silber' },
    ]);
  });
});

describe('Lernreihenfolge und Wiederholung', () => {
  it('lernt Eltern vor Kindern und Pflicht zuerst', () => {
    expect(learnOrder(pack).map((l) => l.id)).toEqual(['stamm', 'qb6']);
    expect(nextLine(pack, new Map())?.id).toBe('stamm');
    expect(nextLine(pack, withCards(own('stamm'), 1))?.id).toBe('qb6');
  });
  it('nimmt Häufiges zuerst: bei der Caro-Kann 2.d4 vor 2.Nf3, tiefe Abzweige aber nie vor ihrer Elternvariante', () => {
    const caro = caroPack as unknown as Pack;
    const order = learnOrder(caro).map((l) => l.id);
    expect(order.slice(0, 2)).toEqual(['adv-haupt', 'z-haupt']);
    expect(new Set(order).size).toBe(caro.lines.length);
    const pos = new Map(order.map((id, i) => [id, i]));
    for (const l of caro.lines) {
      const p = caro.lines.find((x) => x.id === l.parent);
      if (!p) continue;
      let fork = 0;
      while (l.sans[fork] === p.sans[fork]) fork++;
      if (fork > 4 && p.priority <= l.priority) expect(pos.get(l.id)!, `${l.id} nach ${p.id}`).toBeGreaterThan(pos.get(p.id)!);
    }
    // Pflicht bleibt vor Wichtig
    const lastMust = Math.max(...caro.lines.filter((l) => l.priority === 1).map((l) => pos.get(l.id)!));
    const firstMore = Math.min(...caro.lines.filter((l) => l.priority > 1).map((l) => pos.get(l.id)!));
    expect(lastMust).toBeLessThan(firstMore);
  });
  it('setzt fällige Repertoirekarten vor andere fällige Karten derselben Eröffnung', () => {
    const other: Card = { ...card('x', 2, NOW - 5), id: 'white|x', source: 'fehler', wrongCount: 9, line: [...pack.start, 'zz'] };
    const mine = card(own('stamm')[2], 2, NOW - 1);
    const q = dueQueue([pack], new Map([[other.id, other], [mine.id, mine]]), 10, NOW);
    expect(q.map((c) => c.id)).toEqual([mine.id, other.id]);
  });
  it('nimmt Fehler aus anderen Eröffnungen nicht in die Tagesrunde', () => {
    const e4: Card = { ...card('y', 2, NOW - 5), id: 'white|y', source: 'fehler', wrongCount: 9, line: ['e4', 'e5', 'Nf3'] };
    const black: Card = { ...card('z', 2, NOW - 5), id: 'black|z', color: 'black', source: 'fehler', line: [...pack.start] };
    const mine = card(own('stamm')[2], 2, NOW - 1);
    const all = new Map([[e4.id, e4], [black.id, black], [mine.id, mine]]);
    expect(dueQueue([pack], all, 10, NOW).map((c) => c.id)).toEqual([mine.id]);
    expect(inPacks([pack], e4)).toBe(false);
    expect(inPacks([pack], { color: 'white', line: [...pack.start, 'e6'] })).toBe(true);
    // ohne gewählte Eröffnung bleibt es bei allen fälligen Karten
    expect(dueQueue([], all, 10, NOW)).toHaveLength(3);
  });
  it('lässt Karten pausierter Eröffnungen aus der Tagesrunde weg', () => {
    // Zweites Paket mit derselben Farbe und denselben ersten Zügen, aber einem Startzug mehr
    const more = [...pack.start, 'a6'];
    const rest: Pack = { ...pack, id: 'pause', start: more, lines: [{ ...pack.lines[0], id: 'p', parent: null, sans: walk([...more, 'a3']).map((s) => s.san) }] };
    const mine = card(own('stamm')[2], 2, NOW - 1);
    const near: Card = { ...card('n', 2, NOW - 5), id: 'white|n', source: 'fehler', line: [...pack.start, 'zz'] };
    const far: Card = { ...card('f', 2, NOW - 5), id: 'white|f', source: 'fehler', line: [...more, 'zz'] };
    const all = new Map([[mine.id, mine], [near.id, near], [far.id, far]]);
    const ids = (on: Pack[], off: Pack[]) => dueQueue(on, all, 10, NOW, off).map((c) => c.id).sort();
    expect(ids([pack, rest], [])).toEqual([far.id, mine.id, near.id].sort());
    // Der Fehler gehört zur genauer passenden Eröffnung, und die hat Pause
    expect(ids([pack], [rest])).toEqual([mine.id, near.id].sort());
    expect(ids([rest], [pack])).toEqual([far.id]);
    // Haben alle Pause, kommt nichts dran; ohne Repertoire bleibt es bei allen Karten
    expect(ids([], [pack, rest])).toEqual([]);
    expect(dailyPlan([], all, NOW, [pack, rest])).toEqual({ due: [], fresh: null });
    expect(ids([], [])).toHaveLength(3);
    // Eine Stellung, die eine aktive Eröffnung braucht, bleibt drin, auch wenn eine pausierte sie teilt
    expect(ids([pack], [{ ...pack, id: 'zwilling' }])).toContain(mine.id);
  });
  it('findet die Partien, aus denen eine Fehlerkarte stammt', () => {
    const g1 = { ...game(['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5']), id: 'a', t: NOW - 2000 };
    const g2 = { ...game(['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5']), id: 'b', t: NOW - 1000 };
    const other = { ...game(['e4', 'e5', 'Nf3', 'Nf6', 'd4']), id: 'c', t: NOW };
    const black = { ...game(['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5'], 'black'), id: 'd', t: NOW };
    const at = walk(['e4', 'e5', 'Nf3', 'Nf6']).at(-1)!.epd;
    const wrongUci = walk(['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5']).at(-1)!.uci;
    expect(gamesOf({ color: 'white', epd: at, wrongUci }, [g1, g2, other, black]).map((g) => g.id)).toEqual(['b', 'a']);
    expect(gamesOf({ color: 'white', epd: at }, [g1])).toEqual([]);
  });
});

describe('Pakete aus den Kursen von alpha 1.0', () => {
  it('jeder Kurs wird ein gültiges Paket mit Baum', () => {
    for (const g of GUIDES) {
      const p = guidePack(g);
      expect(p.lines.length).toBe(g.lines.length);
      expect(p.lines.filter((l) => l.parent === null)).toHaveLength(1);
      const ids = new Set(p.lines.map((l) => l.id));
      expect(ids.size).toBe(p.lines.length);
      for (const l of p.lines) if (l.parent) expect(ids.has(l.parent)).toBe(true);
      expect(indexPack(p).lines).toHaveLength(p.lines.length);
    }
  });
  it('findet Eltern über den längsten gemeinsamen Anfang', () => {
    expect(inferParents([{ sans: ['e4', 'e5'] }, { sans: ['e4', 'c5'] }, { sans: ['e4', 'e5', 'Nf3'] }])).toEqual([null, 0, 0]);
  });
});

describe('Partie-Echo', () => {
  it('erkennt Partien, die im Repertoire blieben', () => {
    const e = echoGame(pack, game(['d4', 'd5', 'Bf4', 'Nf6', 'e3', 'e6', 'Nf3', 'c5', 'c3', 'Nc6', 'Nbd2']));
    expect(e).toMatchObject({ kind: 'gehalten', ply: 8, san: 'c3' });
  });
  it('erkennt deine Abweichung mit dem richtigen Zug', () => {
    const e = echoGame(pack, game(['d4', 'd5', 'Bf4', 'Nf6', 'e3', 'e6', 'c4']));
    expect(e).toMatchObject({ kind: 'abgewichen', ply: 6, san: 'c4', expected: 'Nf3' });
  });
  it('erkennt Gegnerzüge, die das Paket nicht abdeckt', () => {
    const e = echoGame(pack, game(['d4', 'd5', 'Bf4', 'Bf5', 'e3']));
    expect(e).toMatchObject({ kind: 'neuland', ply: 3, san: 'Bf5' });
  });
  it('ignoriert Partien mit anderer Farbe oder anderer Eröffnung', () => {
    expect(echoGame(pack, game(['e4', 'e5']))).toBeNull();
    expect(echoGame(pack, game(['d4', 'd5'], 'black'))).toBeNull();
  });
});

describe('Serie mit Frostschutz', () => {
  const day = (n: number) => dayKey(NOW - n * 86400e3);
  const act = (...ago: number[]) => Object.fromEntries(ago.map((n) => [day(n), 10]));
  it('zählt aufeinanderfolgende Tage, heute bleibt offen', () => {
    expect(streakOf(act(3, 2, 1), NOW)).toMatchObject({ days: 3, todayDone: false });
    expect(streakOf(act(3, 2, 1, 0), NOW)).toMatchObject({ days: 4, todayDone: true });
  });
  it('ein verpasster Tag ohne Frostschutz beendet die Serie', () => {
    expect(streakOf(act(4, 3, 1), NOW).days).toBe(1);
  });
  it('nach 7 Tagen gibt es Frostschutz, der eine Lücke überbrückt', () => {
    const a = act(10, 9, 8, 7, 6, 5, 4, 2, 1);
    const s = streakOf(a, NOW);
    expect(s.days).toBe(9);
    expect(s.frozen).toEqual([day(3)]);
    expect(s.freezes).toBe(0);
  });
  it('zu wenig geübt zählt nicht als Übungstag', () => {
    expect(streakOf({ [day(1)]: 2 }, NOW).days).toBe(0);
  });
});

describe('Gleiche Stellung in mehreren Eröffnungen', () => {
  const d4 = walk(['d4'])[0].uci;
  const e4 = walk(['e4'])[0].uci;
  const startCard = (best: string, id = cardId('white', START)): Card => ({ ...card(START, 3), id, best });
  it('eine Karte mit einem anderen Zug zählt nicht für die Variante', () => {
    const x = indexPack(pack).lines[0];
    const epd = x.seg[0];
    const mine = x.moves.get(epd)!;
    const at = (best: string) => new Map([[cardId('white', epd), { ...card(epd, 3), best }]]);
    expect(mine).not.toBe('h2h3');
    expect(lineState(x, 'white', at('h2h3'), NOW).stage).toBe('knospe');
    expect(lineState(x, 'white', at(mine), NOW).known).toBe(1);
  });
  it('legt für den zweiten Zug derselben Stellung eine eigene Karte an', async () => {
    const { cardFor, cardIdFor, moveCardId } = await import('../src/lib/srs');
    const cards = new Map([[cardId('white', START), startCard(d4)]]);
    expect(cardIdFor(cards, 'white', START, d4)).toBe(cardId('white', START));
    expect(cardIdFor(cards, 'white', START, e4)).toBe(moveCardId('white', START, e4));
    expect(cardFor(cards, 'white', START, e4)).toBeUndefined();
    cards.set(moveCardId('white', START, e4), startCard(e4, moveCardId('white', START, e4)));
    expect(cardFor(cards, 'white', START, e4)?.best).toBe(e4);
    expect(cardFor(cards, 'white', START, d4)?.best).toBe(d4);
    expect(cardIdFor(new Map(), 'white', START, e4)).toBe(cardId('white', START));
  });
});
