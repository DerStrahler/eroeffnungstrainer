/*
 * Repertoire: verbindet Wissenspakete mit dem Lernstand (Karten je Stellung).
 * Alles hier ist reine Logik ohne Speicher und ohne Oberfläche, damit es sich testen lässt.
 */
import { START, fig, markMoves, walk, type Step } from './chess';
import { family } from './openings';
import type { Guide } from './guides';
import { branchPly, type Pack, type PackLine, type Priority } from './pack';
import { cardFor, isDue } from './srs';
import type { Branch, GrowthEvent, Stage, TreeModel } from './growth';
import { STAGES } from './growth';
import type { Card, Color, Course, Game, TimeClass } from './types';

// ---------- Aufbereitung eines Pakets ----------


/** Text mit Zugmarkierung (`Qb6`) als reiner Text mit Figurensymbolen */
export const plain = (t: string): string => markMoves(t).split('`').map((x, i) => (i % 2 ? fig(x) : x)).join('');

export interface LineInfo {
  line: PackLine;
  steps: Step[];
  /** Stellung vor Halbzug i; ein Eintrag mehr als sans */
  epds: string[];
  /** Stellungen, in denen du in dieser Variante ziehst */
  own: string[];
  /** dein Zug (UCI) in jeder deiner Stellungen dieser Variante */
  moves: Map<string, string>;
  /** davon die ab der Abzweigung: der eigene Abschnitt des Asts */
  seg: string[];
  fork: number;
}

export interface PackIndex {
  pack: Pack;
  lines: LineInfo[];
  /** Stellung mit dir am Zug → dein Repertoirezug (SAN und UCI) und die erste Variante dazu */
  mine: Map<string, { san: string; uci: string; line: string; ply: number }>;
  /** Stellung mit dem Gegner am Zug → abgedeckte Gegnerzüge (SAN) */
  theirs: Map<string, Set<string>>;
  /** Endstellungen der Varianten (Gegner am Zug, danach gilt der Plan) */
  ends: Map<string, string>;
}

const indexes = new WeakMap<Pack, PackIndex>();

export interface PositionNote {
  text: string;
  pack: string;
  line: string;
}

/** Deutsche Kurstexte zu genau dieser Stellung, aus allen Eröffnungen (auch nach Zugumstellung); gleiche Texte nur einmal */
export function notesAt(packs: Iterable<Pack>, epd: string): PositionNote[] {
  const out: PositionNote[] = [];
  const seen = new Set<string>();
  for (const pack of packs)
    for (const info of indexPack(pack).lines)
      for (const n of info.line.notes ?? [])
        if (info.epds[n.ply + 1] === epd && !seen.has(n.text)) {
          seen.add(n.text);
          out.push({ text: n.text, pack: pack.name, line: info.line.name });
        }
  return out;
}

/** Variante, die genau in dieser Stellung endet: Ihr Plan gilt hier. first = dieses Paket zuerst ansehen */
export function lineEndingAt(packs: Iterable<Pack>, epd: string, first?: string): PackLine | undefined {
  const all = [...packs].sort((a, b) => Number(b.id === first) - Number(a.id === first));
  for (const pack of all) {
    const id = indexPack(pack).ends.get(epd);
    if (id !== undefined) return pack.lines.find((l) => l.id === id);
  }
  return undefined;
}

