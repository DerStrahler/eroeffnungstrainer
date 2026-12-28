/*
 * Antwortpfeile für Varianten, die niemand ausgearbeitet hat: Äste aus deinen Partien und selbst erstellte Kurse.
 * Ergebnis sind dieselben Felder wie in den ausgearbeiteten Kursen (replies), also dieselben Pfeile auf dem Brett.
 * Reine Logik; Stockfish, Meisterdatenbank und deine Partien kommen über deps herein.
 */
import { habitOf } from './branch';
import { START, after, playSan, posFrom, walk } from './chess';
import type { Pack, PackLine, PackReply } from './pack';
import { TONES, linePlan } from './replies';
import { indexPack } from './repertoire';
import type { Line } from './types';

export interface ArrowDeps {
  /** die besten Züge laut Stockfish, bester zuerst; Werte aus Sicht von Weiß */
  lines: (epd: string) => Promise<Line[]>;
  /** Züge der Meister (UCI) mit ihrem Anteil 0 bis 1; leer, wenn unbekannt */
  book: (epd: string) => Promise<{ uci: string; share: number }[]>;
  /** Züge deiner Gegner in deinen eigenen Partien (SAN) mit Anzahl */
  met: (epd: string) => Map<string, number>;
}

/** So viel schlechter (in Hundertstel Bauern) darf eine Antwort sein, damit sie gegen mehrere Gegnerzüge zugleich gilt */
const SAME = 20;
/** So viele Gegnerzüge je Stellung bekommen eine Antwort */
export const MAX_THEIRS = 7;
/** Bis zu diesem Abstand (Hundertstel Bauern) zum besten gilt ein Gegnerzug von Stockfish als naheliegend */
const PLAUSIBLE = 80;
/** Mindestanteil eines Gegnerzugs in Meisterpartien */
const SHARE = 0.05;
/** Ab diesem Abstand zum besten war der Gegnerzug ein Fehler … */
const BLUNDER = 120;
/** … wenn du danach auch wirklich mindestens so viel besser stehst */
const WINNING = 150;

