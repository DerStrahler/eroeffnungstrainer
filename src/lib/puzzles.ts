// Rätsel aus echten Partien mit der eigenen Eröffnung (Lichess-Rätseldatenbank, CC0).
// Daten: src/data/puzzles/<paket>.json, erzeugt von scripts/build-puzzles.mjs.
import { posFrom, playUci } from './chess';
import { STEPS } from './srs';
import type { Color } from './types';

export interface Puzzle {
  id: string;
  /** Stellung vor dem Gegnerzug, mit dem das Rätsel beginnt */
  fen: string;
  /** moves[0] spielt der Gegner, danach abwechselnd du und er */
  moves: string[];
  rating: number;
  themes: string[];
  side: Color;
  opening: string;
  game: string;
}

export interface PuzzleSet {
  schema: 1;
  pack: string;
  side: Color;
  source: string;
  license: string;
  credit: string;
  puzzleUrl: string;
  puzzles: Puzzle[];
}

/** Lernstand eines Rätsels. Ab box 2 gilt es als sicher gelöst und kommt nicht wieder. */
export interface PuzzleRec {
  box: number;
  due: number;
  tries: number;
  /** beim ersten Versuch gelöst */
  first: boolean;
}

export const DONE_BOX = 2;
export const START_ELO = 1200;

const files = import.meta.glob<PuzzleSet>('../data/puzzles/*.json', { import: 'default' });
const byKey = new Map(Object.entries(files).map(([p, load]) => [p.replace(/^.*\/|\.json$/g, ''), load]));

/** Name der Rätseldatei zu einem Paket: gleiche ID, sonst die ID ohne "basis-" */
export function puzzleKey(packId: string): string | null {
  for (const k of [packId, packId.replace(/^basis-/, '')]) if (byKey.has(k)) return k;
  return null;
}

const cache = new Map<string, Promise<PuzzleSet>>();
export function loadPuzzles(packId: string): Promise<PuzzleSet> | null {
  const k = puzzleKey(packId);
  if (!k) return null;
  if (!cache.has(k)) cache.set(k, byKey.get(k)!());
  return cache.get(k)!;
}

export const epdOfFen = (fen: string): string => fen.split(' ').slice(0, 4).join(' ');

/**
 * Prüft deinen Zug an Stelle k (ungerade) der Lösung. Wie bei Lichess zählt beim letzten Zug
 * jedes Matt, auch wenn es nicht der hinterlegte Zug ist.
 */
export function checkMove(fen: string, moves: string[], k: number, uci: string): boolean {
  if (uci === moves[k]) return true;
  if (k !== moves.length - 1) return false;
  const pos = posFrom(epdOfFen(fen));
  for (const m of moves.slice(0, k)) playUci(pos, m);
  return Boolean(playUci(pos, uci)) && pos.isCheckmate();
}

/** Erwartetes Ergebnis wie bei Elo; nur der erste Versuch an einem Rätsel ändert den Rätselwert */
export function nextElo(elo: number, rating: number, solved: boolean, tries: number): number {
  const exp = 1 / (1 + 10 ** ((rating - elo) / 400));
  const k = tries < 20 ? 40 : 20;
  return Math.round(elo + k * ((solved ? 1 : 0) - exp));
}

export function recordResult(rec: PuzzleRec | undefined, solved: boolean, now = Date.now()): PuzzleRec {
  if (!rec) return solved ? { box: DONE_BOX, due: 0, tries: 1, first: true } : { box: 0, due: now + STEPS[0], tries: 1, first: false };
  if (!solved) return { ...rec, box: 0, due: now + STEPS[0], tries: rec.tries + 1 };
  const box = rec.box + 1;
  return { ...rec, box, due: box >= DONE_BOX ? 0 : now + STEPS[box], tries: rec.tries + 1 };
}

/**
 * Auswahl für eine Runde: erst nicht gelöste Rätsel, die wieder fällig sind, dann neue nahe am eigenen
 * Rätselwert (zufällig aus den nächstgelegenen, damit nicht immer dieselben kommen).
 */
