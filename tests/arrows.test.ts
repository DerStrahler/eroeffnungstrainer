import { describe, expect, it } from 'vitest';
import london from '../src/data/packs/london.json';
import { needsArrows, promisedMove, withArrows, type ArrowDeps } from '../src/lib/arrows';
import { START, after, playSan, posFrom, walk } from '../src/lib/chess';
import type { Pack, PackLine } from '../src/lib/pack';
import { linePlan } from '../src/lib/replies';
import type { Color, Line } from '../src/lib/types';

const L = london as Pack;
const epdOf = (sans: string) => walk(sans.split(' ')).at(-1)?.epd ?? START;
/** SAN-Züge mit Werten aus Sicht von Weiß → Zugliste von Stockfish */
const rate = (epd: string, moves: Record<string, number>): Line[] => Object.entries(moves).map(([san, cp]) => ({ uci: playSan(posFrom(epd), san)!.uci, cp, pv: [] }));
const line = (id: string, sans: string, over: Partial<PackLine> = {}): PackLine => ({ id, name: id, parent: null, sans: sans.split(' '), priority: 2, notes: [], plan: '', ...over });
const pack = (lines: PackLine[], side: Color = 'white'): Pack => ({ ...L, side, start: [], lines });
/** Stockfish aus einer Tabelle: Zugfolge → Züge mit Wert. Unbekannte Stellungen: ein beliebiger Zug mit Wert 0 */
const deps = (table: Record<string, Record<string, number>>, over: Partial<ArrowDeps> = {}): ArrowDeps & { asked: string[] } => {
  const map = new Map(Object.entries(table).map(([sans, m]) => [epdOf(sans), rate(epdOf(sans), m)]));
  const asked: string[] = [];
  return { asked, lines: async (epd) => (asked.push(epd), map.get(epd) ?? []), book: async () => [], met: () => new Map(), ...over };
};

const BASE = 'd4 d5 Bf4 h5 e3';

describe('Antworten in der Endstellung', () => {
  it('fasst Gegnerzüge mit derselben guten Antwort zu einer Farbe zusammen', async () => {
    const d = deps({
      [BASE]: { Nf6: 40, e6: 45, c5: 50 },
      [`${BASE} Nf6`]: { Nf3: 45, h3: 40 },
      [`${BASE} e6`]: { Bd3: 50, Nf3: 40 },
      [`${BASE} c5`]: { dxc5: 90, Nf3: 20 },
    });
    const r = await withArrows(pack([line('echo-3-h5', BASE)]), line('echo-3-h5', BASE), d);
    expect(r.replies).toEqual([
      { on: ['Nf6', 'e6'], play: ['Nf3'] },
      { on: ['c5'], play: ['dxc5'] },
    ]);
    const p = linePlan(r)!;
    expect(p.now.map((g) => [g.tone, g.on.length])).toEqual([[0, 2], [1, 1]]);
  });
  it('nimmt keinen Zug, der deutlich schlechter ist, auch wenn er gegen alles passen würde', async () => {
    const d = deps({ [BASE]: { Nf6: 40, c5: 50 }, [`${BASE} Nf6`]: { Nf3: 45 }, [`${BASE} c5`]: { dxc5: 90, Nf3: 59 } });
    const r = await withArrows(pack([]), line('x', BASE), d);
    expect(r.replies!.find((g) => g.on.includes('c5'))!.play).toEqual(['dxc5']);
  });
  it('zieht das Matt jedem anderen Zug vor', async () => {
    const f = 'e4 e5 Bc4 Nc6 Qh5';
    const d = deps({ [f]: { Nf6: 300, g6: 0 }, [`${f} g6`]: { Qf3: 10 } });
    const orig = d.lines;
    d.lines = async (epd) => (epd === epdOf(`${f} Nf6`) ? [{ uci: 'h5f7', mate: 1, pv: [] }, ...rate(epd, { Qf3: 500 })] : orig(epd));
    // Nf6 ist als Zug aus deinen Partien dabei, obwohl Stockfish ihn für einen Fehler hält
    d.met = () => new Map([['Nf6', 3]]);
    const r = await withArrows(pack([]), line('x', f), d);
    expect(r.replies![0]).toEqual({ on: ['Nf6'], play: ['Qxf7'], why: 'das war ein Fehler, du stehst danach klar besser' });
  });
  it('nennt das Zurückschlagen beim Namen und rechnet für Schwarz andersherum', async () => {
    const f = 'e4 c6 d4 d5';
    const d = deps({ [f]: { exd5: 30, Nc3: 40 }, [`${f} exd5`]: { cxd5: 30, Qxd5: 80 }, [`${f} Nc3`]: { dxe4: 40 } });
    const r = await withArrows(pack([], 'black'), line('x', f), d);
    expect(r.replies).toContainEqual({ on: ['exd5'], play: ['cxd5'], why: 'schlägt zurück' });
    expect(r.replies).toContainEqual({ on: ['Nc3'], play: ['dxe4'] });
  });
  it('nimmt Meisterzüge und Züge aus deinen Partien dazu, seltene Meisterzüge nicht', async () => {
    const d = deps({ [BASE]: { Nf6: 40 }, [`${BASE} Nf6`]: { Nf3: 40 }, [`${BASE} c6`]: { Nf3: 60 }, [`${BASE} g6`]: { Nf3: 60 }, [`${BASE} a6`]: { Nf3: 60 } }, {
      book: async (epd) => (epd === epdOf(BASE) ? [{ uci: 'c7c6', share: 0.4 }, { uci: 'g7g6', share: 0.01 }] : []),
      met: (epd) => (epd === epdOf(BASE) ? new Map([['a6', 1]]) : new Map()),
    });
    const r = await withArrows(pack([]), line('x', BASE), d);
    expect(r.replies!.flatMap((g) => g.on).sort()).toEqual(['Nf6', 'a6', 'c6']);
  });
  it('zeigt höchstens vier Farben', async () => {
    const own: Record<string, string> = { Nf6: 'Nf3', e6: 'Bd3', c5: 'dxc5', c6: 'Nd2', g6: 'h3', a6: 'c4' };
    const d = deps({ [BASE]: Object.fromEntries(Object.keys(own).map((s) => [s, 40])), ...Object.fromEntries(Object.entries(own).map(([s, a]) => [`${BASE} ${s}`, { [a]: 50 }])) }, { met: () => new Map(Object.keys(own).map((s) => [s, 1])) });
    const r = await withArrows(pack([]), line('x', BASE), d);
    expect(r.replies).toHaveLength(4);
  });
  it('merkt sich auch, dass es keine Antworten gibt, und meldet einen Ausfall weiter', async () => {
    const r = await withArrows(pack([]), line('x', BASE), deps({}));
    expect(r.replies).toEqual([]);
    expect(needsArrows(r)).toBe(false);
    expect(needsArrows(line('x', BASE))).toBe(true);
    await expect(withArrows(pack([]), line('x', BASE), deps({}, { lines: () => Promise.reject(new Error('aus')) }))).rejects.toThrow('aus');
  });
});