const bare = (san: string) => san.replace(/[+#]+$/, '');
/** Bewertung aus Sicht einer Seite, Matt als sehr großer Wert */
const pov = (l: Line, sign: number) => sign * (l.mate !== undefined ? Math.sign(l.mate) * (1e5 - Math.abs(l.mate)) : (l.cp ?? 0));

const promises = new WeakMap<Pack, Map<string, string>>();
/**
 * Deine Antwort (UCI) auf einen Gegnerzug, wenn sie schon feststeht: durch eine Variante oder durch die Pfeile einer
 * anderen. So widersprechen sich zwei Äste nie, und ein neuer Ast hält, was die Pfeile versprochen haben.
 */
export function promisedMove(pack: Pack, epd: string, san: string): string | undefined {
  const next = playSan(posFrom(epd), san);
  if (!next) return undefined;
  const mine = indexPack(pack).mine.get(next.epd)?.uci;
  if (mine) return mine;
  let map = promises.get(pack);
  if (!map) {
    map = new Map();
    for (const l of pack.lines) {
      const p = linePlan(l);
      for (const g of p ? [...p.now, ...p.other] : []) for (const m of g.on) if (!map.has(`${g.epd}|${m.uci}`)) map.set(`${g.epd}|${m.uci}`, g.play[0].uci);
    }
    promises.set(pack, map);
  }
  const uci = map.get(`${epd}|${next.uci}`);
  return uci && after(next.epd, uci) ? uci : undefined;
}

interface Their {
  san: string;
  uci: string;
  weight: number;
  /** Antworten (SAN ohne Schachzeichen), die fast gleich gut sind */
  ok: Map<string, string>;
  blunder: boolean;
}

/** Antworten auf die naheliegenden Gegnerzüge in einer Stellung; ply = Halbzug des Gegners */
async function answers(pack: Pack, epd: string, ply: number, skip: (san: string) => boolean, deps: ArrowDeps): Promise<PackReply[]> {
  const me = pack.side === 'white' ? 1 : -1;
  const [top, book] = await Promise.all([deps.lines(epd), deps.book(epd)]);
  if (!top.length) return [];
  const best = pov(top[0], -me);
  const weight = new Map<string, number>();
  const add = (uci: string | undefined, w: number) => uci && weight.set(uci, (weight.get(uci) ?? 0) + w);
  // Was dir schon begegnet ist, zählt am meisten, dann die Meister; Stockfish ergänzt, was sonst noch droht
  const met = deps.met(epd);
  const total = [...met.values()].reduce((a, b) => a + b, 0);
  for (const [san, n] of met) add(playSan(posFrom(epd), san)?.uci, 1 + n / total);
  for (const m of book) if (m.share >= SHARE) add(after(epd, m.uci)?.uci, m.share);
  top.forEach((l, i) => best - pov(l, -me) <= PLAUSIBLE && add(l.uci, 0.3 / (i + 1)));

  const habit = habitOf(pack, ply + 1);
  const size = Math.max(1, pack.lines.length);
  const likely = [...weight].sort((a, b) => b[1] - a[1]).flatMap(([uci, w]) => {
    const st = after(epd, uci);
    return st && !skip(st.san) ? [{ st, w }] : [];
  });
  const theirs = (
    await Promise.all(
      likely.slice(0, MAX_THEIRS).map(async ({ st, w }): Promise<Their | null> => {
        const known = promisedMove(pack, epd, st.san);
        const lines = await deps.lines(st.epd);
        if (!lines.length) return null;
        const mine = pov(lines[0], me);
        const good = known ? [known] : lines.filter((l, i) => !i || (lines[0].mate === undefined && mine - pov(l, me) <= SAME)).map((l) => l.uci);
        const ok = new Map(good.flatMap((uci) => {
          const a = after(st.epd, uci);
          return a ? [[bare(a.san), uci] as const] : [];
        }));
        return ok.size ? { san: st.san, uci: st.uci, weight: w, ok, blunder: mine + best >= BLUNDER && mine >= WINNING } : null;
      }),
    )
  ).filter((x) => x !== null);

  // Möglichst wenige verschiedene Antworten: immer die, die gegen die meisten übrigen Züge gut ist und zur Eröffnung passt
  const out: PackReply[] = [];
  let left = theirs;
  while (left.length && out.length < TONES) {
    const score = new Map<string, number>();
    for (const t of left) for (const [san, uci] of t.ok) score.set(san, (score.get(san) ?? 0) + t.weight * (1 + habit(uci) / size));
    const play = [...score].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
    const group = left.filter((t) => t.ok.has(play));
    left = left.filter((t) => !t.ok.has(play));
    const why = reason(group, play);
    out.push({ on: group.map((t) => t.san), play: [play], ...(why && { why }) });
  }
  return out;
}

/** Kurze Begründung, aber nur, wenn sie sicher stimmt */
function reason(group: Their[], play: string): string | undefined {
  // Zurückschlagen: jeder Gegnerzug schlägt auf dem Feld, auf dem deine Antwort schlägt
  const to = (san: string) => /x([a-h][1-8])/.exec(san)?.[1];
  if (to(play) && group.every((t) => to(t.san) === to(play))) return 'schlägt zurück';
  if (group.every((t) => t.blunder)) return group.length === 1 ? 'das war ein Fehler, du stehst danach klar besser' : 'das waren Fehler, du stehst danach klar besser';
  return undefined;
}

/** Bis alpha 1.2.3 stand die Begründung deines Zugs im Plan; sie gehört als Notiz zum Zug, den Plan zeigen die Pfeile */
const OLD_PLAN = /^(.+?\.) Danach spielst du nach den Ideen der Eröffnung weiter\.$/;

/**
 * Rüstet eine Variante mit Antwortpfeilen aus: in der Endstellung und, bei einem Ast aus einer Partie, auch direkt nach
 * deiner ersten Antwort, denn dort ist die Stellung am ungewohntesten.
 */
export async function withArrows(pack: Pack, line: PackLine, deps: ArrowDeps): Promise<PackLine> {
  const steps = walk(line.sans);
  const epds = [START, ...steps.map((s) => s.epd)];
  if (steps.length !== line.sans.length) return { ...line, replies: [] };
  const own = line.id.startsWith('echo-');
  const from = own ? line.notes[0]?.ply : undefined;
  const mid = from === undefined ? -1 : from + 2;
  const { theirs } = indexPack(pack);
  const [now, before] = await Promise.all([
    answers(pack, epds.at(-1)!, line.sans.length, () => false, deps),
    // Was schon eine eigene Variante hat, braucht hier keinen Pfeil
    mid > 0 && mid < line.sans.length ? answers(pack, epds[mid], mid, (san) => san === line.sans[mid] || !!theirs.get(epds[mid])?.has(san), deps) : [],
  ]);
  const replies = [...now, ...before.map((r) => ({ ...r, at: mid }))];
  const old = own && from !== undefined && OLD_PLAN.exec(line.plan)?.[1];
  if (!old) return { ...line, replies };
  return { ...line, replies, plan: '', notes: line.notes.some((n) => n.ply === from + 1) ? line.notes : [...line.notes, { ply: from + 1, text: old }] };
}

/** Fehlen dieser Variante noch die Pfeile? Ein leeres Feld heißt: geprüft, hier gibt es keine. */
export const needsArrows = (l: PackLine): boolean => l.replies === undefined && !l.setup?.length;
