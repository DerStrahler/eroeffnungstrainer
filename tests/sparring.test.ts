import { describe, expect, it } from 'vitest';
import whiteRaw from './fixtures/pack-modes.json';
import blackRaw from './fixtures/pack-modes-black.json';
import { walk } from '../src/lib/chess';
import type { Pack, PackLine } from '../src/lib/pack';
import {
  CLUB_MIN,
  PRIORITY_WEIGHT,
  bossLines,
  currentLine,
  decide,
  endingLine,
  expected,
  isRepertoireMove,
  matching,
  opponentChoices,
  pickBoss,
  pickWeighted,
  repertoireUntil,
  walkLines,
  type ClubStats,
} from '../src/lib/sparring';

const white = whiteRaw as Pack;
const black = blackRaw as Pack;
const W = walkLines(white);
const B = walkLines(black);
const ucis = (sans: string[]) => walk(sans).map((s) => s.uci);
/** feste Zufallsfolge */
const seq = (...xs: number[]) => {
  let i = 0;
  return () => xs[i++ % xs.length];
};
const line = (id: string, sans: string[], priority: 1 | 2 | 3, extra: Partial<PackLine> = {}): PackLine => ({ id, name: id, parent: null, sans, priority, notes: [], plan: 'Plan', ...extra });

describe('Sparring: Varianten und Repertoirezug', () => {
  it('spielt alle Varianten durch und lässt ungültige weg', () => {
    expect(W.map((w) => w.line.id)).toEqual(['stamm', 'qb6', 'c5', 'englund']);
    const bad = walkLines({ lines: [line('ok', ['e4', 'e5'], 1), line('kaputt', ['e4', 'Ke7'], 1)] });
    expect(bad.map((w) => w.line.id)).toEqual(['ok']);
  });

  it('findet den Repertoirezug samt Idee aus der Notiz', () => {
    expect(expected(W, [])?.step.san).toBe('d4');
    const e = expected(W, ucis(['d4', 'd5']))!;
    expect(e.step.san).toBe('Bf4');
    expect(e.notes[0]).toContain('Läufer');
    expect(e.lines.sort()).toEqual(['c5', 'qb6', 'stamm']);
    expect(expected(B, ucis(['e4']))?.step.san).toBe('c6');
    expect(expected(B, ucis(['e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4', 'Nxe4', 'Nd7', 'Qe2']))?.step.san).toBe('Ndf6');
  });

  it('erkennt Fehlzüge', () => {
    const p = ucis(['d4', 'd5']);
    expect(isRepertoireMove(W, p, 'c1f4')).toBe(true);
    expect(isRepertoireMove(W, p, 'c1h6')).toBe(false);
    expect(isRepertoireMove(W, p, 'g1f3')).toBe(false);
    // Im Boss-Modus gilt die Bossvariante
    expect(isRepertoireMove(B, ucis(['e4']), 'c7c6', 'fantasy')).toBe(true);
  });

  it('kennt keinen Zug mehr, wenn die Variante verlassen wurde', () => {
    expect(matching(W, ucis(['e4']))).toHaveLength(0);
    expect(expected(W, ucis(['d4', 'Nf6']))).toBeNull();
  });
});

