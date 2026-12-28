import { after, fig, moveLabel, playSan, posFrom } from './chess';
import type { Pack, PackLine } from './pack';
import { indexPack, type EchoItem } from './repertoire';
import type { Line } from './types';

export interface BranchDeps {
  /** die besten Züge laut Stockfish, bester zuerst; Werte aus Sicht von Weiß */
  lines: (epd: string) => Promise<Line[]>;
  /** bester Zug laut Stockfish (UCI) */
  best: (epd: string) => Promise<string | undefined>;
  /** häufigster Gegnerzug in der Meisterdatenbank (UCI), falls bekannt */
  common: (epd: string) => Promise<string | undefined>;
  /** deine Antwort (UCI) auf einen Gegnerzug, falls sie durch Varianten oder Pfeile schon feststeht */
  promised?: (epd: string, san: string) => string | undefined;
}

/** So viel schlechter (in Hundertstel Bauern) darf ein Zug sein, der zur Eröffnung passt */
export const NEAR = 30;
/** So viele Halbzüge früher oder später darf der Zug in den anderen Varianten stehen */
const AROUND = 4;

/** Wie viele Varianten der Eröffnung diesen Zug an ähnlicher Stelle spielen */
export function habitOf(pack: Pack, ply: number): (uci: string) => number {
  const all = indexPack(pack).lines;
  return (uci) => all.filter((x) => x.steps.some((s, i) => s.uci === uci && i % 2 === ply % 2 && Math.abs(i - ply) <= AROUND)).length;
}

/**
 * Dein Zug in einer Stellung, die das Repertoire nicht kennt: Unter den fast gleich guten gewinnt der, den die
 * Eröffnung an ähnlicher Stelle am häufigsten spielt. Im London-System heißt das e3 oder Sf3 statt c4.
 */
export function fittingMove(pack: Pack, ply: number, lines: Line[]): string | undefined {
  const [top] = lines;
  if (!top || top.mate !== undefined) return top?.uci;
  const sign = pack.side === 'white' ? 1 : -1;
  const near = lines.filter((l) => l.cp !== undefined && (top.cp! - l.cp) * sign <= NEAR);
  const habit = habitOf(pack, ply);
  let best = top.uci;
  let most = habit(best);
  for (const l of near) {
    const n = habit(l.uci);
    if (n > most) (best = l.uci), (most = n);
  }
  return best;
}

/**
 * Neuer Ast aus einer Partie: bis zum unbekannten Gegnerzug wie gespielt, dann zwei eigene Züge
 * (aus dem Repertoire, sonst passend zur Eröffnung nach Stockfish) mit der häufigsten Gegnerantwort dazwischen.
 * Endet wie jede Variante mit einem eigenen Zug.
 */
export async function buildBranch(pack: Pack, item: EchoItem, deps: BranchDeps): Promise<PackLine | null> {
  const ix = indexPack(pack);
  const first = playSan(posFrom(item.epd), item.san);
  if (!first) return null;
  const sans = [...item.line, first.san];
  let cur = first.epd;
  /** Stellung vor dem letzten Gegnerzug */
  let before = item.epd;
  let why = '';
  for (let k = 0; k < 2; k++) {
    const known = ix.mine.get(cur)?.uci ?? deps.promised?.(before, sans.at(-1)!);
    const lines = known ? [] : await deps.lines(cur);
    const uci = known ?? fittingMove(pack, sans.length, lines);
    const s = uci ? after(cur, uci) : null;
    if (!s) break;
    if (k === 0) {
      const top = lines.length && lines[0].uci !== uci ? after(cur, lines[0].uci)?.san : undefined;
      why = known
        ? `${fig(s.san)} kennst du schon als Antwort aus deinem Kurs.`
        : top
          ? `${fig(s.san)} passt zu deiner Eröffnung und ist laut Stockfish fast so gut wie ${fig(top)}.`
          : `Stockfish empfiehlt hier ${fig(s.san)}.`;
    }
    sans.push(s.san);
    cur = s.epd;
    if (k === 1) break;
    const reply = (await deps.common(cur)) ?? (await deps.best(cur));
    const r = reply ? after(cur, reply) : null;
    if (!r) break;
    before = cur;
    sans.push(r.san);
    cur = r.epd;
  }
  const me = pack.side === 'white' ? 0 : 1;
  while (sans.length && (sans.length - 1) % 2 !== me) sans.pop();
  if (sans.length <= item.line.length + 1) return null;
  return {
    id: `echo-${item.ply}-${first.san.replace(/[^a-zA-Z0-9]/g, '')}`,
    name: `Aus deiner Partie: ${moveLabel(first.san, item.ply)}`,
    parent: null,
    sans,
    priority: 2,
    notes: [
      { ply: item.ply, text: `Diesen Zug hat ${item.oppName || 'dein Gegner'} in deiner Partie gespielt.` },
      { ply: item.ply + 1, text: why },
    ],
    // Wie es weitergeht, zeigen die Pfeile aus arrows.ts
    plan: '',
  };
}
