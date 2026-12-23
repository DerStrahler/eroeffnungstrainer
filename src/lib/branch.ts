import { after, fig, moveLabel, playSan, posFrom } from './chess';
import type { Pack, PackLine } from './pack';
import { indexPack, type EchoItem } from './repertoire';

export interface BranchDeps {
  /** bester Zug laut Stockfish (UCI) */
  best: (epd: string) => Promise<string | undefined>;
  /** häufigster Gegnerzug in der Meisterdatenbank (UCI), falls bekannt */
  common: (epd: string) => Promise<string | undefined>;
}

/**
 * Neuer Ast aus einer Partie: bis zum unbekannten Gegnerzug wie gespielt, dann zwei eigene Züge
 * (aus dem Repertoire, sonst von Stockfish) mit der häufigsten Gegnerantwort dazwischen.
 * Endet wie jede Variante mit einem eigenen Zug.
 */
export async function buildBranch(pack: Pack, item: EchoItem, deps: BranchDeps): Promise<PackLine | null> {
  const ix = indexPack(pack);
  const first = playSan(posFrom(item.epd), item.san);
  if (!first) return null;
  const sans = [...item.line, first.san];
  let cur = first.epd;
  let bestSan = '';
  for (let k = 0; k < 2; k++) {
    const uci = ix.mine.get(cur)?.uci ?? (await deps.best(cur));
    const s = uci ? after(cur, uci) : null;
    if (!s) break;
    if (k === 0) bestSan = s.san;
    sans.push(s.san);
    cur = s.epd;
    if (k === 1) break;
    const reply = (await deps.common(cur)) ?? (await deps.best(cur));
    const r = reply ? after(cur, reply) : null;
    if (!r) break;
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
    notes: [{ ply: item.ply, text: `Diesen Zug hat ${item.oppName || 'dein Gegner'} in deiner Partie gespielt.` }],
    plan: `Stockfish empfiehlt hier ${fig(bestSan)}. Danach spielst du nach den Ideen der Eröffnung weiter.`,
  };
}
