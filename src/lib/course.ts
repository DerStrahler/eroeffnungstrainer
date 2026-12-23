import { after, fig, moveLabel, turnOf, walk, START } from './chess';
import { SourceError, cloudMoves, masters, type Masters, type Outage } from './sources';
import { de, nameOf } from './openings';
import { sortedMoves } from './tree';
import type { Color, Course, CourseLine, Line, Opening, Tree } from './types';

/** so viele Varianten rechnet Stockfish für lines (wie LINES im Speicher) */
const LINES_SHOWN = 5;

export interface Choice {
  uci: string;
  san: string;
  share: number;
}

/** Meisterpartien zu einer Stellung; null = Datenbank antwortet nicht, es geht auch ohne */
type Book = (epd: string) => Promise<Masters | null>;
const ifThere: Book = (epd) => masters(epd).catch(() => null);

/** Bewertung aus Sicht der Seite am Zug, Matt als sehr großer Wert */
const pov = (l: Pick<Line, 'cp' | 'mate'>, sign: number) => sign * (l.mate !== undefined ? Math.sign(l.mate) * (1e5 - Math.abs(l.mate)) : (l.cp ?? 0));

/**
 * Eigener Zug: bei Meistern häufig und laut Bewertung nicht schlechter als 0,30 Bauern unter dem besten.
 * Bewertet wird mit Stockfish auf dem Gerät (lines); chessdb.cn nur, wenn das fehlt: Es liefert für
 * Eröffnungen inzwischen gestauchte Werte (fast alles 0 oder 1) und fängt nur noch grobe Fehler ab.
 */
export async function myMove(epd: string, bestMove: (epd: string) => Promise<string | undefined>, lines?: (epd: string) => Promise<Line[]>, book: Book = ifThere): Promise<Choice | null> {
  const [m, local] = await Promise.all([book(epd), lines ? lines(epd).catch(() => [] as Line[]) : Promise.resolve([] as Line[])]);
  const sign = turnOf(epd) === 'white' ? 1 : -1;
  const c = local.length ? [] : await cloudMoves(epd).catch(() => []);
  const cp = new Map<string, number>(local.length ? local.map((l) => [l.uci, pov(l, sign)]) : c.map((x) => [x.uci, x.cp]));
  const top = cp.size ? Math.max(...cp.values()) : null;
  // Nicht unter den fünf besten von Stockfish: zu schwach, wenn schon der fünfte deutlich schlechter ist
  const floor = local.length >= LINES_SHOWN ? Math.min(...cp.values()) : null;
  const ok = (uci: string) => {
    if (top === null) return true;
    const u = cp.get(uci);
    if (u !== undefined) return u >= top - 30;
    return floor === null || floor >= top - 30;
  };
  if (m && m.n >= 20) {
    const sound = m.moves.filter((x) => ok(after(epd, x.uci)?.uci ?? x.uci));
    const pick = sound[0];
    if (pick && pick.n >= 5) return { uci: pick.uci, san: pick.san, share: pick.n / m.n };
  }
  const uci = local.length ? local[0].uci : c.length ? c.reduce((a, b) => (b.cp > a.cp ? b : a)).uci : await bestMove(epd);
  const st = uci ? after(epd, uci) : null;
  return st ? { uci: st.uci, san: st.san, share: 1 } : null;
}

/**
 * Gegnerzüge: was Meister spielen, ergänzt um das, was einem selbst wirklich begegnet.
 * Kennt beides die Stellung nicht, der beste Zug laut chessdb.cn, sonst laut Stockfish (bestMove).
 */
