import type { Color } from './types';

/*
 * Wissenspaket: alles, was die App über eine Eröffnung weiß, in einem festen Aufbau.
 * Ausgearbeitete Pakete liegen als JSON in src/data/packs/; für jede andere Eröffnung
 * erzeugt die App ein automatisches Paket im selben Aufbau. Beschreibung: docs/wissenspaket.md
 */

export type Priority = 1 | 2 | 3;
export const PRIORITY_NAME: Record<Priority, string> = { 1: 'Pflicht', 2: 'Wichtig', 3: 'Vertiefung' };

export interface PackNote {
  /** Index in sans: Der Text gehört zur Stellung nach diesem Halbzug */
  ply: number;
  /** Deutsch; Züge in Backticks, z. B. `Nf3` */
  text: string;
}

/** Auf welche Gegnerzüge welche Antwort folgt; das Brett zeigt daraus farbige Pfeile */
export interface PackReply {
  /** Gegnerzüge mit derselben Antwort */
  on: string[];
  /** deine Antwort; mehrere sind gleich gut, die erste ist die Empfehlung */
  play: string[];
  why?: string;
  /** Der Gegner weicht schon früher ab: Index seines Zugs in sans, den er durch einen Zug aus on ersetzt */
  at?: number;
  /** Züge, die nach der Endstellung (oder vor dem ersetzten Zug) noch kommen, bevor der Gegner on spielt */
  after?: string[];
}

export interface PackLine {
  /** eindeutig im Paket, klein-mit-bindestrich */
  id: string;
  name: string;
  /** Variante, von der diese abzweigt; null = Stamm */
  parent: string | null;
  /** vollständige Zugfolge ab der Grundstellung, SAN mit englischen Buchstaben */
  sans: string[];
  priority: Priority;
  /** ungefährer Anteil auf Vereinsniveau, in Prozent der Partien am Abzweig */
  share?: number;
  notes: PackNote[];
  /** Wie es nach dem letzten Zug weitergeht, als Text (Quiz, und wenn replies und setup fehlen) */
  plan: string;
  /** Dasselbe als Züge: Antworten auf die Züge des Gegners */
  replies?: PackReply[];
  /** dein weiterer Aufbau der Reihe nach, z. B. ["Nf6", "Bd6/Be7", "O-O"] */
  setup?: string[];
  /** ein Satz, den man sich merken soll */
  remember?: string;
  /** gefährliche Nebenvariante des Gegners; erscheint im Sparring als „Boss“ */
  danger?: boolean;
  /** eigene Züge, die Stockfish leicht schlechter findet und die trotzdem gewollt sind (Index in sans) */
  accept?: { ply: number; why: string }[];
}

export interface PackTrap {
  id: string;
  name: string;
  /** for = du stellst sie, against = du musst ihr ausweichen */
  side: 'for' | 'against';
  sans: string[];
  /** Index des Fehlzugs in sans */
  mistake: number;
  /** bei against: der richtige Zug statt sans[mistake] */
  answer?: string;
  text: string;
}

export interface PackIdea {
  title: string;
  text: string;
}

export interface PackVideo {
  url: string;
  title: string;
  channel: string;
  lang: 'de' | 'en';
  /** in eigenen Worten: worum es geht und für wen */
  about: string;
  /** ids der Varianten, die das Video behandelt */
  lines?: string[];
}

export interface PackSource {
  title: string;
  url: string;
  license?: string;
}

export interface Pack {
  schema: 1;
  id: string;
  name: string;
  nameEn: string;
  side: Color;
  /** kuratiert = ausgearbeitet (src/data/packs), basis = aus den Kursen von alpha 1.0, automatisch = von der App erzeugt */
  origin: 'kuratiert' | 'basis' | 'automatisch';
  /** gemeinsamer Anfang aller Varianten */
  start: string[];
  eco: string[];
  /** OpeningTags der Lichess-Rätseldatenbank */
  puzzleTags: string[];
  summary: string;
  ideas: PackIdea[];
  lines: PackLine[];
  traps: PackTrap[];
  videos: PackVideo[];
  sources: PackSource[];
  /** ISO-Datum der letzten Überarbeitung */
  updated: string;
}

const files = import.meta.glob<Pack>('../data/packs/*.json', { import: 'default' });

/** Ausgearbeitete Pakete; werden erst bei Bedarf geladen. */
export async function loadPacks(): Promise<Pack[]> {
  const all = await Promise.all(Object.values(files).map((f) => f()));
  return all.sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

/** Kinder je Variante, Stamm(e) unter null */
export function lineChildren(p: Pick<Pack, 'lines'>): Map<string | null, PackLine[]> {
  const m = new Map<string | null, PackLine[]>();
  for (const l of p.lines) {
    const k = l.parent;
    if (!m.has(k)) m.set(k, []);
    m.get(k)!.push(l);
  }
  return m;
}

/** Halbzug, ab dem eine Variante von ihrer Elternvariante abweicht */
export function branchPly(line: PackLine, parent: PackLine | undefined): number {
  if (!parent) return 0;
  let i = 0;
  while (i < line.sans.length && i < parent.sans.length && line.sans[i] === parent.sans[i]) i++;
  return i;
}