export function indexPack(pack: Pack): PackIndex {
  const hit = indexes.get(pack);
  if (hit) return hit;
  const me = pack.side === 'white' ? 0 : 1;
  const byId = new Map(pack.lines.map((l) => [l.id, l]));
  const mine: PackIndex['mine'] = new Map();
  const theirs: PackIndex['theirs'] = new Map();
  const ends: PackIndex['ends'] = new Map();
  const lines: LineInfo[] = [];
  for (const line of pack.lines) {
    const steps = walk(line.sans);
    if (steps.length !== line.sans.length) continue; // ungültige Variante überspringen
    const epds = [START, ...steps.map((s) => s.epd)];
    const own: string[] = [];
    const moves = new Map<string, string>();
    for (let i = 0; i < steps.length; i++) {
      if (i % 2 === me) {
        own.push(epds[i]);
        if (!moves.has(epds[i])) moves.set(epds[i], steps[i].uci);
        if (!mine.has(epds[i])) mine.set(epds[i], { san: steps[i].san, uci: steps[i].uci, line: line.id, ply: i });
      } else {
        if (!theirs.has(epds[i])) theirs.set(epds[i], new Set());
        theirs.get(epds[i])!.add(steps[i].san);
      }
    }
    ends.set(epds.at(-1)!, line.id);
    const fork = branchPly(line, line.parent ? byId.get(line.parent) : undefined);
    // Die Startzüge (1.e4 c6) teilen alle Varianten; sie lassen keinen Ast wachsen, auch nicht den Stamm
    const from = Math.max(fork, pack.start?.length ?? 0);
    const seg = [...new Set(epds.slice(from, -1).filter((_, k) => (from + k) % 2 === me))];
    lines.push({ line, steps, epds, own: [...new Set(own)], moves, seg, fork });
  }
  const ix = { pack, lines, mine, theirs, ends };
  indexes.set(pack, ix);
  return ix;
}

/** Welche Stelle im Repertoire ein Paket füllt */
export type Slot = 'white' | 'e4' | 'd4' | 'andere';
export const SLOT_NAME: Record<Slot, string> = { white: 'Mit Weiß', e4: 'Gegen 1.e4', d4: 'Gegen 1.d4', andere: 'Mit Schwarz' };
export const slotOf = (p: Pick<Pack, 'side' | 'start'>): Slot => (p.side === 'white' ? 'white' : p.start[0] === 'e4' ? 'e4' : p.start[0] === 'd4' ? 'd4' : 'andere');

// ---------- Lernstand je Variante ----------

/** Mindeststufe der Karte (srs.ts STEPS) für Bronze, Silber, Gold */
export const STAGE_BOX = { bronze: 1, silber: 3, gold: 5 } as const;

/**
 * Die Stufe gilt für die ganze Variante (auch den gemeinsamen Stamm): Wer eine Abzweigung kann, kann auch den Weg dorthin.
 * Knospe, Fälligkeit und Größe zählen nur den eigenen Abschnitt, sonst würden mit dem Stamm alle Äste zugleich wachsen und welken.
 */
export interface LineState {
  stage: Stage;
  progress: number;
  /** fällige Stellungen im eigenen Abschnitt */
  due: number;
  /** eigene Stellungen im eigenen Abschnitt */
  size: number;
  /** Karten, die es zum eigenen Abschnitt schon gibt */
  known: number;
}

export function lineState(info: LineInfo, color: Color, cards: Map<string, Card>, now = Date.now()): LineState {
  // nur Karten zu genau dem Zug dieser Variante: eine Karte mit einem anderen Zug gehört zu einer anderen Eröffnung
  const card = (e: string) => cardFor(cards, color, e, info.moves.get(e)!);
  const cs = info.own.map(card);
  const seg = (info.seg.length ? info.seg : info.own).map(card);
  const size = seg.length;
  const known = seg.filter(Boolean).length;
  const due = seg.filter((c) => c && isDue(c, now)).length;
  const at = (box: number) => cs.filter((c) => c && c.box >= box).length / Math.max(1, cs.length);
  let stage: Stage;
  let progress: number;
  if (!known) (stage = 'knospe'), (progress = 0);
  else if (at(STAGE_BOX.bronze) < 1) (stage = 'lernend'), (progress = Math.max(0.1, at(STAGE_BOX.bronze)));
  else if (at(STAGE_BOX.silber) < 1) (stage = 'bronze'), (progress = at(STAGE_BOX.silber));
  else if (at(STAGE_BOX.gold) < 1) (stage = 'silber'), (progress = at(STAGE_BOX.gold));
  else (stage = 'gold'), (progress = 1);
  return { stage, progress, due, size, known };
}

export function treeModel(pack: Pack, cards: Map<string, Card>, now = Date.now()): TreeModel {
  const ix = indexPack(pack);
  const branches: Branch[] = ix.lines.map((info) => {
    const s = lineState(info, pack.side, cards, now);
    return {
      id: info.line.id,
      parent: info.line.parent,
      // Baum, Tooltips und Vorlesen bekommen reinen Text: `Qb6` wird zu ♕b6
      name: plain(info.line.name),
      priority: info.line.priority,
      plies: info.line.sans.length,
      fork: info.fork,
      stage: s.stage,
      progress: s.progress,
      due: s.due,
      size: s.size,
    };
  });
  return { packId: pack.id, name: pack.name, branches };
}

