import './board.css';
import { useEffect, useRef, useState, useLayoutEffect } from 'react';
import { Chessground } from '@lichess-org/chessground';
import type { Api } from '@lichess-org/chessground/api';
import type { DrawShape } from '@lichess-org/chessground/draw';
import type { Key } from '@lichess-org/chessground/types';
import { chessgroundDests } from 'chessops/compat';
import { parseSquare } from 'chessops/util';
import { after, canonical, parseMoveInput, posFrom, squares, turnOf } from '../lib/chess';
import type { Color } from '../lib/types';
import { moveSound, play } from './sound';
import { BoardGrip } from './BoardSize';

export interface Arrow {
  uci: string;
  /** alt = ebenso guter Zug neben dem besten; r0 bis r3 = Antworten je Gegnerzug, setup = weiterer Aufbau */
  kind: 'best' | 'alt' | 'bad' | 'hint' | 'r0' | 'r1' | 'r2' | 'r3' | 'setup';
  /** Stellung, in der der Zug gespielt wird, falls es nicht die gezeigte ist */
  epd?: string;
  /** Zug des Gegners, dünner als deine Antwort */
  thin?: boolean;
  /** Nummer in der Pfeilspitze, damit Farben nicht allein entscheiden */
  label?: string;
}

interface Props {
  epd: string;
  side: Color;
  /** Zug, der zu dieser Stellung geführt hat */
  last?: { epd: string; uci: string } | null;
  arrows?: Arrow[];
  /** fehlt = Brett nur ansehen */
  onMove?: (uci: string) => void;
  /** erhöhen, um das Brett nach einem zurückgewiesenen Zug zurückzusetzen */
  nonce?: number;
  coords?: boolean;
  /** reines Vorschaubild, nie bedienbar */
  still?: boolean;
  label?: string;
  /** Stellungswechsel ohne Ton (kurzer Blick auf eine andere Stellung) */
  quiet?: boolean;
}

const BRUSH = { best: 'green', alt: 'paleGreen', bad: 'red', hint: 'blue', r0: 'r0', r1: 'r1', r2: 'r2', r3: 'r3', setup: 'setup' } as const;
/** Farben der Antwortpfeile; auch bei Farbsehschwäche und auf allen sechs Brettern unterscheidbar. Dieselben Werte stehen als --tone-… in styles.css. */
export const TONE_COLORS = { r0: '#1722a3', r1: '#fd5b0b', r2: '#ca44c3', r3: '#116c63', setup: '#453a30' } as const;
/** Strichbreiten in 1/64 Feld */
const WIDTH = { own: 11, thin: 6 } as const;
/** Nummern, die in der Pfeilspitze sitzen. Die Bibliothek kennt nur ein deckendes Schild neben der Spitze;
    Lage und Größe der Spitze folgen ihren Maßen (renderArrow und renderMarker in svg.js). */
function headLabels(moves: { orig: Key; dest: Key }[], arrows: Arrow[], side: Color) {
  const at = (k: Key) => [k.charCodeAt(0) - 97, 8 - Number(k[1])].map((v) => (side === 'white' ? v : 7 - v));
  const angles = moves.map(({ orig, dest }) => {
    const [a, b] = [at(orig), at(dest)];
    return Math.atan2(b[1] - a[1], b[0] - a[0]);
  });
  const slot = (a: number) => (Math.round((a * 8) / Math.PI) + 16) % 16;
  // Kommen zwei Pfeile aus ähnlicher Richtung auf dasselbe Feld, enden alle Pfeile dort etwas früher
  const crowded = (dest: Key) => {
    const s = moves.flatMap((m, i) => (m.dest === dest ? [slot(angles[i])] : []));
    return s.some((x) => s.some((y) => x !== y && Math.min((x - y + 16) % 16, (y - x + 16) % 16) < 4));
  };
  return arrows.map((a, i) => {
    if (!a.label) return undefined;
    const w = a.thin ? WIDTH.thin : WIDTH.own;
    const back = ((crowded(moves[i].dest) ? 20 : 10) + 1.05 * w) / 0.64;
    const [x, y] = [50 - Math.cos(angles[i]) * back, 50 - Math.sin(angles[i]) * back];
    return { html: `<text class="arrow-no${a.thin ? ' thin' : ''}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${a.thin ? 17 : 27}">${a.label}</text>`, center: 'dest' as const };
  });
}
const PROMO = [
  ['queen', 'Dame'],
  ['knight', 'Springer'],
  ['rook', 'Turm'],
  ['bishop', 'Läufer'],
] as const;

/** Zeitpunkt, zu dem ein Brett mit fokussiertem Eingabefeld verschwand: Das nächste Brett übernimmt den Fokus. */
let refocusAt = 0;

