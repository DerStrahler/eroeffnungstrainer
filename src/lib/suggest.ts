// Vorschläge für die Auswahl der Eröffnungen: Was spielst du schon, wie stehst du damit, und was passt, wenn noch nichts da ist?
import { AFTER_PLY, type Evals } from './analysis';
import { moveLabel, walk, winProb } from './chess';
import { GUIDES } from './guides';
import { defaultSide, families, family, gameGroup } from './openings';
import type { Pack } from './pack';
import { indexPack, slotOf, type Slot } from './repertoire';
import { cardFor } from './srs';
import type { Card, Color, Game, Opening } from './types';

export type MainSlot = Exclude<Slot, 'andere'>;
export const MAIN: MainSlot[] = ['white', 'e4', 'd4'];
export const sideOf = (slot: MainSlot): Color => (slot === 'white' ? 'white' : 'black');

/** Ab so vielen Partien gibt es ein Urteil (wie auf der Seite Analyse) */
export const MIN_JUDGE = 15;
/** Ab so vielen Partien gilt eine Eröffnung als schon probiert */
export const MIN_KNOWN = 5;
/** Ab so vielen Partien in einer Situation zählt der übliche erste Zug */
const MIN_HABIT = 10;
/** Weniger Partien als das: lieber alle Partien nehmen als nur die aus der Auswahl */
const MIN_BASE = 20;

/** Hier bestimmt der Gegner die Eröffnung; als eigene Hauptwahl taugen diese Kurse nicht */
const VERSUS = new Set(['basis-englund-contra', 'basis-anti-london']);
/** Zu ungenau für einen Kurs: Darunter fällt alles, was keinen eigenen Namen hat */
const VAGUE = new Set(['Sonstige', "King's Pawn Game", "King's Knight Opening", "Queen's Pawn Game", 'Indian Defense', 'Three Knights Opening', 'Zukertort Opening']);
/** Auch das ist Damengambit aus Sicht von Weiß */
const MORE: Record<string, string[]> = { 'basis-queens-gambit': ["Queen's Gambit Declined", 'Semi-Slav Defense', 'Tarrasch Defense'] };

/** Ist ein Grundkurs inzwischen ausgearbeitet, heißt der Kurs genauso, nur ohne „basis-“ */
const current = (id: string, packs: ReadonlyMap<string, Pack>): string => (packs.has(id) ? id : id.replace(/^basis-/, ''));

/** Welcher Kurs mit deinem üblichen ersten Zug beginnt */
const HABIT: Record<MainSlot, Record<string, string>> = {
  white: { e4: 'basis-italian', d4: 'london', c4: 'basis-english' },
  e4: { e5: 'basis-petrov', c5: 'basis-sicilian', e6: 'basis-french', c6: 'caro-kann', d5: 'basis-scandinavian', d6: 'basis-pirc', g6: 'basis-modern' },
  d4: { d5: 'basis-slav', f5: 'leningrad-dutch', Nf6: 'basis-kings-indian', g6: 'basis-modern' },
};

/** Für alle, von denen es noch keine Partien gibt; das zweite gilt, wenn das erste gerade nicht gut läuft */
const STARTER: Record<MainSlot, { id: string; why: string }[]> = {
  white: [
    { id: 'london', why: 'Du baust fast immer gleich auf, egal was Schwarz spielt.' },
    { id: 'basis-italian', why: 'Die Figuren kommen schnell heraus, und der Läufer zielt auf f7.' },
  ],
  e4: [
    { id: 'caro-kann', why: 'Solide mit klarem Plan: c6 stützt den Bauern, der nach d5 geht.' },
    { id: 'basis-scandinavian', why: 'Du greifst e4 sofort an, und der Aufbau ist leicht zu merken.' },
  ],
  d4: [
    { id: 'basis-slav', why: 'Solide, und der Aufbau mit c6 und d5 ähnelt Caro-Kann.' },
    { id: 'basis-qgd', why: 'Die klassische Antwort: d5 bleibt gedeckt, die Figuren kommen ohne Umwege heraus.' },
  ],
};

