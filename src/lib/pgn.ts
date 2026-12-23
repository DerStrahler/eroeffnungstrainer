import { Chess } from 'chessops/chess';
import { START, epdOf, playSan } from './chess';
import type { Game, TimeClass } from './types';

/** So viele Halbzüge werden je Partie gespeichert (15 Züge). */
export const STORE_PLIES = 30;

export interface Movetext {
  sans: string[];
  /** Restzeit nach dem Zug in Sekunden, -1 = unbekannt */
  clocks: number[];
}

export function parseMovetext(pgn: string): Movetext {
  const i = pgn.lastIndexOf(']\n');
  // Kopfzeilen enden mit "]\n\n"; Uhrangaben stehen in geschweiften Klammern ohne Zeilenumbruch.
  const body = i >= 0 ? pgn.slice(i + 2) : pgn;
  const sans: string[] = [];
  const clocks: number[] = [];
  for (const m of body.matchAll(/\{([^}]*)\}|([^\s{}]+)/g)) {
    if (m[1] !== undefined) {
      const c = /\[%clk (\d+):(\d+):([\d.]+)\]/.exec(m[1]);
      if (c && sans.length) clocks[sans.length - 1] = +c[1] * 3600 + +c[2] * 60 + +c[3];
      continue;
    }
    const tok = m[2].replace(/^\d+\.+/, '');
    if (!tok || /^(1-0|0-1|1\/2-1\/2|\*|\$\d+)$/.test(tok)) continue;
    sans.push(tok);
    clocks.push(-1);
  }
  return { sans, clocks };
}

const LOSS = new Set(['checkmated', 'resigned', 'timeout', 'abandoned', 'lose', 'threecheck', 'kingofthehill', 'bughousepartnerlose']);

export function parseTimeControl(tc: string): { base: number; inc: number } {
  if (tc.includes('/')) return { base: 0, inc: 0 };
  const [b, i] = tc.split('+');
  return { base: Number(b) || 0, inc: Number(i) || 0 };
}

export interface RawGame {
  url: string;
  pgn?: string;
  uuid: string;
  end_time: number;
  time_class: TimeClass;
  time_control: string;
  rules: string;
  white: { username: string; rating: number; result: string };
  black: { username: string; rating: number; result: string };
}

/** Wandelt eine chess.com-Partie um. null = Variante, leer oder nicht lesbar. */
export function convertGame(raw: RawGame, user: string): Game | null {
  if (raw.rules !== 'chess' || !raw.pgn || /\[SetUp "1"\]/.test(raw.pgn)) return null;
  const me = user.toLowerCase();
  const color = raw.white.username.toLowerCase() === me ? 'white' : raw.black.username.toLowerCase() === me ? 'black' : null;
  if (!color) return null;
  const { sans: all, clocks } = parseMovetext(raw.pgn);
  if (all.length < 2) return null;
  const mine = raw[color];
  const other = raw[color === 'white' ? 'black' : 'white'];
  const { base, inc } = parseTimeControl(raw.time_control);

  const pos = Chess.default();
  const sans: string[] = [];
  const ucis: string[] = [];
  const epds: string[] = [START];
  const spent: number[] = [];
  for (let i = 0; i < Math.min(all.length, STORE_PLIES); i++) {
    const st = playSan(pos, all[i]);
    if (!st) return null;
    sans.push(st.san);
    ucis.push(st.uci);
    epds.push(epdOf(pos));
    const prev = i >= 2 ? clocks[i - 2] : base;
    spent.push(base > 0 && clocks[i] >= 0 && prev >= 0 ? Math.max(0, prev + inc - clocks[i]) : -1);
  }
  return {
    id: raw.uuid || raw.url,
    user: me,
    url: raw.url,
    t: raw.end_time * 1000,
    tc: raw.time_class,
    base,
    color,
    score: mine.result === 'win' ? 1 : LOSS.has(mine.result) ? 0 : 0.5,
    reason: mine.result === 'win' ? other.result : mine.result,
    my: mine.rating,
    opp: other.rating,
    oppName: other.username,
    plies: all.length,
    sans,
    ucis,
    epds,
    spent,
  };
}
