import { START, walk, type Step } from './chess';
import type { Pack, PackLine, Priority } from './pack';
import type { Color } from './types';

/*
 * Sparring: Du spielst deine Seite eines Wissenspakets gegen einen Vereinsgegner.
 * Der Gegner wählt nur Züge aus den Varianten des Pakets, gewichtet nach der Vereinsstatistik
 * (falls vorhanden) oder nach der Priorität der Varianten. Im Boss-Modus steuert er gezielt
 * in eine gefährliche Nebenvariante (danger: true).
 */

export interface ClubMove {
  san: string;
  uci: string;
  /** Anteil an den Partien in dieser Stellung; Prozent oder Bruchteil, es zählt nur das Verhältnis */
  share: number;
}
export interface ClubPosition {
  total: number;
  moves: ClubMove[];
}
/** Vereinsstatistik je Stellung (EPD) */
export type ClubStats = Record<string, ClubPosition>;

/** Gewicht einer Variante ohne Statistik: Pflicht kommt oft, Vertiefung selten */
export const PRIORITY_WEIGHT: Record<Priority, number> = { 1: 6, 2: 3, 3: 1 };
/** Ab so vielen Partien zählt die Vereinsstatistik einer Stellung */
export const CLUB_MIN = 10;
/** Bis zu diesem Verlust (Prozentpunkte) ist ein anderer eigener Zug laut Stockfish auch in Ordnung */
export const FINE = 5;

export interface WalkedLine {
  line: PackLine;
  steps: Step[];
}

/** Spielt alle Varianten einmal durch; Varianten mit ungültigen Zügen fallen weg. */
export function walkLines(pack: Pick<Pack, 'lines'>): WalkedLine[] {
  return pack.lines.flatMap((line) => {
    const steps = walk(line.sans);
    return steps.length === line.sans.length && steps.length > 0 ? [{ line, steps }] : [];
  });
}

/** Stellung nach so vielen Halbzügen */
export const epdAfter = (steps: Pick<Step, 'epd'>[], n: number): string => (n ? steps[n - 1].epd : START);

/** Index der eigenen Halbzüge: Weiß zieht bei 0, 2, 4 …, Schwarz bei 1, 3, 5 … */
export const myParity = (side: Color): 0 | 1 => (side === 'white' ? 0 : 1);
export const isMyPly = (side: Color, ply: number): boolean => ply % 2 === myParity(side);

/** Varianten, die mit genau diesen Zügen (UCI) beginnen */
export function matching(walks: WalkedLine[], played: string[]): WalkedLine[] {
  return walks.filter((w) => w.steps.length >= played.length && played.every((u, i) => w.steps[i].uci === u));
}

const byPriority = (a: WalkedLine, b: WalkedLine) => a.line.priority - b.line.priority;

export interface Expected {
  step: Step;
  /** Notizen zur Stellung nach diesem Zug (Idee des Zugs) */
  notes: string[];
  lines: string[];
}

/** Der Repertoirezug nach den gespielten Zügen; im Boss-Modus aus der Bossvariante. */
export function expected(walks: WalkedLine[], played: string[], target?: string | null): Expected | null {
  const n = played.length;
  let m = matching(walks, played).filter((w) => w.steps.length > n);
  const t = target ? m.find((w) => w.line.id === target) : undefined;
  if (t) m = [t, ...m.filter((w) => w !== t && w.steps[n].uci === t.steps[n].uci)];
  else m.sort(byPriority);
  if (!m.length) return null;
  const step = m[0].steps[n];
  const same = m.filter((w) => w.steps[n].uci === step.uci);
  const notes = [...new Set(same.flatMap((w) => w.line.notes.filter((x) => x.ply === n).map((x) => x.text)))];
  return { step, notes, lines: same.map((w) => w.line.id) };
}

/** Prüft einen eigenen Zug: Repertoire oder nicht */
export function isRepertoireMove(walks: WalkedLine[], played: string[], uci: string, target?: string | null): boolean {
  return expected(walks, played, target)?.step.uci === uci;
}

export interface Choice {
  step: Step;
  weight: number;
  /** Varianten, die mit diesem Zug weitergehen */
  lines: string[];
}

/** Gegnerzüge, die das Paket nach den gespielten Zügen kennt, mit Gewicht. */
export function opponentChoices(walks: WalkedLine[], played: string[], club?: ClubStats): Choice[] {
  const n = played.length;
  const m = matching(walks, played).filter((w) => w.steps.length > n);
  const groups = new Map<string, { step: Step; prio: number; lines: string[] }>();
  for (const w of m) {
    const s = w.steps[n];
    const g = groups.get(s.uci);
    if (g) {
      g.prio = Math.max(g.prio, PRIORITY_WEIGHT[w.line.priority]);
      g.lines.push(w.line.id);
    } else groups.set(s.uci, { step: s, prio: PRIORITY_WEIGHT[w.line.priority], lines: [w.line.id] });
  }
  const list = [...groups.values()];
  if (!list.length) return [];
  const stats = club?.[epdAfter(m[0].steps, n)];
  if (stats && stats.total >= CLUB_MIN) {
    const share = (s: Step) => stats.moves.filter((x) => x.san === s.san || x.uci === s.uci).reduce((a, x) => Math.max(a, x.share), 0);
    const shares = list.map((g) => share(g.step));
    const pos = shares.filter((x) => x > 0);
    if (pos.length) {
      // Was das Paket kennt, im Verein aber kaum vorkommt, bleibt selten möglich
      const floor = Math.min(...pos) / 4;
      return list.map((g, i) => ({ step: g.step, weight: shares[i] > 0 ? shares[i] : floor, lines: g.lines }));
    }
  }
  return list.map((g) => ({ step: g.step, weight: g.prio, lines: g.lines }));
}