export interface Tally {
  /** Paket-ID oder, ohne fertigen Kurs, der Name der Eröffnung */
  key: string;
  pack?: string;
  opening?: Opening;
  n: number;
  points: number;
  /** eigener erster Zug dieser Eröffnung, soweit eindeutig */
  first: string | null;
  /** Stellungen nach 10 Zügen, soweit die Partien so lang waren */
  after: string[];
  /** Kurs gegen eine Wahl des Gegners: zählt mit, wird aber nicht vorgeschlagen */
  versus?: boolean;
}
export interface SlotTally {
  slot: MainSlot;
  total: number;
  /** eigene erste Züge, häufigste zuerst */
  firsts: { san: string; n: number }[];
  /** gespielte Eröffnungen, häufigste zuerst */
  played: Tally[];
}

const inSlot = (g: Game, slot: MainSlot): boolean => (slot === 'white' ? g.color === 'white' : g.color === 'black' && g.sans[0] === slot) && g.sans.length > (slot === 'white' ? 0 : 1);

/** Passt das Paket in diese Situation? Die Moderne Verteidigung geht gegen 1.e4 und 1.d4 und hat deshalb keinen festen Platz. */
export const suits = (p: Pack, slot: MainSlot): boolean =>
  p.side === sideOf(slot) && (slotOf(p) === slot || (slotOf(p) === 'andere' && p.lines.some((l) => l.sans[0] === slot)));

/** Grundlage der Vorschläge: die Auswahl der Seite Analyse; ist sie fast leer, zählen alle Partien */
export function baseGames(filtered: Game[], all: Game[]): { games: Game[]; everything: boolean } {
  return filtered.length < MIN_BASE && all.length > filtered.length ? { games: all, everything: true } : { games: filtered, everything: filtered.length === all.length };
}

export function tally(games: Game[], packs: Pack[], slot: MainSlot): SlotTally {
  const me = slot === 'white' ? 0 : 1;
  const mine = games.filter((g) => inSlot(g, slot));
  const firsts = new Map<string, number>();
  for (const g of mine) firsts.set(g.sans[me], (firsts.get(g.sans[me]) ?? 0) + 1);
  const here = packs.filter((p) => suits(p, slot));
  const courses = here.map((p) => {
    const guide = GUIDES.find((g) => `basis-${g.id}` === p.id || g.id === p.id);
    return {
      t: { key: p.id, pack: p.id, n: 0, points: 0, first: slotOf(p) === 'andere' ? (p.lines.find((l) => l.sans[0] === slot)?.sans[1] ?? null) : (p.start[me] ?? null), after: [], versus: VERSUS.has(p.id) } as Tally,
      names: new Set([family(p.nameEn), ...(guide?.families ?? []), ...(MORE[p.id] ?? MORE[`basis-${p.id}`] ?? [])]),
      // Wer die Ausgangsstellung des Kurses erreicht, spielt ihn, auch wenn die Partie später anders heißt.
      // Beginnt ein anderer Kurs genauso (Slawisch und Abgelehntes Damengambit nach 1.d4 d5), entscheidet nur der Name.
      root: p.start.length > 1 && !here.some((o) => o !== p && o.start.length > p.start.length && p.start.every((s, i) => o.start[i] === s)) ? walk(p.start).at(-1)?.epd : undefined,
    };
  });
  const roots = new Map(families().map((f) => [f.name, f.root]));
  const other = new Map<string, Tally>();
  const add = (t: Tally, g: Game) => {
    t.n++;
    t.points += g.score;
    if (g.epds.length > AFTER_PLY) t.after.push(g.epds[AFTER_PLY]);
  };
  for (const g of mine) {
    const group = gameGroup(g);
    const hits = courses.filter((c) => c.names.has(group) || (c.root !== undefined && g.epds.includes(c.root)));
    for (const h of hits) add(h.t, g);
    if (hits.some((h) => !h.t.versus) || VAGUE.has(group)) continue;
    const root = roots.get(group);
    // Nur was du selbst gewählt hast: Gegen Sizilianisch spielt man, weil der Gegner es will
    if (!root || defaultSide(root) !== sideOf(slot) || root.sans.length <= me || (me && root.sans[0] !== slot)) continue;
    let t = other.get(group);
    if (!t) other.set(group, (t = { key: group, opening: root, n: 0, points: 0, first: root.sans[me], after: [] }));
    add(t, g);
  }
  return {
    slot,
    total: mine.length,
    firsts: [...firsts].map(([san, n]) => ({ san, n })).sort((a, b) => b.n - a.n),
    played: [...courses.map((c) => c.t), ...other.values()].filter((t) => t.n > 0).sort((a, b) => b.n - a.n),
  };
}

