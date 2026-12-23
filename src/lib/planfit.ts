// Züge in Erklärtexten: `Nf3`, `...Bxd3`, `4.Nf3 Bg7 5.Bg5`, dazu Figurenzüge ohne Backticks.
// Hier wird geprüft, ob die Züge eines Texts zu einer Stellung passen: Ein Plan, der `...Bxd3` nennt,
// obwohl kein Läufer nach d3 kommt, oder `Nf3`, obwohl der Springer schon dort steht, gehört zu einer anderen Stellung.
import { Chess } from 'chessops/chess';
import { parseSan } from 'chessops/san';
import { markMoves, posFrom } from './chess';
import type { Color } from './types';

export interface TextMove {
  san: string;
  /** Seite, wenn der Text sie nennt (`...e5`, `4.Nf3`) */
  color: Color | null;
  /** folgt im selben Abschnitt auf einen Zug der anderen Seite (`Bxf6 Bxf6`) */
  follows: boolean;
}

const other = (c: Color): Color => (c === 'white' ? 'black' : 'white');

/** Alle Züge eines Texts in Lesereihenfolge */
export function textMoves(text: string): TextMove[] {
  const out: TextMove[] = [];
  for (const span of markMoves(text).matchAll(/`([^`]+)`/g)) {
    let first = true;
    for (const raw of span[1].trim().split(/\s+/)) {
      const m = /^(\d+)?(\.\.\.|…|\.)?(.*)$/.exec(raw)!;
      const san = m[3].replace(/[!?]+$/, '');
      if (!san) continue;
      const color: Color | null = m[2] === '...' || m[2] === '…' ? 'black' : m[2] === '.' && m[1] ? 'white' : null;
      out.push({ san, color, follows: !first });
      first = false;
    }
  }
  return out;
}

/** Sätze eines Texts; Punkte in Zügen (`...e5`, `4.Nf3`) trennen keine Sätze */
export function sentences(text: string): string[] {
  const spans: string[] = [];
  const masked = markMoves(text).replace(/`[^`]*`/g, (s) => `\u0000${spans.push(s) - 1}\u0000`);
  return masked
    .split(/(?<=[.!?:])\s+/)
    .map((s) => s.replace(/\u0000(\d+)\u0000/g, (_, i: string) => spans[Number(i)]))
    .filter((s) => s.trim());
}

/**
 * Sätze, die nicht von der gezeigten Stellung handeln, sondern von einer früheren oder einer anderen Zugfolge:
 * „Kommt `h3` im sechsten Zug statt `Be2` …“, „… wie in der Variante `4.Nf3 Bg7 5.Bg5`“.
 */
const ELSEWHERE = /`[^`]*\d+\.[^`]*`|\bstatt\b|\bstattdessen\b|\bim (ersten|zweiten|dritten|vierten|fünften|sechsten|siebten|achten|neunten|zehnten|\d+\.) Zug\b|\bschon vorher\b/i;

/** Stellung mit der anderen Seite am Zug; null, wenn das keine gültige Stellung ergibt (z. B. König im Schach) */
function withTurn(pos: Chess, color: Color): Chess | null {
  if (pos.turn === color) return pos.clone();
  const setup = pos.toSetup();
  setup.turn = color;
  setup.epSquare = undefined;
  const r = Chess.fromSetup(setup);
  return r.isOk ? r.value : null;
}

/** Spielt den Zug für color; 'unklar', wenn sich die Stellung dafür nicht herstellen lässt */
function tryMove(pos: Chess, color: Color, san: string): Chess | 'unklar' | null {
  const p = withTurn(pos, color);
  if (!p) return 'unklar';
  const mv = parseSan(p, san);
  if (!mv) return null;
  p.play(mv);
  return p;
}

export interface Fit {
  /** Züge, die zur Stellung passen müssen (Sätze über andere Zugfolgen zählen nicht) */
  checked: number;
  /** davon nicht spielbar */
  bad: string[];
}

/**
 * Prüft die Züge eines Texts gegen die Stellung (epd). Jeder Zug darf auf den vorher genannten aufbauen
 * („Gegen `...O-O` spielst du `Bd3`, dann `Ne5`“). Geht er dort nicht, zählen die Stellung vor dem
 * letzten genannten Zug (Alternativen) und die Ausgangsstellung.
 * Ohne Angabe der Seite gilt: Schreibt der Text Züge von Schwarz mit „...“, ist ein Zug ohne „...“ zuerst einer
 * von Weiß; sonst zuerst einer von side (wessen Plan es ist). Geht er für diese Seite nicht, zählt auch die andere.
 */
export function fit(text: string, epd: string, side: Color): Fit {
  const base = posFrom(epd);
  const plain: Color = textMoves(text).some((m) => m.color === 'black') ? 'white' : side;
  let cur = base;
  /** Stellung vor dem zuletzt gespielten Zug: für Alternativen („`Nf6` oder `Nge7`“, „`fxg3` wäre schlecht“) */
  let before = base;
  let prev: Color | null = null;
  const bad: string[] = [];
  let checked = 0;
  for (const sentence of sentences(text)) {
    if (ELSEWHERE.test(sentence)) continue;
    for (const m of textMoves(sentence)) {
      checked++;
      const colors: Color[] = m.color ? [m.color] : m.follows && prev ? [other(prev)] : [plain, other(plain)];
      let hit: { pos: Chess | null; color: Color } | null = null;
      for (const c of colors) {
        for (const from of new Set([cur, before, base])) {
          const r = tryMove(from, c, m.san);
          if (r) {
            hit = { pos: r === 'unklar' ? null : r, color: c };
            break;
          }
        }
        if (hit) break;
      }
      if (hit) {
        if (hit.pos) {
          before = cur;
          cur = hit.pos;
        }
        prev = hit.color;
      } else {
        bad.push(m.san);
        prev = colors.length === 1 ? colors[0] : null;
      }
    }
  }
  return { checked, bad };
}

/** Züge des Texts, die in der Stellung nicht gehen */
export const misfits = (text: string, epd: string, side: Color): string[] => fit(text, epd, side).bad;
