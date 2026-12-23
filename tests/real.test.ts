// Prüfung mit einem echten chess.com-Export: GAMES=<datei.json> PLAYER=<name> npx vitest run tests/real.test.ts
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import raw from '../src/data/openings.json';
import { setOpenings, gameGroup } from '../src/lib/openings';
import { convertGame, type RawGame } from '../src/lib/pgn';
import { positionsToEvaluate } from '../src/lib/analysis';
import { applyFilter, buildTree } from '../src/lib/tree';
import type { Game } from '../src/lib/types';

const file = process.env.GAMES;
it.runIf(file)('wertet echte Partien vollständig aus', () => {
  setOpenings(raw as string[][]);
  const src = JSON.parse(readFileSync(file!, 'utf8')) as RawGame[];
  let t = performance.now();
  const games = src.map((g) => convertGame(g, process.env.PLAYER!)).filter((g): g is Game => g !== null);
  const bad = src.filter((g) => g.rules === 'chess' && !convertGame(g, process.env.PLAYER!));
  console.log(`${games.length} von ${src.length} gelesen in ${Math.round(performance.now() - t)} ms; Standardpartien nicht gelesen: ${bad.length}`, bad.slice(0, 3).map((b) => [b.url, b.white.result, b.pgn?.slice(-80)]));
  for (const months of [12, 0]) {
    t = performance.now();
    const f = applyFilter(games, { months, tcs: ['bullet', 'blitz', 'rapid'] });
    for (const c of ['white', 'black'] as const) {
      const tree = buildTree(f, c, 24);
      const cnt: Record<string, number> = {};
      for (const g of f) if (g.color === c) cnt[gameGroup(g)] = (cnt[gameGroup(g)] ?? 0) + 1;
      console.log(months, c, 'Partien', f.filter((g) => g.color === c).length, 'Knoten', tree.size, 'zu bewerten', positionsToEvaluate(tree, f, c).length, Object.entries(cnt).sort((a, b) => b[1] - a[1]).slice(0, 12));
    }
    console.log(Math.round(performance.now() - t), 'ms');
  }
  expect(bad.length).toBeLessThan(src.length * 0.02);
});