/** Zusammenfassung eines Pakets für Karten und Startseite */
export function packSummary(m: TreeModel): Record<Stage, number> & { due: number; total: number } {
  const out = { knospe: 0, lernend: 0, bronze: 0, silber: 0, gold: 0, due: 0, total: m.branches.length };
  for (const b of m.branches) {
    out[b.stage]++;
    if (b.due) out.due++;
  }
  return out;
}

// ---------- Wachstum seit dem letzten Ansehen ----------

export type Snapshot = Record<string, { stage: Stage; due: boolean }>;

export const snapshotOf = (m: TreeModel): Snapshot => Object.fromEntries(m.branches.map((b) => [b.id, { stage: b.stage, due: b.due > 0 }]));

export function growthEvents(prev: Snapshot | undefined, m: TreeModel): GrowthEvent[] {
  if (!prev) return [];
  const rank = (s: Stage) => STAGES.indexOf(s);
  const out: GrowthEvent[] = [];
  for (const b of m.branches) {
    const p = prev[b.id];
    if (!p) {
      // Neuer Ast (z. B. aus dem Partie-Echo): wächst, sobald er geübt wurde
      if (b.stage !== 'knospe') out.push({ branch: b.id, kind: 'spross', to: b.stage });
      continue;
    }
    if (p.stage === 'knospe' && b.stage !== 'knospe') out.push({ branch: b.id, kind: 'spross', from: p.stage, to: b.stage });
    else if (rank(b.stage) > rank(p.stage)) out.push({ branch: b.id, kind: 'stufe', from: p.stage, to: b.stage });
    if (p.due && !b.due) out.push({ branch: b.id, kind: 'gegossen' });
  }
  // Erst gießen, dann wachsen, dann Stufen: die schönste Animation zuletzt
  const order = { gegossen: 0, spross: 1, stufe: 2 };
  return out.sort((a, b) => order[a.kind] - order[b.kind]);
}

// ---------- Was als Nächstes dran ist ----------

/** Varianten in Lernreihenfolge: Pflicht vor Wichtig vor Vertiefung, Häufiges vor Seltenem, Eltern vor tiefen Kindern */
export function learnOrder(pack: Pack): PackLine[] {
  const byId = new Map(pack.lines.map((l) => [l.id, l]));
  const parentOf = (l: PackLine) => (l.parent && l.parent !== l.id ? byId.get(l.parent) : undefined);
  // Wo eine Variante abzweigt (erster eigener Halbzug); der Stamm beim ersten Gegnerzug nach dem Startzug
  const forks = new Map<string, number>();
  const shared = (l: PackLine): number => forks.get(l.id) ?? (forks.set(l.id, forkOf(l)), forks.get(l.id)!);
  const forkOf = (l: PackLine) => {
    const p = parentOf(l);
    if (!p) {
      const first = pack.start?.length ?? 0;
      return first % 2 === (pack.side === 'white' ? 1 : 0) ? first : first + 1;
    }
    let i = 0;
    while (i < l.sans.length && l.sans[i] === p.sans[i]) i++;
    return i;
  };
  // Wie wahrscheinlich die Variante auf Vereinsniveau aufs Brett kommt: Anteil am Abzweig mal Wahrscheinlichkeit
  // der Stellung dort. Zweigt sie dort ab, wo auch die Elternvariante abzweigt, zählt die Stellung davor.
  const reach = new Map<string, number>();
  const depth = new Map<string, number>();
  const at = (l: PackLine | undefined, ply: number, guard: number): number => {
    if (!l || guard > pack.lines.length) return 1;
    return ply <= shared(l) ? at(parentOf(l), ply, guard + 1) : reachOf(l, guard + 1);
  };
  const reachOf = (l: PackLine, guard = 0): number => {
    if (!reach.has(l.id)) reach.set(l.id, at(parentOf(l), shared(l), guard) * ((l.share ?? 100) / 100));
    return reach.get(l.id)!;
  };
  const depthOf = (l: PackLine, guard = 0): number => {
    const p = parentOf(l);
    return p && guard < pack.lines.length ? depthOf(p, guard + 1) + 1 : 0;
  };
  for (const l of pack.lines) (reachOf(l), depth.set(l.id, depthOf(l)));
  const index = new Map(pack.lines.map((l, i) => [l.id, i]));
  const out: PackLine[] = [];
  const seen = new Set<string>();
  // Je Priorität: zuerst die häufigste freie Variante; ohne Anteile Ebene für Ebene wie bisher
  for (const prio of [1, 2, 3] as Priority[]) {
    for (;;) {
      let best: PackLine | undefined;
      for (const l of pack.lines) {
        if (seen.has(l.id) || l.priority > prio) continue;
        const p = parentOf(l);
        // Wer erst nach wenigen gemeinsamen Zügen abzweigt, braucht die Elternvariante nicht vorher
        if (p && !seen.has(p.id) && shared(l) > SHALLOW_PLIES) continue;
        if (!best) best = l;
        else {
          const a = reach.get(l.id)!, b = reach.get(best.id)!;
          if (a > b || (a === b && (depth.get(l.id)! < depth.get(best.id)! || (depth.get(l.id) === depth.get(best.id) && index.get(l.id)! < index.get(best.id)!)))) best = l;
        }
      }
      if (!best) break;
      seen.add(best.id);
      out.push(best);
    }
  }
  for (const l of pack.lines) if (!seen.has(l.id)) out.push(l);
  return out;
}

