import { winProb } from './chess';
import { gameGroup } from './openings';
import { isMyTurn, scoreOf, sortedMoves } from './tree';
import type { Card, Color, Eval, Game, Tree, TreeNode } from './types';

/** Ab so vielen Prozentpunkten Verlust an Gewinnchance gilt ein Zug als Fehler. */
export const LIMITS = { inaccuracy: 5, mistake: 10, blunder: 15 };
/** Stellung nach 10 Zügen = "Stand nach der Eröffnung" */
export const AFTER_PLY = 20;
const MIN_REPEAT = 2;

export type Evals = Map<string, Eval>;
export type Severity = 'inaccuracy' | 'mistake' | 'blunder';

export const severity = (loss: number): Severity | null =>
  loss >= LIMITS.blunder ? 'blunder' : loss >= LIMITS.mistake ? 'mistake' : loss >= LIMITS.inaccuracy ? 'inaccuracy' : null;

/** Alle Stellungen, die für die Auswertung bewertet werden müssen; häufige zuerst. */
export function positionsToEvaluate(tree: Tree, games: Game[], color: Color): string[] {
  const prio = new Map<string, number>();
  const add = (epd: string, n: number) => prio.set(epd, Math.max(prio.get(epd) ?? 0, n));
  for (const node of tree.values()) {
    if (node.n < MIN_REPEAT || !isMyTurn(node.epd, color)) continue;
    add(node.epd, node.n + 0.5);
    for (const m of node.moves.values()) add(m.child, m.n);
  }
  for (const g of games) if (g.color === color && g.epds.length > AFTER_PLY) add(g.epds[AFTER_PLY], 0.1);
  return [...prio.entries()].sort((a, b) => b[1] - a[1]).map(([e]) => e);
}

/** Stellungen für den zweiten Durchgang: Fehler und Grenzfälle knapp unter der Schwelle, jeweils mit Folgestellung. */
export function toRecheck(tree: Tree, color: Color, evals: Evals): string[] {
  const out: string[] = [];
  for (const node of tree.values()) {
    if (node.n < MIN_REPEAT || !isMyTurn(node.epd, color)) continue;
    for (const m of node.moves.values())
      if (m.n >= MIN_REPEAT && (lossOf(node.epd, m.uci, m.child, color, evals) ?? 0) >= LIMITS.inaccuracy - 2) out.push(node.epd, m.child);
  }
  return out;
}

/** Verlust an Gewinnchance durch einen Zug, in Prozentpunkten. */
export function lossOf(node: string, uci: string, child: string, color: Color, evals: Evals): number | null {
  const a = evals.get(node);
  const b = evals.get(child);
  if (!a || !b) return null;
  if (a.best === uci) return 0;
  return Math.max(0, winProb(a, color) - winProb(b, color));
}

export interface Mistake {
  id: string;
  color: Color;
  epd: string;
  ply: number;
  line: string[];
  uci: string;
  san: string;
  child: string;
  /** so oft gespielt / so oft stand die Stellung auf dem Brett */
  n: number;
  total: number;
  loss: number;
  /** n × loss: summierter Verlust in Prozentpunkten */
  weight: number;
  severity: Severity;
  before: Eval;
  afterEv: Eval;
  last: number;
  score: number;
  group: string;
  games: string[];
}

export interface Unsure {
  id: string;
  color: Color;
  epd: string;
  ply: number;
  line: string[];
  n: number;
  different: number;
  topShare: number;
  avgLoss: number;
  group: string;
}

export interface Slow {
  id: string;
  color: Color;
  epd: string;
  ply: number;
  line: string[];
  n: number;
  share: number;
  secs: number;
  group: string;
}

