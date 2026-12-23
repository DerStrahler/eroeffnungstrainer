import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { after, posFrom, squares, walk } from '../src/lib/chess';
import type { Pack } from '../src/lib/pack';
import { linePlan } from '../src/lib/replies';
import { indexPack, lineEndingAt, packCourse } from '../src/lib/repertoire';

const packs = readdirSync('src/data/packs').map((f) => JSON.parse(readFileSync(`src/data/packs/${f}`, 'utf8')) as Pack);
const pack = (id: string) => packs.find((p) => p.id === id)!;

describe('Antworten auf Gegnerzüge', () => {
  it('Beispiel 2.Lg5 gegen Holländisch: eine Farbe für ...Lg7, eine für ...h6', () => {
    const l = pack('leningrad-dutch').lines.find((x) => x.id === 'bg5')!;
    const p = linePlan(l)!;
    expect(p.now.map((g) => [g.tone, g.on.map((m) => m.san).join(' '), g.play.map((m) => m.san).join(' ')])).toEqual([
      [0, 'e3 Nf3 c4 Nd2 Nc3', 'Bg7'],
      [1, 'h4', 'h6'],
    ]);
    expect(p.now[1].play[0].uci).toBe('h7h6');
    expect(p.remember).toMatch(/e-Bauer/);
  });

  it('jede ausgearbeitete Variante zeigt Pfeile, und jeder Zug ist auf dem Brett möglich', () => {
    const bad: string[] = [];
    for (const p of packs)
      for (const l of p.lines) {
        const x = linePlan(l);
        const name = `${p.id}/${l.id}`;
        if (!x) {
          bad.push(`${name}: kein Plan`);
          continue;
        }
        const end = walk(l.sans).at(-1)!.epd;
        if (x.epd !== end) bad.push(`${name}: falsche Endstellung`);
        const groups = [...x.now, ...x.other];
        if (groups.length !== (l.replies?.length ?? 0)) bad.push(`${name}: Gruppe fehlt`);
        for (const [i, g] of groups.entries()) {
          const r = l.replies![Number(g.key.slice(1))];
          if (g.on.length !== r.on.length || g.play.length < r.play.length) bad.push(`${name}: Zug fehlt in Gruppe ${i}`);
          for (const m of g.on) if (!after(m.epd, m.uci)) bad.push(`${name}: ${m.san}`);
          for (const m of g.play) if (!after(m.epd, m.uci) || posFrom(m.epd).turn !== p.side) bad.push(`${name}: ${m.san}`);
        }
        for (const alts of x.setup) for (const a of alts) if (!a.move) bad.push(`${name}: Aufbau ${a.san} (${l.setup!.join(' ')} nach ${l.sans.join(' ')})`);
      }
    expect(bad).toEqual([]);
  });

  it('höchstens vier Farben in einer Stellung, gleiche Antwort = gleiche Farbe', () => {
    for (const p of packs)
      for (const l of p.lines) {
        const seen = new Map<string, Map<number, string>>();
        const x = linePlan(l)!;
        for (const g of [...x.now, ...x.other]) {
          const m = seen.get(g.epd) ?? new Map<number, string>();
          seen.set(g.epd, m);
          expect(m.get(g.tone) ?? g.play[0].uci, `${p.id}/${l.id}`).toBe(g.play[0].uci);
          m.set(g.tone, g.play[0].uci);
        }
      }
  });

  it('Rochade im Aufbau zeigt auf das Zielfeld des Königs', () => {
    const l = pack('london').lines.find((x) => x.id === 'be7')!;
    const m = linePlan(l)!.setup.flat().find((s) => s.san === 'O-O')!.move!;
    expect(squares(m.epd, m.uci)).toEqual(['e1', 'g1']);
  });

  it('findet die Variante zur Endstellung und reicht Texte und Antworten an die Übung weiter', () => {
    const p = pack('leningrad-dutch');
    const l = p.lines.find((x) => x.id === 'bg5')!;
    expect(lineEndingAt(packs, walk(l.sans).at(-1)!.epd, p.id)).toBe(l);
    expect(lineEndingAt(packs, indexPack(p).lines[0].epds[2])).toBeUndefined();
    const c = packCourse(p).lines[p.lines.indexOf(l)];
    expect(c.notes).toBe(l.notes);
    expect(c.replies).toBe(l.replies);
  });

  it('Pfeile und Liste haben dieselben Farben', () => {
    const board = readFileSync('src/ui/Board.tsx', 'utf8');
    const css = readFileSync('src/styles.css', 'utf8');
    for (const [arrow, row] of [['r0', '0'], ['r1', '1'], ['r2', '2'], ['r3', '3'], ['setup', 'setup']]) {
      const a = new RegExp(`\\b${arrow}: '(#[0-9a-f]{6})'`).exec(board)?.[1];
      expect(a).toBeTruthy();
      expect(new RegExp(`\\.tone-${row} \\{\\s*--tone: (#[0-9a-f]{6})`).exec(css)?.[1]).toBe(a);
    }
  });

  it('ohne Antworten bleibt der Text', () => expect(linePlan({ sans: ['e4'] })).toBeNull());
});