export function pickWeighted<T extends { weight: number }>(xs: T[], rnd: () => number = Math.random): T {
  const sum = xs.reduce((a, x) => a + Math.max(0, x.weight), 0);
  let r = rnd() * sum;
  for (const x of xs) {
    r -= Math.max(0, x.weight);
    if (r < 0) return x;
  }
  return xs[xs.length - 1];
}

/** Variante, die mit diesen Zügen endet; bei mehreren die wichtigste */
export function endingLine(walks: WalkedLine[], played: string[]): WalkedLine | undefined {
  return matching(walks, played)
    .filter((w) => w.steps.length === played.length)
    .sort(byPriority)[0];
}

export type Decision = { kind: 'move'; step: Step; lines: string[] } | { kind: 'end'; lineId: string | null };

/**
 * Was der Gegner jetzt tut: einen Zug aus dem Paket spielen oder die Partie beenden, weil die Variante zu Ende ist.
 * Geht eine längere Variante weiter, entscheidet die Priorität, ob die kürzere hier endet.
 */
export function decide(walks: WalkedLine[], played: string[], opts: { club?: ClubStats; target?: string | null } = {}, rnd: () => number = Math.random): Decision {
  const n = played.length;
  if (opts.target) {
    const t = walks.find((w) => w.line.id === opts.target);
    if (t && matching([t], played).length) {
      if (n >= t.steps.length) return { kind: 'end', lineId: t.line.id };
      return { kind: 'move', step: t.steps[n], lines: [t.line.id] };
    }
  }
  const choices = opponentChoices(walks, played, opts.club);
  const ends = endingLine(walks, played);
  if (!choices.length) return { kind: 'end', lineId: ends?.line.id ?? null };
  if (ends) {
    const stop = PRIORITY_WEIGHT[ends.line.priority];
    const go = choices.reduce((a, c) => a + Math.max(...c.lines.map((id) => PRIORITY_WEIGHT[walks.find((w) => w.line.id === id)!.line.priority])), 0);
    if (rnd() * (stop + go) < stop) return { kind: 'end', lineId: ends.line.id };
  }
  const c = pickWeighted(choices, rnd);
  return { kind: 'move', step: c.step, lines: c.lines };
}

/** Gefährliche Nebenvarianten, die im Boss-Modus vorkommen */
export const bossLines = (walks: WalkedLine[]): WalkedLine[] => walks.filter((w) => w.line.danger === true);

/** Bossvariante für eine Partie, nach Priorität gewichtet */
export function pickBoss(walks: WalkedLine[], rnd: () => number = Math.random): WalkedLine | null {
  const b = bossLines(walks);
  return b.length ? pickWeighted(b.map((w) => ({ w, weight: PRIORITY_WEIGHT[w.line.priority] })), rnd).w : null;
}

/** Variante für das Ergebnis, wenn die Partie mittendrin endet: die Bossvariante oder die wichtigste passende */
export function currentLine(walks: WalkedLine[], played: string[], target?: string | null): string | null {
  if (target) return target;
  const m = matching(walks, played).sort((a, b) => a.line.priority - b.line.priority || a.steps.length - b.steps.length);
  return m[0]?.line.id ?? null;
}

export interface SparringMiss {
  epd: string;
  /** Repertoirezug (UCI) */
  expected: string;
  /** gespielter Zug (UCI) */
  played: string;
  expectedSan: string;
  playedSan: string;
  /** Züge (SAN) bis zu dieser Stellung, für Karten der Wiederholung */
  line: string[];
  ply: number;
  /** Verlust laut Stockfish in Prozentpunkten, falls bekannt */
  loss?: number;
}

export interface SparringResult {
  lineId: string;
  boss: boolean;
  misses: SparringMiss[];
  /** false, wenn du aufgegeben hast */
  finished: boolean;
  /** gespielte Halbzüge */
  plies: number;
}

/** Zugnummer, bis zu der du ohne Fehler im Repertoire geblieben bist; null = noch kein eigener Zug */
export function repertoireUntil(side: Color, plies: number, misses: Pick<SparringMiss, 'ply'>[]): number | null {
  const first = misses.length ? Math.min(...misses.map((m) => m.ply)) : plies;
  // letzter eigener Halbzug vor dem ersten Fehler
  let p = first - 1;
  while (p >= 0 && !isMyPly(side, p)) p--;
  return p < 0 ? null : Math.floor(p / 2) + 1;
}