/** bis zu so vielen gemeinsamen Halbzügen gilt eine Abzweigung als eigener Anfang (1.e4 c6 2.d4 statt 2.Nf3) */
const SHALLOW_PLIES = 4;

/** Nächste Variante, die du noch nie geübt hast */
export function nextLine(pack: Pack, cards: Map<string, Card>): PackLine | undefined {
  const ix = indexPack(pack);
  const info = new Map(ix.lines.map((x) => [x.line.id, x]));
  return learnOrder(pack).find((l) => {
    const x = info.get(l.id);
    return x && lineState(x, pack.side, cards).stage === 'knospe';
  });
}

/** So viele fällige Stellungen höchstens je Tagesrunde; ab hier kommt nichts Neues dazu */
export const DAILY_MAX_DUE = 25;
const DAILY_NEW_IF_BELOW = 20;

export interface DailyPlan {
  due: Card[];
  fresh: { pack: Pack; line: PackLine } | null;
}

/** Neue Variante reihum aus den Eröffnungen (je Tag eine andere zuerst), damit keine zu kurz kommt */
export function nextFresh(packs: Pack[], cards: Map<string, Card>, now = Date.now()): DailyPlan['fresh'] {
  const day = Math.floor(now / 86400e3);
  for (let k = 0; k < packs.length; k++) {
    const pack = packs[(day + k) % packs.length];
    const line = nextLine(pack, cards);
    if (line) return { pack, line };
  }
  return null;
}

/** Die Tagesrunde: Startseite und Runde nutzen dieselbe Auswahl. paused: Eröffnungen, die gerade nicht drankommen sollen */
export function dailyPlan(packs: Pack[], cards: Map<string, Card>, now = Date.now(), paused: Pack[] = []): DailyPlan {
  const due = dueQueue(packs, cards, DAILY_MAX_DUE, now, paused);
  return { due, fresh: due.length < DAILY_NEW_IF_BELOW ? nextFresh(packs, cards, now) : null };
}

/** Gehört die Karte zu einer gewählten Eröffnung? Gleiche Farbe und die Partie beginnt mit den Startzügen des Pakets. */
export const inPacks = (packs: Pack[], card: Pick<Card, 'color' | 'line'>): boolean =>
  startFit(packs, card) > 0;

/** Wie genau die Karte zu einer der Eröffnungen passt: Zahl der gemeinsamen Startzüge, 0 = gehört zu keiner */
const startFit = (packs: Pack[], card: Pick<Card, 'color' | 'line'>): number =>
  Math.max(0, ...packs.filter((p) => p.side === card.color && p.start.every((s, i) => card.line[i] === s)).map((p) => p.start.length));