export interface OpeningSummary {
  key: string;
  group: string;
  color: Color;
  n: number;
  w: number;
  d: number;
  l: number;
  score: number;
  /** durchschnittliche Gewinnchance nach 10 Zügen */
  afterWp: number | null;
  afterN: number;
  /** Ergebnis in Partien, in denen man nach 10 Zügen klar besser stand */
  goodN: number;
  goodScore: number | null;
  avgLoss: number | null;
  mistakes: number;
  weight: number;
  last: number;
  oppAvg: number;
  myAvg: number;
}

export interface Report {
  mistakes: Mistake[];
  unsure: Unsure[];
  slow: Slow[];
  openings: OpeningSummary[];
  needed: number;
  done: number;
}

function groupIndex(games: Game[], color: Color): Map<string, string> {
  const m = new Map<string, string>();
  for (const g of games) if (g.color === color) m.set(g.id, gameGroup(g));
  return m;
}

/** Häufigste Eröffnung unter den Partien eines Knotens */
function majorityGroup(ids: string[], groups: Map<string, string>): string {
  const c = new Map<string, number>();
  for (const id of ids) {
    const g = groups.get(id);
    if (g) c.set(g, (c.get(g) ?? 0) + 1);
  }
  return [...c.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'Sonstige';
}

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

export function analyse(tree: Tree, games: Game[], color: Color, evals: Evals): Report {
  const groups = groupIndex(games, color);
  const mistakes: Mistake[] = [];
  const unsure: Unsure[] = [];
  const slow: Slow[] = [];
  const lossSum = new Map<string, { s: number; n: number }>();

  const nodes: TreeNode[] = [...tree.values()].filter((n) => n.n >= MIN_REPEAT && isMyTurn(n.epd, color));
  const shares = nodes.flatMap((n) => [...n.moves.values()].filter((m) => m.timeN).map((m) => m.timeShare / m.timeN));
  const typical = median(shares);

  for (const node of nodes) {
    const ids = [...node.moves.values()].flatMap((m) => m.games);
    const group = majorityGroup(ids, groups);
    let sum = 0;
    let known = 0;
    for (const m of node.moves.values()) {
      const loss = lossOf(node.epd, m.uci, m.child, color, evals);
      if (loss === null) continue;
      sum += loss * m.n;
      known += m.n;
      for (const id of m.games) {
        const g = groups.get(id)!;
        const e = lossSum.get(g) ?? { s: 0, n: 0 };
        e.s += loss;
        e.n++;
        lossSum.set(g, e);
      }
      const sev = severity(loss);
      if (sev && m.n >= MIN_REPEAT) {
        mistakes.push({
          id: `${color}|${node.epd}|${m.uci}`,
          color,
          epd: node.epd,
          ply: node.ply,
          line: node.line,
          uci: m.uci,
          san: m.san,
          child: m.child,
          n: m.n,
          total: node.n,
          loss,
          weight: loss * m.n,
          severity: sev,
          before: evals.get(node.epd)!,
          afterEv: evals.get(m.child)!,
          last: m.last,
          score: scoreOf(m),
          group: majorityGroup(m.games, groups),
          games: m.games,
        });
      }
    }
    const ms = sortedMoves(node);
    if (node.n >= 5 && ms.length >= 3 && known) {
      const topShare = ms[0].n / node.n;
      const avgLoss = sum / known;
      if (topShare < 0.6 && avgLoss >= 2.5)
        unsure.push({ id: `${color}|${node.epd}`, color, epd: node.epd, ply: node.ply, line: node.line, n: node.n, different: ms.length, topShare, avgLoss, group });
    }
    const tn = ms.reduce((a, m) => a + m.timeN, 0);
    if (tn >= 4 && node.ply > 1) {
      const share = ms.reduce((a, m) => a + m.timeShare, 0) / tn;
      if (share >= 0.03 && share > typical * 2)
        slow.push({ id: `${color}|${node.epd}`, color, epd: node.epd, ply: node.ply, line: node.line, n: node.n, share, secs: ms.reduce((a, m) => a + m.timeSecs, 0) / tn, group });
    }
  }

  const sums = new Map<string, OpeningSummary & { wpSum: number; goodSum: number; oppSum: number; mySum: number }>();
  for (const g of games) {
    if (g.color !== color) continue;
    const group = groups.get(g.id)!;
    let s = sums.get(group);
    if (!s) {
      s = { key: `${color}|${group}`, group, color, n: 0, w: 0, d: 0, l: 0, score: 0, afterWp: null, afterN: 0, goodN: 0, goodScore: null, avgLoss: null, mistakes: 0, weight: 0, last: 0, oppAvg: 0, myAvg: 0, wpSum: 0, goodSum: 0, oppSum: 0, mySum: 0 };
      sums.set(group, s);
    }
    s.n++;
    s.oppSum += g.opp;
    s.mySum += g.my;
    if (g.score === 1) s.w++;
    else if (g.score === 0) s.l++;
    else s.d++;
    s.last = Math.max(s.last, g.t);
    const ev = g.epds.length > AFTER_PLY ? evals.get(g.epds[AFTER_PLY]) : undefined;
    if (ev) {
      const wp = winProb(ev, color);
      s.wpSum += wp;
      s.afterN++;
      if (wp >= 60) {
        s.goodN++;
        s.goodSum += g.score;
      }
    }
  }
  for (const m of mistakes) {
    const s = sums.get(m.group);
    if (s) {
      s.mistakes++;
      s.weight += m.weight;
    }
  }
  const openings = [...sums.values()].map(({ wpSum, goodSum, oppSum, mySum, ...s }) => {
    const ls = lossSum.get(s.group);
    return {
      ...s,
      score: scoreOf(s),
      afterWp: s.afterN ? wpSum / s.afterN : null,
      goodScore: s.goodN ? (100 * goodSum) / s.goodN : null,
      avgLoss: ls && ls.n ? ls.s / ls.n : null,
      oppAvg: oppSum / s.n,
      myAvg: mySum / s.n,
    };
  });

  const need = positionsToEvaluate(tree, games, color);
  return {
    mistakes: mistakes.sort((a, b) => b.weight - a.weight),
    unsure: unsure.sort((a, b) => b.n * b.avgLoss - a.n * a.avgLoss),
    slow: slow.sort((a, b) => b.n * b.share - a.n * a.share),
    openings: openings.sort((a, b) => b.n - a.n),
    needed: need.length,
    done: need.filter((e) => evals.has(e)).length,
  };
}

export interface Verdict {
  tone: 'good' | 'warn' | 'bad' | 'neutral';
  text: string;
}

/** Kurze Einordnung: Liegt es an der Eröffnung oder an dem, was danach kommt? */
export function verdict(o: OpeningSummary): Verdict {
  if (o.n < 15) return { tone: 'neutral', text: 'Zu wenige Partien für ein Urteil' };
  if (o.afterWp === null || o.afterN < 10) return { tone: 'neutral', text: 'Noch nicht ausgewertet' };
  const wp = o.afterWp;
  if (wp < 46) return { tone: 'bad', text: 'Du kommst oft schlechter aus der Eröffnung' };
  if (o.score < 47 && wp >= 50) return { tone: 'warn', text: 'Eröffnung in Ordnung, Punkte gehen später verloren' };
  if (wp >= 54) return { tone: 'good', text: 'Du kommst gut aus der Eröffnung' };
  return { tone: 'neutral', text: 'Ausgeglichen nach der Eröffnung' };
}

/** Partien, in denen du in der Stellung der Karte ihren schwachen Zug gespielt hast; neueste zuerst */
export function gamesOf(card: Pick<Card, 'color' | 'epd' | 'wrongUci'>, games: Game[]): Game[] {
  if (!card.wrongUci) return [];
  return games.filter((g) => g.color === card.color && g.epds.some((e, i) => e === card.epd && g.ucis[i] === card.wrongUci)).sort((a, b) => b.t - a.t);
}