export function Board({ epd, side, last, arrows = [], onMove, nonce = 0, coords = true, still = false, label, quiet = false }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  const cb = useRef(onMove);
  cb.current = onMove;
  const [promo, setPromo] = useState<{ from: Key; to: Key } | null>(null);
  const interactive = Boolean(onMove);
  const [typed, setTyped] = useState('');
  const [typedErr, setTypedErr] = useState('');
  // Das Eingabefeld bleibt stehen, auch wenn das Brett kurz gesperrt ist (Prüfen, Gegenzug):
  // sonst ginge der Fokus nach jedem Zug verloren.
  const [hadMove, setHadMove] = useState(interactive);
  if (interactive && !hadMove) setHadMove(true);
  const entry = hadMove && !still;
  const input = useRef<HTMLInputElement>(null);
  // Nur die großen Bretter (Training, Zugbaum, Lexikon) bekommen den Griff für die Größe
  const [big, setBig] = useState(false);
  useLayoutEffect(() => setBig(Boolean(el.current?.closest('.study-board'))), []);
  // Ton: Eigene Züge klingen sofort beim Ziehen, alle anderen (Gegner, Vor und Zurück), wenn die Stellung kommt
  const sounded = useRef('');
  const shownLast = useRef<string | null>(null);
  const wasQuiet = useRef(false);
  const sayMove = (from: string, uci: string) => {
    const san = after(from, uci)?.san;
    if (san) play(moveSound(san));
  };
  useLayoutEffect(() => {
    if (!entry) return;
    const node = input.current;
    if (node && Date.now() - refocusAt < 1500) node.focus({ preventScroll: true });
    refocusAt = 0;
    return () => {
      if (node && document.activeElement === node) refocusAt = Date.now();
    };
  }, [entry]);
  /** Zug über die Tastatur: erst auf dem Brett zeigen, dann wie ein gezogener Zug melden */
  const enter = () => {
    if (!interactive) return;
    const t = typed.trim();
    const uci = parseMoveInput(epd, typed);
    if (!uci) {
      const promo = t && /[a-h]?x?[a-h][18]$|[a-h][27][a-h][18]$/i.test(t) && (parseMoveInput(epd, t + '=D') || parseMoveInput(epd, t + 'q'));
      setTypedErr(
        promo
          ? `Bei einer Umwandlung bitte die neue Figur dazuschreiben, zum Beispiel ${t}=D (Dame) oder ${t}=S (Springer).`
          : t
            ? `„${t}“ ist hier kein erlaubter Zug.`
            : 'Bitte einen Zug eintippen, zum Beispiel Sf3 oder e4.',
      );
      return;
    }
    setTyped('');
    setTypedErr('');
    const [from, to] = squares(epd, uci) as [Key, Key];
    api.current?.move(from, to);
    sounded.current = epd + uci;
    sayMove(epd, uci);
    cb.current?.(uci);
  };

  const submit = (from: Key, to: Key, promotion?: 'queen' | 'knight' | 'rook' | 'bishop') => {
    const pos = posFrom(epd);
    const uci = canonical(pos, { from: parseSquare(from)!, to: parseSquare(to)!, promotion });
    sounded.current = epd + uci;
    sayMove(epd, uci);
    cb.current?.(uci);
  };

  useEffect(() => {
    // viewOnly darf sich später nicht ändern: Die Bibliothek bindet Klicks nur beim Aufbau.
    // Gesperrt wird deshalb über movable.color.
    // Bei reduzierter Bewegung (Systemeinstellung) gleiten die Figuren nicht
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    api.current = Chessground(el.current!, { viewOnly: still, coordinates: coords, animation: { enabled: !calm.matches, duration: 220 }, highlight: { check: true } });
    for (const [key, color] of Object.entries(TONE_COLORS)) api.current.state.drawable.brushes[key] = { key, color, opacity: 1, lineWidth: WIDTH.own };
    const onCalm = () => api.current?.set({ animation: { enabled: !calm.matches } });
    calm.addEventListener('change', onCalm);
    // Beim Drehen oder Verkleinern sofort neu messen: Sonst behält das Brett ein Bild lang die alte Breite,
    // und ein Handy zoomt deshalb dauerhaft heraus. Bei Breite 0 (Fenster kurz minimiert, Brett versteckt) nicht messen:
    // Die Bibliothek rechnet sonst Pfeile mit NaN; die nächste echte Größenänderung zeichnet neu.
    const onResize = () => {
      if (el.current && el.current.getBoundingClientRect().width > 0) api.current?.redrawAll();
    };
    addEventListener('resize', onResize);
    return () => {
      calm.removeEventListener('change', onCalm);
      removeEventListener('resize', onResize);
      api.current?.destroy();
    };
    // Nur einmal aufbauen; Änderungen laufen über set()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const arrowKey = arrows.map((a) => [a.kind, a.uci, a.label, a.thin, a.epd].join('|')).join();
  const lastKey = last ? last.epd + last.uci : '';
  const applied = useRef('');
  useEffect(() => {
    const pos = posFrom(epd);
    const turn = turnOf(epd);
    // Die Figuren nur bei einer neuen Stellung setzen oder wenn ein Zug zurückgewiesen wurde (nonce).
    // Sonst spränge eine gerade gezogene Figur zurück, sobald das Brett zum Prüfen gesperrt wird.
    const key = `${epd}|${lastKey}|${nonce}`;
    const fresh = applied.current !== key;
    applied.current = key;
    if (fresh) setPromo(null);
    // Neuer letzter Zug, aber nicht beim ersten Bild und nicht für einen Zug, der beim Ziehen schon klang
    if (fresh && !still && !quiet && !wasQuiet.current && last && shownLast.current !== null && shownLast.current !== lastKey) {
      if (lastKey === sounded.current) sounded.current = '';
      else sayMove(last.epd, last.uci);
    }
    if (fresh) {
      shownLast.current = lastKey;
      wasQuiet.current = quiet;
    }
    if (!api.current) return;
    const cg = api.current;
    // Chessground misst die Animation mit dem Zeitstempel des Bildes. War der Rechner gerade beschäftigt, liegt der vor
    // dem Start der Animation, und die Figuren flögen kurz weit über den Brettrand. Dann beginnt sie mit diesem Bild.
    const clamp = (now: number) => {
      const c = cg.state.animation.current;
      if (c && c.start > now) c.start = now;
    };
    const running = !!cg.state.animation.current;
    // vor set() angemeldet, läuft also vor dem ersten Animationsschritt
    if (!running) requestAnimationFrame(clamp);
    cg.set({
      ...(fresh && {
        fen: epd.split(' ')[0],
        turnColor: turn,
        check: pos.isCheck() ? turn : false,
        lastMove: last ? (squares(last.epd, last.uci) as Key[]) : undefined,
      }),
      orientation: side,
      movable: {
        free: false,
        color: interactive ? turn : undefined,
        dests: interactive ? (chessgroundDests(pos) as Map<Key, Key[]>) : new Map(),
        showDests: true,
        events: {
          after: (from, to) => {
            const piece = pos.board.get(parseSquare(from)!);
            if (piece?.role === 'pawn' && (to[1] === '8' || to[1] === '1')) setPromo({ from, to });
            else submit(from, to);
          },
        },
      },
      premovable: { enabled: false },
    });
    // Lief noch eine Animation, ist deren nächster Schritt schon angemeldet: gleich berichtigen
    if (running) clamp(Number(document.timeline.currentTime ?? 0));
    const moves = arrows.map((a) => {
      const [orig, dest] = squares(a.epd ?? epd, a.uci) as [Key, Key];
      return { orig, dest };
    });
    const labels = headLabels(moves, arrows, side);
    cg.setAutoShapes(arrows.map((a, i): DrawShape => ({ ...moves[i], brush: BRUSH[a.kind], ...(a.thin && { modifiers: { lineWidth: WIDTH.thin } }), ...(labels[i] && { customSvg: labels[i] }) })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [epd, side, lastKey, arrowKey, interactive, nonce]);

  return (
    <div className="board" role="group" aria-label={label ?? `Schachbrett, ${turnOf(epd) === 'white' ? 'Weiß' : 'Schwarz'} am Zug`}>
      <div ref={el} className="cg" />
      {big && <BoardGrip />}
      {entry && (
        <form
          className="move-entry"
          onSubmit={(e) => {
            e.preventDefault();
            enter();
          }}
        >
          <label>
            Zug eintippen
            <input
              ref={input}
              value={typed}
              readOnly={!interactive}
              aria-disabled={!interactive || undefined}
              onChange={(e) => {
                setTyped(e.target.value);
                setTypedErr('');
              }}
              placeholder="z. B. Sf3, e4, 0-0"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              aria-describedby={typedErr ? 'move-entry-err' : undefined}
            />
          </label>
          <button type="submit" aria-disabled={!interactive || undefined}>
            Ziehen
          </button>
          {typedErr && (
            <span id="move-entry-err" className="note bad" role="alert">
              {typedErr}
            </span>
          )}
        </form>
      )}
      {promo && (
        <div className="promo" role="dialog" aria-label="Umwandlung wählen">
          {PROMO.map(([role, name]) => (
            <button key={role} onClick={() => submit(promo.from, promo.to, role)}>
              {name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