/**
 * Fällige Karten für die Tagesrunde, wichtigste Varianten zuerst. Nur Karten aus den gewählten Eröffnungen:
 * Fehler aus anderen Eröffnungen (etwa ein paar Partien mit 1.e4) übt man über die Seite Analyse.
 * Karten einer pausierten Eröffnung fehlen, außer eine aktive Eröffnung braucht dieselbe Stellung.
 * Ohne gewählte Eröffnung zählen alle fälligen Karten.
 */
export function dueQueue(packs: Pack[], cards: Map<string, Card>, max = 25, now = Date.now(), paused: Pack[] = []): Card[] {
  const resting = new Set(paused.flatMap((p) => indexPack(p).lines.flatMap((l) => l.own.map((e) => cardFor(cards, p.side, e, l.moves.get(e)!)?.id ?? ''))));
  const weight = new Map<string, number>();
  for (const p of packs)
    for (const info of indexPack(p).lines)
      for (const e of info.own) {
        const id = cardFor(cards, p.side, e, info.moves.get(e)!)?.id;
        if (id) weight.set(id, Math.max(weight.get(id) ?? 0, 4 - info.line.priority));
      }
  // Fehler aus Partien stehen in keinem Kurs: Sie gehören zu der Eröffnung mit den meisten gemeinsamen Startzügen.
  // So zählt ein Fehler im Damengambit nicht zum London-System, nur weil beide mit 1.d4 beginnen.
  const near = (c: Card) => {
    const fit = startFit(packs, c);
    return fit > 0 && fit >= startFit(paused, c);
  };
  const all = !packs.length && !paused.length;
  const due = [...cards.values()].filter((c) => isDue(c, now) && (all || weight.has(c.id) || (!resting.has(c.id) && near(c))));
  const w = (c: Card) => (weight.get(c.id) ?? 0) * 1000 + (c.source === 'fehler' ? (c.wrongCount ?? 0) : 0);
  return due.sort((a, b) => w(b) - w(a) || a.due - b.due).slice(0, max);
}

// ---------- Pakete aus Kursen ----------

/** Ein Paket als Kurs, damit Lernen und Abfragen es nutzen können */
export const packCourse = (p: Pack): Course => ({
  id: `pack|${p.id}`,
  name: p.name,
  color: p.side,
  created: 0,
  origin: p.origin === 'automatisch' ? 'auto' : 'guide',
  lines: p.lines.map((l) => ({ name: l.name, sans: l.sans, note: l.plan, notes: l.notes, replies: l.replies, setup: l.setup, remember: l.remember })),
});