describe('Direkt nach dem neuen Gegnerzug', () => {
  const FULL = `${BASE} Nf6 Nf3`;
  const own = line('echo-3-h5', FULL, { notes: [{ ply: 3, text: 'Diesen Zug hat Anna in deiner Partie gespielt.' }] });
  const table = {
    [FULL]: { c5: 40 }, [`${FULL} c5`]: { c3: 40 },
    [BASE]: { Nf6: 40, c5: 45, e6: 50 }, [`${BASE} Nf6`]: { Nf3: 40 }, [`${BASE} c5`]: { c3: 45 }, [`${BASE} e6`]: { Bd3: 50 },
  };
  it('gibt es Pfeile für die anderen Gegnerzüge an der frühen Stelle', async () => {
    const r = await withArrows(pack([own]), own, deps(table));
    expect(r.replies).toEqual([
      { on: ['c5'], play: ['c3'] },
      { on: ['c5'], play: ['c3'], at: 5 },
      { on: ['e6'], play: ['Bd3'], at: 5 },
    ]);
    expect(linePlan(r)!.other.map((g) => g.instead)).toEqual(['Nf6', 'Nf6']);
  });
  it('lässt aus, was schon eine eigene Variante hat', async () => {
    const r = await withArrows(pack([own, line('mit-e6', `${BASE} e6 c4`)]), own, deps(table));
    expect(r.replies!.filter((g) => g.at === 5).flatMap((g) => g.on)).toEqual(['c5']);
  });
  it('gibt es bei Kursvarianten nur in der Endstellung', async () => {
    const r = await withArrows(pack([]), line('v1', FULL), deps(table));
    expect(r.replies!.every((g) => g.at === undefined)).toBe(true);
  });
  it('setzt bei Ästen aus älteren Versionen die Begründung an den Zug', async () => {
    const old = { ...own, plan: 'e3 passt zu deiner Eröffnung und ist laut Stockfish fast so gut wie c4. Danach spielst du nach den Ideen der Eröffnung weiter.' };
    const r = await withArrows(pack([old]), old, deps(table));
    expect(r.plan).toBe('');
    expect(r.notes).toEqual([...own.notes, { ply: 4, text: 'e3 passt zu deiner Eröffnung und ist laut Stockfish fast so gut wie c4.' }]);
    // Ein eigener Text bleibt stehen
    expect((await withArrows(pack([own]), { ...own, plan: 'Mein Plan.' }, deps(table))).plan).toBe('Mein Plan.');
  });
});

describe('Kein Widerspruch zwischen Kurs, Pfeilen und Ästen', () => {
  it('übernimmt die Antwort, die eine andere Variante schon spielt', async () => {
    const d = deps({ [BASE]: { Nf6: 40 }, [`${BASE} Nf6`]: { c4: 90, Nf3: 40 } });
    const r = await withArrows(pack([line('kurs', `${BASE} Nf6 h4`)]), line('x', BASE), d);
    expect(r.replies).toEqual([{ on: ['Nf6'], play: ['h4'] }]);
  });
  it('übernimmt die Antwort aus den Pfeilen einer anderen Variante', () => {
    const p = pack([line('a', BASE, { replies: [{ on: ['c5'], play: ['c3', 'dxc5'] }, { at: 3, on: ['a5'], play: ['h3'] }] })]);
    expect(promisedMove(p, epdOf(BASE), 'c5')).toBe('c2c3');
    expect(promisedMove(p, epdOf('d4 d5 Bf4'), 'a5')).toBe('h2h3');
    expect(promisedMove(p, epdOf(BASE), 'e6')).toBeUndefined();
    expect(promisedMove(p, epdOf(BASE), 'Qxh9')).toBeUndefined();
  });
  it('hält in den ausgearbeiteten Kursen, was die Pfeile zeigen', () => {
    for (const l of L.lines)
      for (const g of linePlan(l)?.now ?? [])
        for (const m of g.on) {
          const uci = promisedMove(L, g.epd, m.san)!;
          expect(after(after(g.epd, m.uci)!.epd, uci), `${l.id} ${m.san}`).toBeTruthy();
        }
  });
});
