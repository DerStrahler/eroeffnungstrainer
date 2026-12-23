import { describe, expect, it } from 'vitest';
import { DONE_BOX, checkMove, nextElo, pickPuzzles, puzzleStats, recordResult, type Puzzle, type PuzzleSet } from '../src/lib/puzzles';
import { STEPS } from '../src/lib/srs';

// Grundreihenmatt mit zwei Türmen: Ta8# und Tb8# setzen beide matt
const BACK: Puzzle = { id: 'back', fen: '6k1/5ppp/8/8/8/8/8/RR4K1 b - - 0 1', moves: ['g8h8', 'a1a8'], rating: 800, themes: ['mateIn1', 'backRankMate'], side: 'white', opening: 'x', game: '' };
// Aus der Lichess-Datenbank (CC0): Sxh1, Dh7+ Kxf8, Dh8#
const REAL: Puzzle = { id: 'SggKo', fen: '1r1q1Nk1/pp2bpp1/2p1p2p/8/3P4/3QPNn1/PP3PPP/R3K2R b KQ - 0 15', moves: ['g3h1', 'd3h7', 'g8f8', 'h7h8'], rating: 613, themes: ['mateIn2'], side: 'white', opening: 'x', game: '' };

const set = (ratings: number[]): PuzzleSet => ({
  schema: 1,
  pack: 't',
  side: 'white',
  source: '',
  license: 'CC0-1.0',
  credit: '',
  puzzleUrl: '',
  puzzles: ratings.map((rating, i) => ({ ...BACK, id: `p${i}`, rating })),
});

describe('Rätsel', () => {
  it('nimmt den hinterlegten Zug und beim letzten Zug jedes andere Matt', () => {
    expect(checkMove(BACK.fen, BACK.moves, 1, 'a1a8')).toBe(true);
    expect(checkMove(BACK.fen, BACK.moves, 1, 'b1b8')).toBe(true);
    expect(checkMove(BACK.fen, BACK.moves, 1, 'a1a7')).toBe(false);
    // In der Mitte zählt nur der hinterlegte Zug
    expect(checkMove(REAL.fen, REAL.moves, 1, 'd3h7')).toBe(true);
    expect(checkMove(REAL.fen, REAL.moves, 1, 'd3g6')).toBe(false);
    expect(checkMove(REAL.fen, REAL.moves, 3, 'h7h8')).toBe(true);
    // illegaler Zug
    expect(checkMove(BACK.fen, BACK.moves, 1, 'a1h8')).toBe(false);
  });

  it('ändert den Rätselwert nach Elo', () => {
    expect(nextElo(1200, 1200, true, 0)).toBe(1220);
    expect(nextElo(1200, 1200, false, 0)).toBe(1180);
    expect(nextElo(1200, 1200, true, 50)).toBe(1210);
    // Ein leichtes Rätsel bringt wenig, ein Fehler daran kostet viel
    expect(nextElo(1200, 600, true, 50)).toBeLessThan(1202);
    expect(nextElo(1200, 600, false, 50)).toBeLessThan(1182);
  });

  it('bringt nicht gelöste Rätsel in wachsenden Abständen wieder, gelöste nicht', () => {
    const now = 1_000_000;
    expect(recordResult(undefined, true, now)).toEqual({ box: DONE_BOX, due: 0, tries: 1, first: true });
    const a = recordResult(undefined, false, now);
    expect(a).toEqual({ box: 0, due: now + STEPS[0], tries: 1, first: false });
    const b = recordResult(a, true, now);
    expect(b.box).toBe(1);
    expect(b.due).toBe(now + STEPS[1]);
    const c = recordResult(b, true, now);
    expect(c.box).toBe(DONE_BOX);
    expect(recordResult(c, false, now).box).toBe(0);
  });

  it('wählt erst fällige, dann neue nahe am Rätselwert, leichtere zuerst', () => {
    const s = set([600, 900, 1150, 1200, 1250, 1300, 1700, 1900, 2000]);
    const now = 5_000_000;
    const recs = {
      p0: { box: 0, due: now - 1, tries: 1, first: false },
      p1: { box: 0, due: now + 1000, tries: 1, first: false },
      p6: { box: DONE_BOX, due: 0, tries: 1, first: true },
    };
    const pick = pickPuzzles(s, recs, 1200, 3, now, () => 0);
    expect(pick[0].id).toBe('p0');
    expect(pick).toHaveLength(3);
    expect(pick.slice(1).every((p) => Math.abs(p.rating - 1200) <= 100)).toBe(true);
    expect(pick[1].rating).toBeLessThanOrEqual(pick[2].rating);
    expect(pick.map((p) => p.id)).not.toContain('p1');
    expect(pick.map((p) => p.id)).not.toContain('p6');
    expect(puzzleStats(s, recs, now)).toEqual({ total: 9, solved: 1, due: 1, fresh: 6 });
  });
});