/** Eltern einer flachen Variantenliste: die frühere Variante mit dem längsten gemeinsamen Anfang */
export function inferParents(lines: { sans: string[] }[]): (number | null)[] {
  return lines.map((l, i) => {
    let best: number | null = null;
    let len = -1;
    for (let j = 0; j < lines.length; j++) {
      if (j === i) continue;
      // Nur frühere Varianten oder kürzere mit gleichem Anfang, damit kein Kreis entsteht
      if (j > i) continue;
      let k = 0;
      while (k < l.sans.length && k < lines[j].sans.length && l.sans[k] === lines[j].sans[k]) k++;
      if (k > len) (len = k), (best = j);
    }
    return best;
  });
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'variante';

function linesFrom(raw: { name: string; sans: string[]; note?: string }[]): PackLine[] {
  const parents = inferParents(raw);
  const ids: string[] = [];
  return raw.map((l, i) => {
    let id = slug(l.name.replace(/`/g, ''));
    while (ids.includes(id)) id += '-2';
    ids.push(id);
    const p = parents[i];
    return {
      id,
      name: l.name,
      parent: p === null ? null : ids[p],
      sans: l.sans,
      priority: (i === 0 ? 1 : i < 4 ? 2 : 3) as Priority,
      notes: [],
      plan: l.note ?? '',
    };
  });
}

const commonStart = (lines: string[][]): string[] => {
  if (!lines.length) return [];
  const out: string[] = [];
  for (let i = 0; ; i++) {
    const s = lines[0][i];
    if (s === undefined || lines.some((l) => l[i] !== s)) return out;
    out.push(s);
  }
};

/** Die Kurse aus alpha 1.0 als Pakete */
export function guidePack(g: Guide): Pack {
  const lines = linesFrom(g.lines);
  return {
    schema: 1,
    id: `basis-${g.id}`,
    name: g.title,
    nameEn: g.families[0] ?? g.title,
    side: g.side,
    origin: 'basis',
    start: commonStart(g.lines.map((l) => l.sans)),
    eco: [],
    puzzleTags: [],
    summary: g.idea,
    ideas: [...g[g.side], ...g.pitfalls].map((t, i) => ({ title: i < g[g.side].length ? 'Plan' : 'Darauf achten', text: t })),
    lines,
    traps: [],
    videos: [],
    sources: [],
    updated: '2026-12-15',
  };
}

/**
 * Grundkurse, zu denen es ein ausgearbeitetes Paket gleicher Seite und Familie gibt, fallen weg.
 * replaced sagt, welches Paket an die Stelle eines weggefallenen Grundkurses tritt.
 */
export function supersede(curated: Pack[], basis: Pack[]): { basis: Pack[]; replaced: Map<string, string> } {
  const key = (p: Pack) => `${p.side}|${family(p.nameEn)}`;
  const best = new Map(curated.map((p) => [key(p), p.id]));
  const replaced = new Map<string, string>();
  const keep = basis.filter((p) => {
    const by = best.get(key(p));
    if (by) replaced.set(p.id, by);
    return !by;
  });
  return { basis: keep, replaced };
}

/**
 * Eigene Äste eines ersetzten Pakets an ein anderes hängen: Elternast ist die Variante mit dem längsten
 * gemeinsamen Anfang. Äste, die das Ziel schon ganz enthält, fallen weg.
 */
export function moveBranches(extra: PackLine[], target: PackLine[]): PackLine[] {
  const common = (a: string[], b: string[]) => {
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    return i;
  };
  const out: PackLine[] = [];
  for (const l of extra) {
    const all = [...target, ...out];
    if (all.some((x) => x.id === l.id || common(x.sans, l.sans) === l.sans.length)) continue;
    let parent: PackLine | null = null;
    let best = 0;
    for (const x of all) {
      const c = common(x.sans, l.sans);
      if (c > best) [parent, best] = [x, c];
    }
    out.push({ ...l, parent: parent?.id ?? null });
  }
  return out;
}

/** Repertoire-IDs nach dem Ersetzen; Reihenfolge bleibt, doppelte fallen weg */
export const migrateIds = (ids: string[], replaced: Map<string, string>): string[] => [...new Set(ids.map((id) => replaced.get(id) ?? id))];

/** ID des Pakets, das coursePack für diese Eröffnung erzeugt */
export const autoPackId = (color: Color, name: string): string => `auto-${color}-${slug(name)}`;

/** Ein automatisch erstellter Kurs als Paket */
export function coursePack(c: Course, nameEn: string): Pack {
  return {
    schema: 1,
    id: autoPackId(c.color, c.name),
    name: c.name,
    nameEn,
    side: c.color,
    origin: 'automatisch',
    start: commonStart(c.lines.map((l) => l.sans)),
    eco: [],
    puzzleTags: [],
    summary: 'Diese Varianten hat die App aus der Lichess-Meisterdatenbank, Stockfish und, wenn vorhanden, deinen eigenen Partien zusammengestellt.',
    ideas: [],
    lines: linesFrom(c.lines),
    traps: [],
    videos: [],
    sources: [{ title: 'Lichess-Meisterdatenbank', url: 'https://lichess.org/analysis#explorer' }],
    updated: new Date(c.created || Date.now()).toISOString().slice(0, 10),
  };
}

// ---------- Partie-Echo ----------

export type EchoKind = 'gehalten' | 'abgewichen' | 'neuland';

export interface EchoItem {
  id: string;
  game: string;
  url: string;
  t: number;
  /** Bedenkzeit; fehlt bei Einträgen bis alpha 1.2.2, deren Partie nicht mehr gespeichert ist */
  tc?: TimeClass;
  pack: string;
  kind: EchoKind;
  /** Halbzug, an dem es passiert ist */
  ply: number;
  /** gespielter Zug (bei neuland: der Gegnerzug) */
  san: string;
  /** dein Repertoirezug (bei abgewichen) */
  expected?: string;
  expectedUci?: string;
  epd: string;
  line: string[];
  oppName: string;
  score: 0 | 0.5 | 1;
  read: boolean;
}

/** Wie gut hat eine Partie zum Repertoire gepasst? null, wenn sie nicht zu diesem Paket gehört */
export function echoGame(pack: Pack, g: Game): EchoItem | null {
  if (g.color !== pack.side) return null;
  if (pack.start.some((s, i) => g.sans[i] !== s)) return null;
  const ix = indexPack(pack);
  const me = pack.side === 'white' ? 0 : 1;
  const base = { game: g.id, url: g.url, t: g.t, tc: g.tc, pack: pack.id, oppName: g.oppName, score: g.score, read: false };
  let lastKnown = 0;
  for (let i = 0; i < g.sans.length; i++) {
    const epd = g.epds[i];
    if (i % 2 === me) {
      const want = ix.mine.get(epd);
      if (!want) break; // Hier endet dein Repertoire
      lastKnown = i;
      if (want.san !== g.sans[i])
        return { ...base, id: `${g.id}|${pack.id}`, kind: 'abgewichen', ply: i, san: g.sans[i], expected: want.san, expectedUci: want.uci, epd, line: g.sans.slice(0, i) };
    } else {
      const known = ix.theirs.get(epd);
      if (!known) break; // Variante zu Ende, ab hier gilt der Plan
      // Nur die Zugfolge ist neu, die Stellung danach steht in einer anderen Variante: weiter vergleichen
      if (!known.has(g.sans[i]) && ix.mine.has(g.epds[i + 1])) continue;
      if (!known.has(g.sans[i])) return { ...base, id: `${g.id}|${pack.id}`, kind: 'neuland', ply: i, san: g.sans[i], epd, line: g.sans.slice(0, i) };
    }
  }
  return { ...base, id: `${g.id}|${pack.id}`, kind: 'gehalten', ply: lastKnown, san: g.sans[lastKnown] ?? '', epd: g.epds[lastKnown], line: g.sans.slice(0, lastKnown + 1) };
}

// ---------- Serie ----------

export const dayKey = (t: number): string => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
/** So viele geübte Stellungen machen einen Tag zum Übungstag */
export const DAY_GOAL = 5;
export const MAX_FREEZE = 2;

export interface Streak {
  days: number;
  freezes: number;
  todayDone: boolean;
  today: number;
  /** Tage, die ein Frostschutz gerettet hat (für die Anzeige) */
  frozen: string[];
  best: number;
}

/**
 * Serie aufeinanderfolgender Übungstage. Für je 7 Tage gibt es einen Frostschutz (höchstens 2),
 * der einen verpassten Tag überbrückt. Der heutige Tag bricht die Serie nie, er ist noch offen.
 */
export function streakOf(activity: Record<string, number>, now = Date.now()): Streak {
  const days = Object.keys(activity).filter((k) => activity[k] > 0).sort();
  const today = dayKey(now);
  const todayCount = activity[today] ?? 0;
  if (!days.length) return { days: 0, freezes: 0, todayDone: false, today: todayCount, frozen: [], best: 0 };
  let streak = 0;
  let freezes = 0;
  let best = 0;
  let frozen: string[] = [];
  const d = new Date(days[0] + 'T12:00:00');
  for (;;) {
    const k = dayKey(d.getTime());
    const done = (activity[k] ?? 0) >= DAY_GOAL;
    if (k === today) {
      if (done) streak++;
      best = Math.max(best, streak);
      break;
    }
    if (done) {
      streak++;
      if (streak % 7 === 0) freezes = Math.min(MAX_FREEZE, freezes + 1);
    } else if (streak > 0 && freezes > 0) {
      freezes--;
      frozen.push(k);
    } else {
      streak = 0;
      frozen = [];
    }
    best = Math.max(best, streak);
    d.setDate(d.getDate() + 1);
    if (k > today) break;
  }
  return { days: streak, freezes, todayDone: todayCount >= DAY_GOAL, today: todayCount, frozen, best };
}