// ---------- Rubriken der Auswahl ----------

/** Erster Zug von Weiß: danach sind die Felder „Mit Weiß“ und „Mit Schwarz“ unterteilt */
export type Group = 'e4' | 'd4' | 'andere';
export const GROUPS: Group[] = ['e4', 'd4', 'andere'];
const groupOfMove = (san: string | undefined): Group => (san === 'e4' || san === 'd4' ? san : 'andere');

/** In welche Rubriken ein Kurs gehört; die Moderne Verteidigung geht gegen 1.e4 und gegen 1.d4 */
export const groupsOf = (p: Pick<Pack, 'start' | 'lines'>): Group[] => {
  const mine = new Set((p.start.length ? [p.start[0]] : p.lines.map((l) => l.sans[0])).map(groupOfMove));
  return GROUPS.filter((g) => mine.has(g));
};
export const groupOfFit = (f: Fit, packs: ReadonlyMap<string, Pack>): Group => {
  if (f.slot !== 'white') return f.slot;
  const p = f.pack ? packs.get(f.pack) : undefined;
  return p ? groupsOf(p)[0] : groupOfMove(f.opening?.sans[0]);
};

/** Ab so vielen gelernten Varianten (jeder eigene Zug hat eine Karte) kennst du eine Eröffnung auch ohne eigene Partien */
const LEARNED = 3;

/** Welche der gewählten Eröffnungen du fast noch nie gespielt und auch hier noch kaum geübt hast */
export function newcomers(chosen: Pack[], packs: Pack[], games: Game[], cards: Map<string, Card>): Pack[] {
  const played = new Map<string, number>();
  for (const slot of MAIN) for (const t of tally(games, packs, slot).played) if (t.pack) played.set(t.pack, (played.get(t.pack) ?? 0) + t.n);
  return chosen.filter((p) => {
    // Kurse gegen andere erste Züge (1.c4) zählt tally nicht
    const n = played.get(p.id) ?? (p.side === 'black' && slotOf(p) === 'andere' && p.start.length ? games.filter((g) => g.color === 'black' && p.start.every((s, i) => g.sans[i] === s)).length : 0);
    return n < MIN_KNOWN && indexPack(p).lines.filter((l) => l.own.every((e) => cardFor(cards, p.side, e, l.moves.get(e)!))).length < Math.min(LEARNED, p.lines.length);
  });
}

export type Reason =
  | 'stark' // du stehst danach gut
  | 'solide' // ausgeglichen
  | 'spaeter' // Eröffnung in Ordnung, Punkte gehen danach verloren
  | 'offen' // oft gespielt, Stockfish hat noch nicht geprüft
  | 'schwach' // oft gespielt, du stehst danach schlechter
  | 'wenig' // schon probiert, zu wenige Partien für ein Urteil
  | 'gewohnheit' // dein üblicher erster Zug
  | 'einstieg'; // allgemeiner Tipp ohne Partien

export interface Fit {
  slot: MainSlot;
  reason: Reason;
  pack?: string;
  /** Eröffnung ohne fertigen Kurs */
  opening?: Opening;
  n: number;
  /** Anteil der Punkte in Prozent */
  score: number;
  habit?: { san: string; n: number; total: number };
  why?: string;
}

/** Durchschnittliche Gewinnchance nach 10 Zügen; erst wenn fast alle Stellungen geprüft sind, sonst schwankt das Urteil */
export function afterChance(t: Tally, color: Color, evals: Evals): number | null {
  const known = t.after.flatMap((e) => evals.get(e) ?? []);
  if (known.length < Math.max(10, 0.8 * t.after.length)) return null;
  return known.reduce((a, e) => a + winProb(e, color), 0) / known.length;
}

function judge(t: Tally, color: Color, evals: Evals): Reason {
  if (t.n < MIN_JUDGE) return 'wenig';
  const wp = afterChance(t, color, evals);
  // Schwellen wie in verdict() auf der Seite Analyse
  if (wp === null) return 'offen';
  if (wp < 46) return 'schwach';
  if ((100 * t.points) / t.n < 47 && wp >= 50) return 'spaeter';
  return wp >= 54 ? 'stark' : 'solide';
}

