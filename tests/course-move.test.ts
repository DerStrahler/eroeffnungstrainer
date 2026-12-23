import { describe, expect, it, vi } from 'vitest';
import { START } from '../src/lib/chess';

const book = { n: 1000, top: [], moves: [] as { uci: string; san: string; n: number; w: number; d: number; b: number; avg: number }[] };
const cloud = vi.fn(async () => [] as { uci: string; san: string; cp: number }[]);
vi.mock('../src/lib/sources', () => ({ masters: async () => book, cloudMoves: () => cloud() }));
const { myMove } = await import('../src/lib/course');

const mv = (uci: string, san: string, n: number) => ({ uci, san, n, w: 0, d: 0, b: 0, avg: 2400 });
const none = async () => undefined;

describe('Eigener Zug im selbst gebauten Kurs', () => {
  it('nimmt den häufigsten Meisterzug, wenn Stockfish ihn für gut hält, ohne chessdb.cn zu fragen', async () => {
    book.moves = [mv('e2e4', 'e4', 500), mv('d2d4', 'd4', 400)];
    cloud.mockClear();
    const lines = async () => [{ uci: 'd2d4', cp: 35, pv: [] }, { uci: 'e2e4', cp: 30, pv: [] }, { uci: 'g1f3', cp: 25, pv: [] }];
    expect((await myMove(START, none, lines))?.san).toBe('e4');
    expect(cloud).not.toHaveBeenCalled();
  });
  it('überspringt einen häufigen Meisterzug, der laut Stockfish sicher deutlich schlechter ist', async () => {
    book.moves = [mv('g2g4', 'g4', 600), mv('d2d4', 'd4', 400)];
    const lines = async () => [{ uci: 'd2d4', cp: 35, pv: [] }, { uci: 'e2e4', cp: 30, pv: [] }, { uci: 'g1f3', cp: 25, pv: [] }, { uci: 'c2c4', cp: 20, pv: [] }, { uci: 'g2g3', cp: 15, pv: [] }];
    // g4 fehlt unter den fünf besten; der fünfte liegt nur 0,20 unter dem besten, also bleibt g4 erlaubt.
    // Liegt schon der fünfte mehr als 0,30 darunter, ist g4 sicher schlechter und fällt weg:
    expect((await myMove(START, none, lines))?.san).toBe('g4');
    const wide = async () => [{ uci: 'd2d4', cp: 35, pv: [] }, { uci: 'e2e4', cp: 30, pv: [] }, { uci: 'g1f3', cp: 25, pv: [] }, { uci: 'c2c4', cp: 10, pv: [] }, { uci: 'g2g3', cp: -5, pv: [] }];
    expect((await myMove(START, none, wide))?.san).toBe('d4');
  });
  it('rechnet aus Sicht der Seite am Zug (Schwarz)', async () => {
    const afterE4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq -';
    book.moves = [mv('b8a6', 'Na6', 600), mv('c7c5', 'c5', 400)];
    // Weiß-Sicht: c5 = +0,30, Na6 = +0,90 (für Schwarz 0,60 schlechter)
    const lines = async () => [{ uci: 'c7c5', cp: 30, pv: [] }, { uci: 'e7e5', cp: 32, pv: [] }, { uci: 'b8a6', cp: 90, pv: [] }];
    expect((await myMove(afterE4, none, lines))?.san).toBe('c5');
  });
  it('fällt ohne Stockfish-Varianten auf chessdb.cn zurück', async () => {
    book.moves = [mv('e2e4', 'e4', 500)];
    cloud.mockClear();
    cloud.mockResolvedValueOnce([{ uci: 'e2e4', san: 'e4', cp: 1 }]);
    expect((await myMove(START, none))?.san).toBe('e4');
    expect(cloud).toHaveBeenCalledTimes(1);
  });
});