describe('Sparring: Gegnerzüge', () => {
  it('gewichtet ohne Statistik nach Priorität', () => {
    const c = opponentChoices(W, ucis(['d4']));
    expect(c.map((x) => [x.step.san, x.weight])).toEqual([
      ['d5', PRIORITY_WEIGHT[1]],
      ['e5', PRIORITY_WEIGHT[3]],
    ]);
    // nach 2.Bf4: Nf6 (Pflicht) gegen c5 (Wichtig)
    const c2 = opponentChoices(W, ucis(['d4', 'd5', 'Bf4']));
    expect(Object.fromEntries(c2.map((x) => [x.step.san, x.weight]))).toEqual({ Nf6: 6, c5: 3 });
  });

  it('nimmt die Vereinsstatistik, wenn sie da ist, und nur Züge aus dem Paket', () => {
    const epd = walk(['d4']).at(-1)!.epd;
    const club: ClubStats = {
      [epd]: {
        total: 500,
        moves: [
          { san: 'Nf6', uci: 'g8f6', share: 40 },
          { san: 'd5', uci: 'd7d5', share: 35 },
          { san: 'e5', uci: 'e7e5', share: 2 },
        ],
      },
    };
    const c = opponentChoices(W, ucis(['d4']), club);
    expect(c.map((x) => [x.step.san, x.weight])).toEqual([
      ['d5', 35],
      ['e5', 2],
    ]);
    // Ein Paketzug ohne Statistik bleibt selten möglich
    const c2 = opponentChoices(W, ucis(['d4']), { [epd]: { total: 500, moves: [{ san: 'd5', uci: 'd7d5', share: 60 }] } });
    expect(Object.fromEntries(c2.map((x) => [x.step.san, x.weight]))).toEqual({ d5: 60, e5: 15 });
    // Zu wenige Partien: Priorität
    const c3 = opponentChoices(W, ucis(['d4']), { [epd]: { total: CLUB_MIN - 1, moves: [{ san: 'e5', uci: 'e7e5', share: 99 }] } });
    expect(c3.map((x) => x.weight)).toEqual([6, 1]);
  });

  it('wählt gewichtet zufällig', () => {
    const xs = [
      { k: 'a', weight: 6 },
      { k: 'b', weight: 1 },
    ];
    expect(pickWeighted(xs, () => 0).k).toBe('a');
    expect(pickWeighted(xs, () => 0.85).k).toBe('a');
    expect(pickWeighted(xs, () => 0.86).k).toBe('b');
    expect(pickWeighted(xs, () => 0.9999).k).toBe('b');
    // Häufigkeit über eine gleichmäßige Zufallsfolge: d5 in 6 von 7 Fällen
    const counts: Record<string, number> = {};
    const r2 = seq(...Array.from({ length: 700 }, (_, i) => (i + 0.5) / 700));
    for (let i = 0; i < 700; i++) {
      const d = decide(W, ucis(['d4']), {}, r2);
      if (d.kind === 'move') counts[d.step.san] = (counts[d.step.san] ?? 0) + 1;
    }
    expect(counts).toEqual({ d5: 600, e5: 100 });
  });

  it('beendet die Partie am Ende der Variante', () => {
    const full = ucis(white.lines[0].sans);
    expect(endingLine(W, full)?.line.id).toBe('stamm');
    expect(decide(W, full, {}, () => 0.5)).toEqual({ kind: 'end', lineId: 'stamm' });
    const d = decide(W, full.slice(0, -1), {}, () => 0.5);
    expect(d.kind).toBe('move');
  });

  it('lässt eine kürzere Variante enden oder in die längere weitergehen', () => {
    const p = { lines: [line('kurz', ['e4', 'e5', 'Nf3'], 3), line('lang', ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'], 1, { parent: 'kurz' })] };
    const w = walkLines(p);
    const at = ucis(['e4', 'e5', 'Nf3']);
    // Gewicht Ende 1 gegen Weiter 6
    expect(decide(w, at, {}, () => 0.1)).toEqual({ kind: 'end', lineId: 'kurz' });
    const d = decide(w, at, {}, () => 0.5);
    expect(d.kind === 'move' && d.step.san).toBe('Nc6');
  });
});

describe('Sparring: Boss', () => {
  it('kennt nur gefährliche Nebenvarianten', () => {
    expect(bossLines(W).map((w) => w.line.id)).toEqual(['englund']);
    expect(bossLines(B).map((w) => w.line.id)).toEqual(['qe2', 'fantasy']);
    expect(pickBoss(walkLines({ lines: [line('a', ['e4'], 1)] }))).toBeNull();
    // Gewicht nach Priorität: fantasy (2) dreimal so oft wie qe2 (3)
    expect(pickBoss(B, () => 0.2)?.line.id).toBe('qe2');
    expect(pickBoss(B, () => 0.3)?.line.id).toBe('fantasy');
  });

  it('steuert gezielt in die Bossvariante und endet dort', () => {
    let played: string[] = [];
    const t = 'englund';
    const target = W.find((w) => w.line.id === t)!;
    for (let i = 0; i < 40; i++) {
      // Weiß ist der Nutzer: den Repertoirezug spielen
      if (i % 2 === 0) {
        if (played.length === target.steps.length) break;
        const e = expected(W, played, t)!;
        played = [...played, e.step.uci];
        continue;
      }
      const d = decide(W, played, { target: t }, () => 0.01);
      if (d.kind === 'end') break;
      played = [...played, d.step.uci];
    }
    expect(played).toEqual(target.steps.map((s) => s.uci));
    expect(decide(W, played, { target: t }, () => 0.01)).toEqual({ kind: 'end', lineId: 'englund' });
  });

  it('nennt für eine abgebrochene Partie die passende Variante', () => {
    expect(currentLine(W, ucis(['d4', 'd5']), null)).toBe('stamm');
    expect(currentLine(W, ucis(['d4', 'e5']), null)).toBe('englund');
    expect(currentLine(W, [], 'englund')).toBe('englund');
  });
});

describe('Sparring: Auswertung', () => {
  it('zählt, bis zu welchem Zug du im Repertoire geblieben bist', () => {
    // Weiß, 9 Halbzüge, kein Fehler: letzter eigener Zug 5.c3
    expect(repertoireUntil('white', 9, [])).toBe(5);
    // Fehler bei Halbzug 4 (3. Zug von Weiß): fehlerfrei bis Zug 2
    expect(repertoireUntil('white', 9, [{ ply: 4 }])).toBe(2);
    expect(repertoireUntil('white', 9, [{ ply: 0 }])).toBeNull();
    // Schwarz: Fehler bei Halbzug 7 (4...): bis Zug 3
    expect(repertoireUntil('black', 10, [{ ply: 7 }, { ply: 9 }])).toBe(3);
    expect(repertoireUntil('black', 0, [])).toBeNull();
  });
});
