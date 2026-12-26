import type { PackReply } from './pack';
export type Color = 'white' | 'black';
export type TimeClass = 'bullet' | 'blitz' | 'rapid' | 'daily';

/** Eine importierte Partie, auf die Eröffnungsphase gekürzt. */
export interface Game {
  id: string;
  user: string;
  url: string;
  /** Ende der Partie (ms) */
  t: number;
  tc: TimeClass;
  /** Grundbedenkzeit in Sekunden, 0 bei Fernschach */
  base: number;
  color: Color;
  score: 0 | 0.5 | 1;
  reason: string;
  my: number;
  opp: number;
  oppName: string;
  /** Halbzüge der ganzen Partie */
  plies: number;
  sans: string[];
  ucis: string[];
  /** Stellung vor Halbzug i; hat einen Eintrag mehr als sans */
  epds: string[];
  /** Sekunden je Halbzug, -1 = unbekannt */
  spent: number[];
}

export interface Opening {
  eco: string;
  name: string;
  sans: string[];
  epd: string;
}

/** Bewertung immer aus Sicht von Weiß. */
export interface Eval {
  epd: string;
  cp?: number;
  mate?: number;
  best?: string;
  pv: string[];
  depth: number;
}

/** Einer von mehreren Zügen, die Stockfish in einer Stellung bewertet; Werte aus Sicht von Weiß. */
export interface Line {
  uci: string;
  cp?: number;
  mate?: number;
  pv: string[];
}

export interface MoveStat {
  uci: string;
  san: string;
  child: string;
  n: number;
  w: number;
  d: number;
  l: number;
  /** Summe des Anteils an der Grundbedenkzeit und Anzahl der Messungen */
  timeShare: number;
  timeSecs: number;
  timeN: number;
  last: number;
  games: string[];
}

export interface TreeNode {
  epd: string;
  ply: number;
  n: number;
  moves: Map<string, MoveStat>;
  /** häufigster Weg hierher */
  line: string[];
}

export type Tree = Map<string, TreeNode>;

export interface Card {
  id: string;
  color: Color;
  epd: string;
  line: string[];
  source: 'fehler' | 'kurs';
  course?: string;
  opening: string;
  best: string;
  bestSan: string;
  wrongSan?: string;
  wrongUci?: string;
  wrongCount?: number;
  loss?: number;
  note?: string;
  box: number;
  due: number;
  reps: number;
  lapses: number;
  added: number;
}

export interface CourseLine {
  name: string;
  sans: string[];
  /** wie es nach dem letzten Zug weitergeht */
  note?: string;
  /** Texte zu einzelnen Zügen (Index in sans) */
  notes?: { ply: number; text: string }[];
  replies?: PackReply[];
  setup?: string[];
  remember?: string;
}

export interface Course {
  id: string;
  name: string;
  color: Color;
  lines: CourseLine[];
  created: number;
  origin: 'guide' | 'auto';
}

export interface Filter {
  months: number;
  tcs: TimeClass[];
}

export type PieceSetId = 'cburnett' | 'merida';
export type BoardId = 'holz' | 'nussbaum' | 'wald' | 'meer' | 'stein' | 'flieder';

export interface Settings {
  user: string;
  depth: number;
  maxMove: number;
  workers: number;
  theme: 'auto' | 'light' | 'dark';
  filter: Filter;
  /** gewählte Eröffnungen (Paket-IDs), leer = noch nicht gewählt */
  repertoire: string[];
  /** Eröffnungen aus dem Repertoire, die in der Tagesrunde gerade Pause haben */
  paused: string[];
  /** Partie-Echo: Partien mit diesen Bedenkzeiten zählen */
  echoTcs: TimeClass[];
  /** Partie-Echo: neue Gegnerzüge von selbst als Ast aufnehmen */
  echoGrow: boolean;
  /** Töne bei Zügen und für richtig/falsch */
  sound: boolean;
  /** Lautstärke 0 bis 100 */
  volume: number;
  /** Breite der großen Bretter in Pixeln (höchstens so breit, wie das Fenster erlaubt) */
  boardSize: number;
  /** Figurensatz und Brettfarbe, siehe ui/look.ts */
  pieces: PieceSetId;
  board: BoardId;
}
