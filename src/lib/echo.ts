/*
 * Partie-Echo: welche Partien zählen und welche neuen Gegnerzüge ins Repertoire wachsen.
 * Reine Logik ohne Speicher und ohne Oberfläche; der Vergleich einer Partie steht in repertoire.ts (echoGame).
 */
import { START, playSan, posFrom, walk } from './chess';
import type { Pack, PackLine } from './pack';
import { indexPack, type EchoItem } from './repertoire';
import type { Color, Game, TimeClass } from './types';

export const TIME_CLASSES: TimeClass[] = ['bullet', 'blitz', 'rapid', 'daily'];
/** So weit schaut das Echo zurück */
export const ECHO_DAYS = 21;
/**
 * So viele Einträge bleiben gespeichert: genug für drei Wochen mit sechs passenden Partien am Tag, damit kein neuer
 * Gegnerzug verloren geht. Ausgeblendete zählen für sich, sonst verdrängten sie die sichtbaren.
 */
export const ECHO_MAX = 150;

/** Je Bedenkzeit: bis hierhin sind Partien schon ausgewertet (ms) */
export type EchoSeen = Partial<Record<TimeClass, number>>;

/**
 * Partien, die das Echo noch nicht kennt, neueste zuerst. Der Stand gilt je Bedenkzeit: Schaltest du Bullet später
 * wieder ein, kommen die Partien nach, die inzwischen übersprungen wurden.
 * before: der gemeinsame Stand aus Versionen ohne Auswahl der Bedenkzeit.
 */
export function freshGames(games: Game[], tcs: TimeClass[], seen: EchoSeen, before: number, now = Date.now()): { fresh: Game[]; seen: EchoSeen } {
  const next: EchoSeen = {};
  for (const tc of TIME_CLASSES) next[tc] = seen[tc] ?? before;
  const from = { ...next };
  for (const g of games) if (tcs.includes(g.tc)) next[g.tc] = Math.max(next[g.tc]!, g.t);
  const fresh = games.filter((g) => tcs.includes(g.tc) && g.t > Math.max(from[g.tc]!, now - ECHO_DAYS * 86400e3)).sort((a, b) => b.t - a.t);
  return { fresh, seen: next };
}

/** Zählt dieser Eintrag bei der gewählten Bedenkzeit? Einträge, deren Partie nicht mehr da ist, bleiben sichtbar. */
export const counts = (e: EchoItem, tcs: TimeClass[]): boolean => !e.tc || tcs.includes(e.tc);

/** Bedenkzeit nachtragen: Einträge aus Versionen bis alpha 1.2.2 kennen sie nicht */
export function withTc(echo: EchoItem[], games: Game[]): EchoItem[] {
  if (echo.every((e) => e.tc)) return echo;
  const tc = new Map(games.map((g) => [g.id, g.tc]));
  return echo.map((e) => (e.tc || !tc.has(e.game) ? e : { ...e, tc: tc.get(e.game) }));
}

/** Neueste zuerst, gekürzt auf ECHO_MAX sichtbare und ebenso viele ausgeblendete */
export function trimEcho(echo: EchoItem[], tcs: TimeClass[]): EchoItem[] {
  const n = { on: 0, off: 0 };
  return [...echo].sort((a, b) => b.t - a.t).filter((e) => n[counts(e, tcs) ? 'on' : 'off']++ < ECHO_MAX);
}

/** Ein Gegnerzug in einer Stellung einer Eröffnung */
export const moveKey = (pack: string, epd: string, san: string): string => `${pack}|${epd}|${san}`;

/** Dein Repertoirezug nach diesem Gegnerzug, falls es ihn gibt; auch nach Zugumstellung */
export function answerTo(pack: Pack, e: Pick<EchoItem, 'epd' | 'san'>): string | undefined {
  const next = playSan(posFrom(e.epd), e.san);
  return next ? indexPack(pack).mine.get(next.epd)?.san : undefined;
}

/** Neue Gegnerzüge, für die noch ein Ast fehlt: neueste zuerst, jeder Zug einmal, ohne die von dir entfernten */
export function openMoves(echo: EchoItem[], packs: Pack[], tcs: TimeClass[], skip: string[]): EchoItem[] {
  const byId = new Map(packs.map((p) => [p.id, p]));
  const done = new Set(skip);
  return echo.filter((e) => {
    const pack = byId.get(e.pack);
    const key = moveKey(e.pack, e.epd, e.san);
    if (e.kind !== 'neuland' || !pack || !counts(e, tcs) || done.has(key)) return false;
    done.add(key);
    return !answerTo(pack, e);
  });
}

