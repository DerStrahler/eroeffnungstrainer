// Wie es nach einer Variante weitergeht, als Züge statt als Text: Auf welchen Gegnerzug welche Antwort folgt.
// Das Brett zeigt daraus Pfeile, je Antwort eine Farbe (src/ui/Replies.tsx).
import { START, playSan, posFrom, walk } from './chess';
import type { PackReply } from './pack';

export interface PlanMove {
  san: string;
  uci: string;
  /** Stellung, in der der Zug gespielt wird */
  epd: string;
}

export interface ReplyGroup {
  key: string;
  /** Farbe und Nummer ab 0; dieselbe Antwort in derselben Stellung hat dieselbe Farbe */
  tone: number;
  /** Züge des Gegners */
  on: PlanMove[];
  /** deine Antwort; mehrere sind gleich gut */
  play: PlanMove[];
  why?: string;
  /** Stellung, in der der Gegner diese Züge hat */
  epd: string;
  last: { epd: string; uci: string } | null;
  /** gesetzt, wenn der Gegner schon früher abweicht: der Zug der Variante, den er nicht spielt */
  instead?: string;
  /** gesetzt, wenn vorher noch diese Züge kommen */
  after?: string[];
}

export interface PlanLine {
  sans: string[];
  replies?: PackReply[];
  setup?: string[];
  remember?: string;
}

export interface LinePlan {
  /** Endstellung der Variante, der Gegner ist am Zug */
  epd: string;
  last: { epd: string; uci: string } | null;
  /** Antworten in der Endstellung */
  now: ReplyGroup[];
  /** Antworten, wenn der Gegner früher oder später abweicht */
  other: ReplyGroup[];
  /** dein weiterer Aufbau, der Reihe nach; mehrere Züge an einer Stelle sind gleich gut */
  setup: { san: string; move?: PlanMove }[][];
  remember?: string;
}

export const TONES = 4;

/** Dieselbe Stellung mit der anderen Seite am Zug */
const pass = (epd: string): string => {
  const [board, turn, castling] = epd.split(' ');
  return `${board} ${turn === 'w' ? 'b' : 'w'} ${castling} -`;
};

function move(epd: string, san: string): { move: PlanMove; next: string } | null {
  try {
    const st = playSan(posFrom(epd), san);
    return st && { move: { san: st.san, uci: st.uci, epd }, next: st.epd };
  } catch {
    // Nach dem Seitenwechsel kann ein König im Schach stehen; dann gibt es für diesen Zug keinen Pfeil
    return null;
  }
}

const at = (sans: string[]) => {
  const steps = walk(sans);
  if (steps.length !== sans.length) return null;
  return { epd: steps.at(-1)?.epd ?? START, last: steps.length ? { epd: steps.at(-2)?.epd ?? START, uci: steps.at(-1)!.uci } : null };
};

/** null, wenn die Variante keine Antworten und keinen Aufbau kennt; dann bleibt nur der Text */
export function linePlan(line: PlanLine): LinePlan | null {
  if (!line.replies?.length && !line.setup?.length) return null;
  const end = at(line.sans);
  if (!end) return null;
  const now: ReplyGroup[] = [];
  const other: ReplyGroup[] = [];
  const tones = new Map<string, string[]>();
  for (const [i, r] of (line.replies ?? []).entries()) {
    const base = at([...line.sans.slice(0, r.at ?? line.sans.length), ...(r.after ?? [])]);
    if (!base) continue;
    const on: PlanMove[] = [];
    const play: PlanMove[] = [];
    for (const o of r.on) {
      const x = move(base.epd, o);
      if (!x) continue;
      on.push(x.move);
      for (const a of r.play) {
        const y = move(x.next, a);
        if (y && !play.some((p) => p.uci === y.move.uci)) play.push(y.move);
      }
    }
    if (!on.length || !play.length) continue;
    const used = tones.get(base.epd) ?? [];
    if (!used.includes(play[0].uci)) tones.set(base.epd, [...used, play[0].uci]);
    const tone = tones.get(base.epd)!.indexOf(play[0].uci) % TONES;
    const g: ReplyGroup = { key: `r${i}`, tone, on, play, why: r.why, epd: base.epd, last: base.last, instead: r.at === undefined ? undefined : line.sans[r.at], after: r.after };
    (r.at === undefined && !r.after ? now : other).push(g);
  }
  let epd = pass(end.epd);
  const setup = (line.setup ?? []).map((s) => {
    const alts = s.split('/').map((san) => ({ san, x: move(epd, san) }));
    const first = alts.find((a) => a.x)?.x;
    if (first) epd = pass(first.next);
    return alts.map(({ san, x }) => ({ san, move: x?.move }));
  });
  return { ...end, now, other, setup, remember: line.remember };
}
