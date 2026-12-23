import type { Card, Color } from './types';

const MIN = 60e3;
const DAY = 86400e3;
/** Abstände bis zur nächsten Wiederholung je Stufe */
export const STEPS = [10 * MIN, DAY, 3 * DAY, 7 * DAY, 16 * DAY, 35 * DAY, 90 * DAY];

export const cardId = (color: Color, epd: string): string => `${color}|${epd}`;
/**
 * Dieselbe Stellung kann in zwei Eröffnungen verschiedene Züge haben (Grundstellung: 1.d4 im London-System,
 * 1.e4 im Italiener). Die erste Karte einer Stellung behält die kurze ID, jede weitere bekommt den Zug dazu.
 */
export const moveCardId = (color: Color, epd: string, uci: string): string => `${color}|${epd}|${uci}`;
/** Die Karte genau zu diesem Zug in dieser Stellung, falls es sie gibt */
export function cardFor(cards: Map<string, Card>, color: Color, epd: string, uci: string): Card | undefined {
  const c = cards.get(cardId(color, epd));
  if (c && c.best === uci) return c;
  return cards.get(moveCardId(color, epd, uci));
}
/** ID für die Karte zu diesem Zug: die vorhandene oder die, unter der eine neue angelegt wird */
export function cardIdFor(cards: Map<string, Card>, color: Color, epd: string, uci: string): string {
  const hit = cardFor(cards, color, epd, uci);
  if (hit) return hit.id;
  return cards.has(cardId(color, epd)) ? moveCardId(color, epd, uci) : cardId(color, epd);
}

/** Richtig: eine Stufe höher. Falsch: zwei Stufen zurück und gleich noch einmal. */
export function review(c: Card, ok: boolean, now = Date.now()): Card {
  if (ok) {
    const box = Math.min(c.box + 1, STEPS.length - 1);
    return { ...c, box, reps: c.reps + 1, due: now + STEPS[box] };
  }
  const box = Math.max(0, c.box - 2);
  return { ...c, box, reps: c.reps + 1, lapses: c.lapses + 1, due: now + STEPS[0] };
}

export const isDue = (c: Card, now = Date.now()): boolean => c.due <= now;

/** Fällige Karten, wichtigste zuerst: echte Fehler vor Kurszügen, dann nach Gewicht. */
export function dueCards(cards: Iterable<Card>, now = Date.now()): Card[] {
  const w = (c: Card) => (c.source === 'fehler' ? 1000 + (c.wrongCount ?? 0) * (c.loss ?? 0) : 0);
  return [...cards].filter((c) => isDue(c, now)).sort((a, b) => w(b) - w(a) || a.due - b.due);
}

export function inWords(ms: number): string {
  if (ms < 60 * MIN) return `in ${Math.max(1, Math.round(ms / MIN))} Minuten`;
  if (ms < DAY) return `in ${Math.round(ms / (60 * MIN))} Stunden`;
  const d = Math.round(ms / DAY);
  return d === 1 ? 'morgen' : `in ${d} Tagen`;
}
