import { Chess, normalizeMove } from 'chessops/chess';
import { makeFen, parseFen } from 'chessops/fen';
import { makeSan, parseSan } from 'chessops/san';
import { makeUci, parseUci } from 'chessops/util';
import type { Move } from 'chessops/types';
import type { Color, Eval } from './types';

export const epdOf = (pos: Chess): string => makeFen(pos.toSetup(), { epd: true });
export const START = epdOf(Chess.default());
export const turnOf = (epd: string): Color => (epd.split(' ')[1] === 'w' ? 'white' : 'black');
export const toFen = (epd: string): string => `${epd} 0 1`;

export function posFrom(epd: string): Chess {
  const fen = epd.split(' ').length >= 6 ? epd : toFen(epd);
  return Chess.fromSetup(parseFen(fen).unwrap()).unwrap();
}

/** Einheitliche Zugschreibweise; Rochaden immer als König-auf-Turm (e1h1). */
export const canonical = (pos: Chess, move: Move): string => makeUci(normalizeMove(pos, move));

export interface Step {
  uci: string;
  san: string;
  epd: string;
}

function step(pos: Chess, move: Move | undefined): Step | null {
  if (!move || !pos.isLegal(normalizeMove(pos, move))) return null;
  const m = normalizeMove(pos, move);
  const san = makeSan(pos, m);
  pos.play(m);
  return { uci: makeUci(m), san, epd: epdOf(pos) };
}

export const playSan = (pos: Chess, san: string): Step | null => step(pos, parseSan(pos, san));
export const playUci = (pos: Chess, uci: string): Step | null => step(pos, parseUci(uci));

const FIGURINE: Record<string, string> = { '♔': 'K', '♕': 'Q', '♖': 'R', '♗': 'B', '♘': 'N', '♚': 'K', '♛': 'Q', '♜': 'R', '♝': 'B', '♞': 'N' };
const GERMAN: Record<string, string> = { K: 'K', D: 'Q', T: 'R', L: 'B', S: 'N' };

/**
 * Eingetippter Zug → UCI in einheitlicher Schreibweise, oder null, wenn er hier nicht erlaubt ist.
 * Versteht deutsche (Sf3, Lxc4, Dd1, e8=D, 0-0), englische (Nf3) und Feldschreibweise (g1f3, e7e8q) sowie Figurinen.
 */
export function parseMoveInput(epd: string, text: string): string | null {
  const pos = posFrom(epd);
  let t = text.trim().replace(/[!?+#]+$/, '').replace(/\s+/g, '');
  if (!t) return null;
  t = [...t].map((c) => FIGURINE[c] ?? c).join('');
  // Rochade mit Null oder O, auch klein geschrieben
  if (/^[0oO]-?[0oO](-?[0oO])?$/.test(t)) t = t.replace(/[0o]/g, 'O').replace(/^O-?O-?O$/, 'O-O-O').replace(/^O-?O$/, 'O-O');
  const uci = /^[a-h][1-8]-?[a-h][1-8][qrbndtls]?$/i.test(t) ? t.replace('-', '').toLowerCase().replace(/[dtls]$/, (p) => GERMAN[p.toUpperCase()].toLowerCase()) : null;
  if (uci) {
    const m = parseUci(uci);
    if (m && pos.isLegal(normalizeMove(pos, m))) return canonical(pos, m);
  }
  const tries = [t];
  // Deutsche Figurenbuchstaben vorn und bei der Umwandlung (e8D, e8=D)
  const de = t.replace(/^[KDTLS]/, (p) => GERMAN[p]).replace(/=?([DTLS])$/, (_, p: string) => `=${GERMAN[p]}`);
  if (de !== t) tries.push(de);
  // Umwandlung ohne Gleichheitszeichen (e8Q)
  tries.push(t.replace(/([a-h][18])([QRBN])$/, '$1=$2'));
  // Kleingeschriebener Figurenbuchstabe (nf3), aber kein Bauernzug wie b4
  if (/^[nrqk][a-h1-8x]/.test(t)) tries.push(t[0].toUpperCase() + t.slice(1));
  for (const x of tries) {
    const m = parseSan(pos, x);
    if (m && pos.isLegal(normalizeMove(pos, m))) return canonical(pos, m);
  }
  return null;
}

/** Spielt einen Zug von einer gespeicherten Stellung aus. */
export const after = (epd: string, uci: string): Step | null => playUci(posFrom(epd), uci);

export function walk(sans: string[], from = START): Step[] {
  const pos = posFrom(from);
  const out: Step[] = [];
  for (const s of sans) {
    const st = playSan(pos, s);
    if (!st) break;
    out.push(st);
  }
  return out;
}

export function pvToSan(epd: string, pv: string[], max = 6): string[] {
  const pos = posFrom(epd);
  const out: string[] = [];
  for (const u of pv.slice(0, max)) {
    const st = playUci(pos, u);
    if (!st) break;
    out.push(st.san);
  }
  return out;
}

/** Felder für Pfeile: Rochade als Königszug zeigen. */
export function squares(epd: string, uci: string): [string, string] {
  const from = uci.slice(0, 2);
  let to = uci.slice(2, 4);
  const san = after(epd, uci)?.san ?? '';
  if (san.startsWith('O-O-O')) to = `c${from[1]}`;
  else if (san.startsWith('O-O')) to = `g${from[1]}`;
  return [from, to];
}

const FIG: Record<string, string> = { K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘' };
export const fig = (san: string): string => san.replace(/[KQRBN]/g, (c) => FIG[c]).replace(/O/g, '0');

const SAN_IN_TEXT = /(^|[\s(„"'/,;:–-])((?:\d+\.(?:\.\.)?\s?)?(?:\.\.\.)?(?:[KQRBN][a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?|O-O(?:-O)?)[+#]?[!?]*)(?=$|[\s),.;:!?“"'/–-])/g;
/** Figurenzüge in Text ohne Backticks markieren (`Nf3`), damit sie überall als ♘f3 erscheinen */
export const markMoves = (text: string): string =>
  text
    .split('`')
    .map((t, i) => (i % 2 ? t : t.replace(SAN_IN_TEXT, (_, pre: string, mv: string) => `${pre}\`${mv}\``)))
    .join('`');

/** "1.d4 d5 2.♗f4" ab Halbzug startPly */
export function lineText(sans: string[], startPly = 0): string {
  return sans
    .map((s, i) => {
      const p = startPly + i;
      const no = Math.floor(p / 2) + 1;
      return p % 2 === 0 ? `${no}.${fig(s)}` : i === 0 ? `${no}…${fig(s)}` : fig(s);
    })
    .join(' ');
}

export const moveLabel = (san: string, ply: number): string =>
  `${Math.floor(ply / 2) + 1}${ply % 2 ? '…' : '.'}${fig(san)}`;

/** Gewinnchance in Prozent aus Sicht von color (Formel von Lichess). */
export function winProb(ev: Pick<Eval, 'cp' | 'mate'>, color: Color): number {
  let w: number;
  if (ev.mate !== undefined) w = ev.mate > 0 ? 100 : 0;
  else {
    const cp = Math.max(-1000, Math.min(1000, ev.cp ?? 0));
    w = 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
  }
  return color === 'white' ? w : 100 - w;
}

export function evalText(ev: Pick<Eval, 'cp' | 'mate'>): string {
  if (ev.mate !== undefined) return `Matt in ${Math.abs(ev.mate)}`;
  const v = Math.round((ev.cp ?? 0) / 10) / 10;
  return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1).replace('.', ',');
}
