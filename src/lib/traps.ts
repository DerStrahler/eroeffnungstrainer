import { after, walk, winProb, type Step } from './chess';
import type { PackTrap } from './pack';
import { epdAfter, isMyPly } from './sparring';
import type { Color, Eval } from './types';

/*
 * Fallen-Training: Die Züge bis zum Fehler laufen von selbst ab.
 *   for      Der Gegner macht den Fehler sans[mistake], du findest den bestrafenden Zug sans[mistake + 1].
 *   against  Du bist bei sans[mistake] am Zug und weichst der Falle mit answer aus.
 */

/** Ein anderer Zug zählt, wenn er höchstens so viele Prozentpunkte schlechter ist als der Zug der Falle */
export const TRAP_EQUAL = 2;
/** Takt der vorgespielten Züge (ms) */
export const TRAP_TICK = 600;

export interface TrapPlan {
  trap: PackTrap;
  /** alle Züge der Falle */
  steps: Step[];
  /** Halbzug, an dem du ziehst */
  task: number;
  /** Stellung, in der du ziehst */
  epd: string;
  /** der gesuchte Zug: bestrafen (for) oder ausweichen (against) */
  want: Step;
  /** bei against: der Zug, mit dem du hineinfällst */
  trapMove?: Step;
}

/** Bereitet eine Falle vor; null, wenn sie nicht zu deiner Seite passt oder Züge ungültig sind. */
export function trapPlan(trap: PackTrap, side: Color): TrapPlan | null {
  const steps = walk(trap.sans);
  if (steps.length !== trap.sans.length || !Number.isInteger(trap.mistake) || trap.mistake < 0 || trap.mistake >= steps.length) return null;
  if (trap.side === 'for') {
    const task = trap.mistake + 1;
    if (isMyPly(side, trap.mistake) || task >= steps.length) return null;
    return { trap, steps, task, epd: epdAfter(steps, task), want: steps[task] };
  }
  const task = trap.mistake;
  if (!isMyPly(side, task) || !trap.answer) return null;
  const epd = epdAfter(steps, task);
  const ans = walk([trap.answer], epd)[0];
  if (!ans || ans.uci === steps[task].uci) return null;
  return { trap, steps, task, epd, want: ans, trapMove: steps[task] };
}

/** Züge, die vor deiner Aufgabe von selbst ablaufen (bei for einschließlich des Fehlers) */
export const introSteps = (p: TrapPlan): Step[] => p.steps.slice(0, p.task);

export type TrapMoveKind = 'want' | 'trap' | 'other';

/** Einordnung eines Zugs in der Aufgabenstellung, ohne Stockfish */
export function classify(p: TrapPlan, uci: string): TrapMoveKind {
  if (uci === p.want.uci) return 'want';
  if (p.trapMove && uci === p.trapMove.uci) return 'trap';
  return 'other';
}

/**
 * Ist ein anderer Zug ebenso gut wie der gesuchte? Verglichen werden die Bewertungen der beiden
 * Folgestellungen aus deiner Sicht; höchstens TRAP_EQUAL Prozentpunkte Unterschied.
 */
export function equallyGood(want: Pick<Eval, 'cp' | 'mate'>, played: Pick<Eval, 'cp' | 'mate'>, side: Color, margin = TRAP_EQUAL): { ok: boolean; loss: number } {
  const loss = Math.max(0, winProb(want, side) - winProb(played, side));
  return { ok: loss <= margin, loss };
}

/** Züge, die nach deinem Zug von selbst weiterlaufen */
export function outroSteps(p: TrapPlan, kind: TrapMoveKind): Step[] {
  if (p.trap.side === 'for') return kind === 'want' ? p.steps.slice(p.task + 1) : [];
  // Bei against zeigt der Rest der Folge, was nach dem Hineinfallen passiert
  return kind === 'trap' ? p.steps.slice(p.task + 1) : [];
}

/** Weg der Partie bis einschließlich deines Zugs */
export function pathWith(p: TrapPlan, uci: string): Step[] | null {
  const own = after(p.epd, uci);
  return own ? [...introSteps(p), own] : null;
}
