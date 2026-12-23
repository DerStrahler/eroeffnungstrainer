import { START, turnOf } from './chess';
import type { Color, Filter, Game, MoveStat, Tree, TreeNode } from './types';

export function applyFilter(games: Game[], f: Filter, now = Date.now()): Game[] {
  const since = f.months > 0 ? now - f.months * 30.44 * 86400e3 : 0;
  const tcs = new Set(f.tcs);
  return games.filter((g) => g.t >= since && tcs.has(g.tc));
}

/** Zugbaum nach Stellungen: gleiche Stellung = gleicher Knoten, auch nach Zugumstellung. */
export function buildTree(games: Game[], color: Color, maxPly: number): Tree {
  const tree: Tree = new Map();
  for (const g of games) {
    if (g.color !== color) continue;
    const end = Math.min(g.sans.length, maxPly);
    // Bei Zugwiederholung zählt eine Stellung je Partie nur einmal, sonst gälte eine Partie als Gewohnheit
    const seen = new Set<string>();
    for (let i = 0; i < end; i++) {
      const epd = g.epds[i];
      if (seen.has(epd)) continue;
      seen.add(epd);
      let node = tree.get(epd);
      if (!node) tree.set(epd, (node = { epd, ply: i, n: 0, moves: new Map(), line: [] }));
      node.n++;
      if (i < node.ply) node.ply = i;
      let m = node.moves.get(g.ucis[i]);
      if (!m) {
        m = { uci: g.ucis[i], san: g.sans[i], child: g.epds[i + 1], n: 0, w: 0, d: 0, l: 0, timeShare: 0, timeSecs: 0, timeN: 0, last: 0, games: [] };
        node.moves.set(m.uci, m);
      }
      m.n++;
      if (g.score === 1) m.w++;
      else if (g.score === 0) m.l++;
      else m.d++;
      if (g.base > 0 && g.spent[i] >= 0) {
        m.timeShare += g.spent[i] / g.base;
        m.timeSecs += g.spent[i];
        m.timeN++;
      }
      if (g.t > m.last) m.last = g.t;
      m.games.push(g.id);
    }
  }
  fillLines(tree, games, color, maxPly);
  return tree;
}

/** Trägt je Stellung den häufigsten Weg dorthin ein. */
function fillLines(tree: Tree, games: Game[], color: Color, maxPly: number): void {
  const counts = new Map<string, Map<string, number>>();
  for (const g of games) {
    if (g.color !== color) continue;
    let key = '';
    const seen = new Set<string>();
    for (let i = 0; i < Math.min(g.sans.length, maxPly); i++) {
      const node = tree.get(g.epds[i]);
      // Einmalige Stellungen brauchen keine Zählung
      if (node && !seen.has(node.epd)) {
        seen.add(node.epd);
        if (node.n === 1) node.line = g.sans.slice(0, i);
        else {
          let c = counts.get(node.epd);
          if (!c) counts.set(node.epd, (c = new Map()));
          c.set(key, (c.get(key) ?? 0) + 1);
        }
      }
      key = key ? `${key} ${g.sans[i]}` : g.sans[i];
    }
  }
  for (const [epd, c] of counts) {
    let best = '';
    let n = 0;
    for (const [k, v] of c) if (v > n) [best, n] = [k, v];
    tree.get(epd)!.line = best ? best.split(' ') : [];
  }
}

export const sortedMoves = (node: TreeNode | undefined): MoveStat[] =>
  node ? [...node.moves.values()].sort((a, b) => b.n - a.n) : [];

export const scoreOf = (m: { w: number; d: number; n: number }): number => (m.n ? (100 * (m.w + m.d / 2)) / m.n : 0);

/** Zieht einen Gegnerzug so häufig, wie er in den eigenen Partien vorkam. */
export function sampleMove(node: TreeNode | undefined, rnd = Math.random, minN = 2): MoveStat | null {
  const ms = sortedMoves(node).filter((m) => m.n >= minN);
  const sum = ms.reduce((a, m) => a + m.n, 0);
  if (!sum) return null;
  let r = rnd() * sum;
  for (const m of ms) if ((r -= m.n) < 0) return m;
  return ms.at(-1)!;
}

export const isMyTurn = (epd: string, color: Color): boolean => turnOf(epd) === color;
export { START };