/** Höchstens zwei Vorschläge für eine Situation, der beste zuerst */
export function advise(s: SlotTally, packs: ReadonlyMap<string, Pack>, evals: Evals): Fit[] {
  const color = sideOf(s.slot);
  const fit = (t: Tally, reason: Reason): Fit => ({ slot: s.slot, reason, pack: t.pack, opening: t.opening, n: t.n, score: (100 * t.points) / t.n });
  // Eine Eröffnung zählt nur, wenn du so auch wirklich beginnst; ein seltener Versuch ist keine Vorliebe
  const share = (san: string | null) => (san === null ? 1 : (s.firsts.find((f) => f.san === san)?.n ?? 0) / Math.max(1, s.total));
  const cands = s.played.filter((t) => !t.versus && t.n >= MIN_KNOWN && share(t.first) >= 0.25).map((t) => fit(t, judge(t, color, evals)));
  const often = cands.filter((f) => f.reason !== 'wenig');
  const good = often.filter((f) => f.reason !== 'schwach');
  const start = (skip: Fit[]): Fit[] => {
    const x = STARTER[s.slot].map((o) => ({ ...o, id: current(o.id, packs) })).find((o) => packs.has(o.id) && !skip.some((f) => f.pack === o.id));
    return x ? [{ slot: s.slot, reason: 'einstieg', pack: x.id, n: 0, score: 0, why: x.why }] : [];
  };
  if (good.length) return often[0].reason === 'schwach' ? [good[0], often[0]] : [good[0]];
  if (often.length) return [often[0], ...start(often)];
  const top = s.firsts[0];
  const usual = top && s.total >= MIN_HABIT && top.n / s.total >= 0.5 ? HABIT[s.slot][top.san] : undefined;
  const id = usual && current(usual, packs);
  // Führt beides zum selben Kurs, sagt der übliche erste Zug mehr als eine Handvoll Partien
  if (cands.length && cands[0].pack !== id) return [cands[0]];
  if (id && packs.has(id)) return [{ slot: s.slot, reason: 'gewohnheit', pack: id, n: 0, score: 0, habit: { ...top, total: s.total } }];
  return cands.length ? [cands[0]] : start([]);
}

const BADGE: Record<Reason, string> = {
  stark: 'Passt zu dir',
  solide: 'Passt zu dir',
  spaeter: 'Passt zu dir',
  offen: 'Spielst du schon',
  schwach: 'Spielst du schon',
  wenig: 'Könnte zu dir passen',
  gewohnheit: 'Könnte zu dir passen',
  einstieg: 'Gut zum Einstieg',
};

const de = (n: number) => n.toLocaleString('de-DE');

export function fitText(f: Fit): { badge: string; text: string } {
  const often = `In ${de(f.n)} deiner Partien gespielt`;
  const text = (): string => {
    switch (f.reason) {
      case 'stark':
        return `${often}. Nach 10 Zügen stehst du im Schnitt gut da: Hier lohnt es sich, tiefer einzusteigen.`;
      case 'solide':
        return `${often}. Nach 10 Zügen stehst du im Schnitt ausgeglichen, den Anfang kennst du also schon.`;
      case 'spaeter':
        return `${often}. Aus der Eröffnung kommst du ordentlich heraus, die Punkte gehen erst danach verloren.`;
      case 'offen':
        return `${often}, mit ${Math.round(f.score)} % der Punkte. Den Anfang kennst du also schon.`;
      case 'schwach':
        return `${often}, aber nach 10 Zügen stehst du im Schnitt schlechter. Hier bringt es am meisten, die richtigen Züge zu lernen.`;
      case 'wenig':
        return `Erst in ${de(f.n)} deiner Partien gespielt. Für ein Urteil ist das zu wenig, aber den Anfang kennst du schon.`;
      case 'gewohnheit': {
        const { san, n, total } = f.habit!;
        const how = f.slot === 'white' ? `Du beginnst meist mit ${moveLabel(san, 0)}` : `Auf 1.${f.slot} antwortest du meist mit ${moveLabel(san, 1)}`;
        return `${how} (${de(n)} von ${de(total)} Partien). Dieser Kurs fängt genauso an.`;
      }
      case 'einstieg':
        return `${f.why} Ein allgemeiner Tipp, nicht aus deinen Partien.`;
    }
  };
  return { badge: BADGE[f.reason], text: text() };
}