export async function replies(epd: string, own: Tree | null, max: number, minShare = 0.12, book: Book = ifThere, bestMove?: BuildOptions['bestMove']): Promise<Choice[]> {
  const out = new Map<string, Choice>();
  const mine = own?.get(epd);
  if (mine && mine.n >= 5) for (const x of sortedMoves(mine)) if (x.n / mine.n >= 0.15) out.set(x.uci, { uci: x.uci, san: x.san, share: x.n / mine.n });
  const m = await book(epd);
  if (m && m.n >= 20)
    for (const x of m.moves) {
      const share = x.n / m.n;
      if (share < minShare) continue;
      const prev = out.get(x.uci);
      if (prev) prev.share = Math.max(prev.share, share);
      else out.set(x.uci, { uci: x.uci, san: x.san, share });
    }
  if (!out.size) {
    const c = await cloudMoves(epd).catch(() => []);
    const uci = c.length ? c.reduce((a, x) => (x.cp > a.cp ? x : a)).uci : await bestMove?.(epd).catch(() => undefined);
    const st = uci ? after(epd, uci) : null;
    if (st) out.set(st.uci, { uci: st.uci, san: st.san, share: 1 });
  }
  return [...out.values()].sort((a, b) => b.share - a.share).slice(0, max);
}

export interface BuildOptions {
  own: Tree | null;
  bestMove: (epd: string) => Promise<string | undefined>;
  /** die besten Züge laut Stockfish (mehrere Varianten), für die Prüfung der Meisterzüge */
  lines?: (epd: string) => Promise<Line[]>;
  onProgress?: (lines: number, total: number) => void;
  maxLines?: number;
  /** eigene Züge nach der Grundstellung der Eröffnung */
  depth?: number;
  signal?: AbortSignal;
}

/**
 * Wählt Varianten so aus, dass die Abspiele der Gegner anteilig vorkommen
 * (Höchstzahlverfahren) und nicht alle Plätze an das häufigste gehen.
 * bw ist der Anteil des ersten Gegnerzugs, p die Wahrscheinlichkeit der ganzen Variante.
 */
export function spread<T extends { p: number; branch: string; bw: number }>(xs: T[], max: number): T[] {
  const left = [...xs].sort((a, b) => b.p - a.p);
  const seats = new Map<string, number>();
  const out: T[] = [];
  while (left.length && out.length < max) {
    let bi = 0;
    let bv = -1;
    left.forEach((x, i) => {
      const v = x.bw / (1 + (seats.get(x.branch) ?? 0));
      if (v > bv) [bi, bv] = [i, v];
    });
    const [x] = left.splice(bi, 1);
    seats.set(x.branch, (seats.get(x.branch) ?? 0) + 1);
    out.push(x);
  }
  return out;
}

/** Kurze, unterscheidbare Namen: ohne den Kurstitel, bei Gleichstand mit dem abweichenden Zug. */
export function nameLines(lines: string[][], title: string, start: number): string[] {
  const base = lines.map((s) => {
    const o = nameOf(walk(s).map((x) => x.epd));
    const full = o && o.sans.length > start ? de(o.name) : '';
    // Kurstitel vorn abschneiden, aber nur als ganzes Wort („Budapest-Gambit angenommen“ → „Angenommen“)
    const rest = full.startsWith(title) ? full.slice(title.length) : null;
    const cut = rest !== null && !/^[\p{L}\d]/u.test(rest) ? rest.replace(/^[\s:,;–-]+/, '') : full;
    const short = /^\p{Ll}(?!\d)/u.test(cut) ? cut[0].toLocaleUpperCase('de-DE') + cut.slice(1) : cut;
    return short || (s.length > start ? `Mit ${fig(moveLabel(s[start], start))}` : title);
  });
  return base.map((b, i) => {
    const same = lines.filter((_, j) => j !== i && base[j] === b);
    if (!same.length) return b;
    // Erster Zug, der diese Variante von den gleichnamigen trennt
    const parts: string[] = [];
    let rest = same;
    for (let k = start; k < lines[i].length && rest.length; k++) {
      const next = rest.filter((s) => s[k] === lines[i][k]);
      if (next.length < rest.length) parts.push(moveLabel(lines[i][k], k));
      rest = next;
    }
    return parts.length ? `${b} mit ${fig(parts.slice(-2).join(' '))}` : b;
  });
}