export function pickPuzzles(set: PuzzleSet, recs: Record<string, PuzzleRec>, elo: number, n: number, now = Date.now(), rand = Math.random): Puzzle[] {
  const due = set.puzzles.filter((p) => recs[p.id] && recs[p.id].box < DONE_BOX && recs[p.id].due <= now).sort((a, b) => recs[a.id].due - recs[b.id].due);
  const fresh = set.puzzles.filter((p) => !recs[p.id]).sort((a, b) => Math.abs(a.rating - elo) - Math.abs(b.rating - elo));
  const pool = fresh.slice(0, Math.max(n * 3, 6));
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  // Leichtere zuerst: Eine Runde soll mit einem Erfolg beginnen
  const pick = [...due.slice(0, n), ...pool.slice(0, Math.max(0, n - due.length)).sort((a, b) => a.rating - b.rating)];
  return pick.slice(0, n);
}

export function puzzleStats(set: PuzzleSet, recs: Record<string, PuzzleRec>, now = Date.now()) {
  let solved = 0;
  let due = 0;
  for (const p of set.puzzles) {
    const r = recs[p.id];
    if (!r) continue;
    if (r.box >= DONE_BOX) solved++;
    else if (r.due <= now) due++;
  }
  return { total: set.puzzles.length, solved, due, fresh: set.puzzles.filter((p) => !recs[p.id]).length };
}

/** Deutsche Namen der taktischen Motive (Lichess-Themen); Länge und Phase werden nicht angezeigt */
export const THEME: Record<string, string> = {
  fork: 'Gabel',
  pin: 'Fesselung',
  skewer: 'Spieß',
  discoveredAttack: 'Abzugsangriff',
  doubleCheck: 'Doppelschach',
  hangingPiece: 'Hängende Figur',
  trappedPiece: 'Gefangene Figur',
  sacrifice: 'Opfer',
  deflection: 'Ablenkung',
  attraction: 'Hinlenkung',
  clearance: 'Räumung',
  interference: 'Verstellung',
  intermezzo: 'Zwischenzug',
  quietMove: 'Stiller Zug',
  defensiveMove: 'Verteidigung',
  capturingDefender: 'Verteidiger beseitigen',
  xRayAttack: 'Röntgenangriff',
  zugzwang: 'Zugzwang',
  kingsideAttack: 'Königsangriff',
  queensideAttack: 'Angriff am Damenflügel',
  exposedKing: 'Offener König',
  advancedPawn: 'Weit vorgerückter Bauer',
  promotion: 'Umwandlung',
  underPromotion: 'Unterverwandlung',
  enPassant: 'En passant',
  castling: 'Rochade',
  mate: 'Matt',
  mateIn1: 'Matt in 1',
  mateIn2: 'Matt in 2',
  mateIn3: 'Matt in 3',
  mateIn4: 'Matt in 4',
  mateIn5: 'Langes Matt',
  backRankMate: 'Grundreihenmatt',
  smotheredMate: 'Ersticktes Matt',
  anastasiaMate: 'Anastasias Matt',
  arabianMate: 'Arabisches Matt',
  bodenMate: 'Bodens Matt',
  doubleBishopMate: 'Läuferpaar-Matt',
  dovetailMate: 'Schwalbenschwanzmatt',
  hookMate: 'Hakenmatt',
  killBoxMate: 'Kastenmatt',
  vukovicMate: 'Vuković-Matt',
  balestraMate: 'Balestra-Matt',
  blindSwineMate: 'Blinde-Schweine-Matt',
  cornerMate: 'Eckmatt',
  epauletteMate: 'Epaulettenmatt',
  operaMate: 'Opernmatt',
  pillsburysMate: 'Pillsburys Matt',
  morphysMate: 'Morphys Matt',
  triangleMate: 'Dreiecksmatt',
  swallowstailMate: 'Schwalbenschwanzmatt',
  crushing: 'Entscheidender Vorteil',
  advantage: 'Vorteil',
  equality: 'Ausgleich',
};
