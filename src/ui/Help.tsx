// Das Fragezeichen: zeigt beim Darüberfahren, mit der Tastatur oder beim Antippen einen Erklärtext.
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

const GAP = 8;
const EDGE = 12;

export function Help({ about, children }: { /** worum es geht, für die Vorlesefunktion */ about: string; children: ReactNode }) {
  const id = useId();
  const btn = useRef<HTMLButtonElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  /** angeklickt: bleibt offen, bis man daneben klickt oder Escape drückt */
  const [pinned, setPinned] = useState(false);
  const timer = useRef(0);
  /** mit Escape geschlossen: erst wieder öffnen, wenn der Zeiger weg war */
  const mute = useRef(false);

  const later = (on: boolean, ms: number) => {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen(on), ms);
  };
  const close = useCallback(() => {
    clearTimeout(timer.current);
    setPinned(false);
    setOpen(false);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);

  const place = useCallback(() => {
    const b = btn.current?.getBoundingClientRect();
    const t = tip.current;
    if (!b || !t) return;
    const { offsetWidth: w, offsetHeight: h } = t;
    const vw = document.documentElement.clientWidth;
    const below = b.bottom + GAP + h <= innerHeight - EDGE;
    const above = b.top - GAP - h >= EDGE;
    // Passt der Text weder darunter noch darüber, kommt er daneben, damit er das Fragezeichen nicht verdeckt
    const beside = !below && !above;
    const left = beside && b.right + GAP + w <= vw - EDGE ? b.right + GAP : beside && b.left - GAP - w >= EDGE ? b.left - GAP - w : b.left + b.width / 2 - w / 2;
    t.style.left = `${Math.max(EDGE, Math.min(vw - EDGE - w, left))}px`;
    t.style.top = `${below ? b.bottom + GAP : above ? b.top - GAP - h : Math.max(EDGE, Math.min(innerHeight - EDGE - h, b.top + b.height / 2 - h / 2))}px`;
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    place();
    addEventListener('scroll', place, { capture: true, passive: true });
    addEventListener('resize', place);
    return () => {
      removeEventListener('scroll', place, { capture: true });
      removeEventListener('resize', place);
    };
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      mute.current = true;
      close();
    };
    const down = (e: PointerEvent) => {
      const n = e.target as Node;
      if (!btn.current?.contains(n) && !tip.current?.contains(n)) close();
    };
    addEventListener('keydown', key, true);
    addEventListener('pointerdown', down, true);
    return () => {
      removeEventListener('keydown', key, true);
      removeEventListener('pointerdown', down, true);
    };
  }, [open, close]);

  return (
    <>
      <button
        ref={btn}
        type="button"
        className="help"
        aria-label={`Erklärung: ${about}`}
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        onPointerEnter={(e) => e.pointerType === 'mouse' && !mute.current && later(true, 90)}
        onPointerLeave={(e) => {
          mute.current = false;
          if (e.pointerType === 'mouse' && !pinned) later(false, 180);
        }}
        onFocus={(e) => e.currentTarget.matches(':focus-visible') && later(true, 0)}
        onBlur={() => !pinned && later(false, 0)}
        onClick={() => {
          mute.current = false;
          if (pinned) return close();
          clearTimeout(timer.current);
          setPinned(true);
          setOpen(true);
        }}
      >
        ?
      </button>
      {open &&
        createPortal(
          <div
            ref={tip}
            id={id}
            role="tooltip"
            className="help-tip"
            // Am Handy kann der Text das Fragezeichen verdecken: Antippen schließt ihn
            onClick={(e) => (e.nativeEvent as PointerEvent).pointerType === 'touch' && close()}
            onPointerEnter={(e) => e.pointerType === 'mouse' && clearTimeout(timer.current)}
            onPointerLeave={(e) => e.pointerType === 'mouse' && !pinned && later(false, 180)}
          >
            {children}
          </div>,
          document.body,
        )}
    </>
  );
}