/** Der Halbzug, mit dem ein Ast aus einer Partie beginnt: der neue Gegnerzug */
const newPly = (l: PackLine): number => l.notes[0]?.ply ?? l.sans.length - 1;

/** So oft hatte es dein Gegner in deinen Partien mit diesem Zug zu tun */
export function timesMet(games: Game[], side: Color, tcs: TimeClass[], epd: string, san: string): number {
  return games.filter((g) => g.color === side && tcs.includes(g.tc) && g.epds.some((x, i) => x === epd && g.sans[i] === san)).length;
}

/** Was deine Gegner in dieser Stellung gespielt haben (SAN) und wie oft */
export function movesMet(games: Game[], side: Color, tcs: TimeClass[], epd: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const g of games) {
    if (g.color !== side || !tcs.includes(g.tc)) continue;
    const san = g.sans[g.epds.indexOf(epd)];
    if (san && g.epds.includes(epd)) out.set(san, (out.get(san) ?? 0) + 1);
  }
  return out;
}

/**
 * Von selbst angelegte Äste sollen die Kursvarianten nicht verdrängen: Ein Zug, der einmal vorkam, ist Vertiefung
 * und kommt zuletzt dran. Ab dem zweiten Mal ist er so wichtig wie ein Ast, den du selbst angelegt hast.
 */
export const RARE = 3;
export const USUAL = 2;
export const rankFor = (met: number): PackLine['priority'] => (met >= 2 ? USUAL : RARE);

/** Äste, die inzwischen öfter vorkamen, aufwerten; dasselbe Feld zurück, wenn sich nichts ändert */
export function rerank(lines: PackLine[], side: Color, games: Game[], tcs: TimeClass[]): PackLine[] {
  let changed = false;
  const out = lines.map((l) => {
    if (l.priority !== RARE || !l.id.startsWith('echo-')) return l;
    const ply = newPly(l);
    const epd = walk(l.sans.slice(0, ply)).at(-1)?.epd ?? START;
    if (rankFor(timesMet(games, side, tcs, epd, l.sans[ply])) === RARE) return l;
    changed = true;
    return { ...l, priority: USUAL as PackLine['priority'] };
  });
  return changed ? out : lines;
}

/** Freie ID: Derselbe Zug kann in zwei Stellungen neu sein (…c5 im fünften Halbzug), das sind zwei Äste */
export function freeId(id: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  let out = id;
  for (let n = 2; used.has(out); n++) out = `${id}-${n}`;
  return out;
}

/** Doppelte IDs unter den eigenen Ästen auflösen (möglich bis alpha 1.2.2); dasselbe Feld zurück, wenn alles stimmt */
export function repairIds(lines: PackLine[]): PackLine[] {
  const used: string[] = [];
  let changed = false;
  const out = lines.map((l) => {
    const id = freeId(l.id, used);
    used.push(id);
    if (id === l.id) return l;
    changed = true;
    return { ...l, id };
  });
  return changed ? out : lines;
}

export interface Removal {
  /** verbleibende eigene Äste */
  extra: PackLine[];
  /** Stellungen (EPD) und Züge (UCI), die danach in keiner Variante der Eröffnung mehr vorkommen */
  gone: { epd: string; uci: string }[];
  /** der Gegnerzug, den das Echo nicht wieder von selbst aufnehmen soll */
  skip?: string;
}

/** Einen eigenen Ast entfernen. Äste, die von ihm abzweigen, hängen danach an seinem Elternast. */
export function removeLine(pack: Pack, extra: PackLine[], id: string): Removal | null {
  const line = extra.find((l) => l.id === id);
  if (!line) return null;
  const up = (l: PackLine): PackLine => (l.parent === id ? { ...l, parent: line.parent } : l);
  const rest = indexPack({ ...pack, lines: pack.lines.filter((l) => l !== line).map(up) });
  const info = indexPack(pack).lines.find((x) => x.line === line);
  const left = new Set(rest.lines.flatMap((x) => [...x.moves].map(([epd, uci]) => `${epd}|${uci}`)));
  const me = pack.side === 'white' ? 0 : 1;
  const ply = info ? line.sans.findIndex((san, i) => i % 2 !== me && !rest.theirs.get(info.epds[i])?.has(san)) : -1;
  return {
    extra: extra.filter((l) => l !== line).map(up),
    gone: info ? [...info.moves].flatMap(([epd, uci]) => (left.has(`${epd}|${uci}`) ? [] : [{ epd, uci }])) : [],
    skip: info && ply >= 0 ? moveKey(pack.id, info.epds[ply], line.sans[ply]) : undefined,
  };
}
