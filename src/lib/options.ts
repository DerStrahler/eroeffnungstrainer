import { LIMITS, type Evals } from './analysis';
import { after, pvToSan, turnOf, winProb } from './chess';
import type { Masters } from './sources';
import { getEval, knownLines } from './store';
import { sortedMoves } from './tree';
import type { Eval, Line, TreeNode } from './types';

/** Bis zu diesem Verlust (Prozentpunkte) zählt ein Zug als ebenso gut wie der beste. */
export const EQUAL = 3;
/** Beim Gegner mehr, damit kein Zug fehlt, der wirklich vorkommt */
const MAX_ROWS = { mine: 8, theirs: 10 };

export interface Option {
  uci: string;
  san: string;
  child: string;
  ev: Pick<Eval, 'cp' | 'mate'> | null;
  /** Verlust gegenüber dem besten Zug in Prozentpunkten, aus Sicht der Seite am Zug */
  loss: number | null;
  /** so oft in den eigenen Partien */
  own: number;
  /** Anteil in Meisterpartien in Prozent */
  book: number | null;
}

interface Sources {
  lines: Line[];
  evals: Evals;
  node?: TreeNode;
  book?: Masters | null;
  /** Züge, die auf jeden Fall in die Liste gehören */
  must?: string[];
}

/** Führt die besten Züge von Stockfish, die eigenen und die der Meister zu einer Liste zusammen. */
export function mergeOptions(epd: string, mine: boolean, { lines, evals, node, book, must = [] }: Sources): Option[] {
  const turn = turnOf(epd);
  const own = sortedMoves(node);
  const masters = book && book.n >= 20 ? book.moves.flatMap((m) => (after(epd, m.uci) ? [{ uci: after(epd, m.uci)!.uci, share: (100 * m.n) / book.n }] : [])) : [];
  const ids = new Set([
    ...must,
    ...lines.map((l) => l.uci),
    ...own.slice(0, mine ? 3 : MAX_ROWS.theirs).map((m) => m.uci),
    ...masters.filter((m) => m.share >= 8).map((m) => m.uci),
  ]);
  const rows = [...ids].flatMap((uci): Option[] => {
    const st = after(epd, uci);
    if (!st) return [];
    const ev = lines.find((l) => l.uci === uci) ?? evals.get(st.epd) ?? null;
    return [
      {
        uci,
        san: st.san,
        child: st.epd,
        ev,
        loss: ev && lines.length ? Math.max(0, winProb(lines[0], turn) - winProb(ev, turn)) : null,
        own: node?.moves.get(uci)?.n ?? 0,
        book: masters.length ? (masters.find((m) => m.uci === uci)?.share ?? 0) : null,
      },
    ];
  });
  const byLoss = (a: Option, b: Option) => (a.loss ?? 999) - (b.loss ?? 999);
  // Beim Gegner zählt, was wirklich kommt; bei einem selbst, was am besten ist
  rows.sort((a, b) => (mine ? byLoss(a, b) : b.own - a.own || (b.book ?? 0) - (a.book ?? 0) || byLoss(a, b)));
  return rows.filter((r, i) => i < (mine ? MAX_ROWS.mine : MAX_ROWS.theirs) || must.includes(r.uci));
}

/** Ein abgelehnter Zug bleibt wenigstens so lange stehen, bevor die Figur zurückgleitet (ms ab dem Zug). */
export const dwell = (since: number, ms = 600): Promise<void> => new Promise((r) => setTimeout(r, Math.max(0, since + ms - performance.now())));

export interface Verdict {
  loss: number;
  best?: string;
  /** beste Antwort auf den Zug */
  reply: string[];
}

/** Prüft einen Zug. Liegt die Zugliste schon vor, gilt deren Wert, damit Liste und Urteil zusammenpassen. */
export async function judge(epd: string, uci: string, depth: number): Promise<Verdict> {
  const st = after(epd, uci)!;
  const turn = turnOf(epd);
  const lines = knownLines(epd);
  const hit = lines?.find((l) => l.uci === uci);
  if (lines && hit) return { loss: Math.max(0, winProb(lines[0], turn) - winProb(hit, turn)), best: lines[0].uci, reply: pvToSan(st.epd, hit.pv.slice(1), 4) };
  const [a, b] = await Promise.all([getEval(epd, depth), getEval(st.epd, depth)]);
  return { loss: a.best === uci ? 0 : Math.max(0, winProb(a, turn) - winProb(b, turn)), best: a.best, reply: pvToSan(st.epd, b.pv, 4) };
}

/** Farbe nach der gerundeten Zahl, damit gleiche Zahlen gleich aussehen */
export const lossClass = (loss: number | null): string => (loss === null ? '' : Math.round(loss) >= LIMITS.mistake ? 'lossbad' : Math.round(loss) >= LIMITS.inaccuracy ? 'losswarn' : '');
