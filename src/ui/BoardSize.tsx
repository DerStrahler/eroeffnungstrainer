// Brettgröße: als CSS-Variable --board-size auf der Seite, verstellbar über den Griff am Brett und in den Einstellungen.
// Gilt für alle großen Bretter (Training, Zugbaum, Lexikon), nicht für die kleinen Vorschaubretter.
import { useEffect, useRef } from 'react';
import { useStore } from '../lib/store';

export const BOARD_DEFAULT = 560;
export const BOARD_MIN = 320;
export const BOARD_MAX = 1000;
const STEP = 20;

const apply = (px: number) => document.documentElement.style.setProperty('--board-size', `${px}px`);

/** Größtes Brett, das neben der Textspalte noch ins Fenster passt (auf schmalen Bildschirmen: die volle Breite) */
export function roomFor(): number {
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const w = document.documentElement.clientWidth;
  // Seitenrand 1,5rem je Seite; ab 900 px steht rechts die Textspalte (mindestens 16rem) mit 1,75rem Abstand
  return Math.round(w - 3 * rem - (w > 900 ? 17.75 * rem : 0));
}

export const clampSize = (px: number) => Math.max(BOARD_MIN, Math.min(BOARD_MAX, Math.round(px / STEP) * STEP));

/** Setzt die gespeicherte Größe als CSS-Variable; einmal in der App */
export function useBoardSize() {
  const size = useStore((s) => s.settings.boardSize);
  useEffect(() => apply(Number.isFinite(size) ? clampSize(size) : BOARD_DEFAULT), [size]);
}

/** Griff unten rechts am Brett: ziehen, mit den Pfeiltasten oder per Doppelklick zurück auf Standard */
export function BoardGrip() {
  const size = useStore((s) => s.settings.boardSize);
  const set = useStore((s) => s.set);
  const drag = useRef<{ x: number; y: number; w: number; now: number } | null>(null);
  const save = (px: number) => {
    const v = clampSize(Math.min(px, Math.max(BOARD_MIN, roomFor())));
    apply(v);
    set({ boardSize: v });
  };
  return (
    <div
      className="board-grip"
      role="slider"
      tabIndex={0}
      aria-label="Brettgröße"
      aria-valuemin={BOARD_MIN}
      aria-valuemax={BOARD_MAX}
      aria-valuenow={size}
      aria-valuetext={size === BOARD_DEFAULT ? 'Standard' : `${size} Pixel`}
      title="Ziehen ändert die Brettgröße, Doppelklick stellt sie zurück"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        const board = e.currentTarget.parentElement!.getBoundingClientRect();
        drag.current = { x: e.clientX, y: e.clientY, w: board.width, now: board.width };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        // Die linke obere Ecke bleibt stehen, die Ecke folgt dem Zeiger
        d.now = Math.max(BOARD_MIN, Math.min(BOARD_MAX, roomFor(), d.w + (e.clientX - d.x + e.clientY - d.y) / 2));
        apply(Math.round(d.now));
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        if (!d) return;
        drag.current = null;
        e.currentTarget.releasePointerCapture(e.pointerId);
        save(d.now);
      }}
      onPointerCancel={() => {
        drag.current = null;
        apply(size);
      }}
      onDoubleClick={() => save(BOARD_DEFAULT)}
      onKeyDown={(e) => {
        const by = { ArrowRight: STEP, ArrowUp: STEP, ArrowLeft: -STEP, ArrowDown: -STEP } as Record<string, number>;
        if (e.key in by) save(size + by[e.key]);
        else if (e.key === 'Home') save(BOARD_DEFAULT);
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <svg viewBox="0 0 12 12" aria-hidden="true">
        <path d="M10.5 3.5 3.5 10.5M10.5 7.5 7.5 10.5" />
      </svg>
    </div>
  );
}