const OUTAGE: Record<Outage, string> = {
  weg: 'Die Meisterdatenbank von Lichess ist gerade nicht erreichbar. Ohne sie hätte der Kurs fast keine Varianten. Prüfe deine Internetverbindung oder versuche es später noch einmal.',
  voll: 'Die Meisterdatenbank von Lichess nimmt gerade keine weiteren Anfragen an. Versuche es in ein paar Minuten noch einmal.',
  login: 'Die Meisterdatenbank von Lichess verlangt inzwischen eine Anmeldung. Ohne sie hätte der Kurs fast keine Varianten, deshalb lassen sich zurzeit keine eigenen Kurse erstellen.',
};
/** Warum es keinen Kurs gibt, in einem Satz für die Oberfläche */
export const courseError = (e: unknown): string => `Der Kurs wurde nicht erstellt. ${e instanceof SourceError ? OUTAGE[e.kind] : (e as Error).message}`;

/**
 * Baut zu jeder beliebigen Eröffnung einen Kurs aus Hauptvarianten.
 * Fällt die Meisterdatenbank unterwegs aus, gibt es einen SourceError und keinen verkürzten Kurs.
 * Was schon geladen ist, liegt im Zwischenspeicher: Ein neuer Versuch macht dort weiter.
 */
export async function buildCourse(o: Opening, color: Color, title: string, opt: BuildOptions): Promise<Course> {
  // Nach dem ersten Ausfall oder einem Abbruch sollen die übrigen Anfragen nicht weiter in der Schlange stehen
  const stop = new AbortController();
  const halt = () => stop.abort();
  opt.signal?.addEventListener('abort', halt);
  try {
    return await collect(o, color, title, opt, (epd) => masters(epd, { retry: [1000, 3000], signal: stop.signal }));
  } finally {
    halt();
    opt.signal?.removeEventListener('abort', halt);
  }
}

async function collect(o: Opening, color: Color, title: string, opt: BuildOptions, book: Book): Promise<Course> {
  const maxLines = opt.maxLines ?? 8;
  const goal = (opt.depth ?? 6) * 2;
  const root = walk(o.sans).at(-1)?.epd ?? START;
  type Open = { sans: string[]; epd: string; p: number; branch: string; bw: number };
  let open: Open[] = [{ sans: o.sans, epd: root, p: 1, branch: '', bw: 1 }];
  const start = o.sans.length;

  for (let ply = 0; ply < goal; ply++) {
    const next: Open[] = [];
    if (opt.signal?.aborted) throw new DOMException('Abgebrochen', 'AbortError');
    // Die Stellungen einer Ebene hängen nicht voneinander ab: gleichzeitig rechnen lassen, das spart die meiste Wartezeit
    let ready = 0;
    const found = await Promise.all(
      open.map(async (x) => {
        const mine = turnOf(x.epd) === color;
        const ch = mine ? [await myMove(x.epd, opt.bestMove, opt.lines, book)] : await replies(x.epd, opt.own, x.branch ? (ply < 4 ? 3 : 2) : 6, x.branch ? undefined : 0.04, book, opt.bestMove);
        opt.onProgress?.(ply * 100 + (100 * ++ready) / open.length, goal * 100);
        return ch.filter((c): c is Choice => c !== null);
      }),
    );
    for (const [i, x] of open.entries()) {
      const mine = turnOf(x.epd) === color;
      const ok = found[i];
      if (!ok.length) next.push(x);
      for (const c of ok) next.push({ sans: [...x.sans, c.san], epd: after(x.epd, c.uci)!.epd, p: x.p * (mine ? 1 : c.share), branch: x.branch || (mine ? '' : c.san), bw: x.branch || mine ? x.bw : c.share });
    }
    open = spread(next, maxLines);
  }
  const lines: string[][] = open.map((x) => {
    let s = x.sans;
    // Eine Variante endet immer mit einem eigenen Zug
    const lastMine = (s.length - 1) % 2 === (color === 'white' ? 0 : 1);
    if (!lastMine && s.length > start) s = s.slice(0, -1);
    return s;
  });
  if (lines.every((s) => s.length <= start)) throw new Error('Ab dieser Stellung sind keine weiteren Züge bekannt.');
  const uniq = [...new Map(lines.map((s) => [s.join(' '), s])).values()];
  const names = nameLines(uniq, title, start);
  return {
    id: `auto|${color}|${o.epd}`,
    name: title,
    color,
    created: Date.now(),
    origin: 'auto',
    lines: uniq.map((sans, i): CourseLine => ({ name: names[i], sans })),
  };
}
