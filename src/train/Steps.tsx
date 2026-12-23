import { useEffect, type ReactNode } from 'react';
import { fig, moveLabel } from '../lib/chess';

/** Zurück und vor in der laufenden Übung, auch mit den Pfeiltasten. */
export function StepNav({ at, max, go, children }: { at: number; max: number; go: (i: number) => void; children?: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      // Beim Tippen (Zug eintippen, Suche) gehören die Pfeiltasten dem Eingabefeld
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === 'ArrowLeft' && at > 0) go(at - 1);
      else if (e.key === 'ArrowRight' && at < max) go(at + 1);
      else return;
      e.preventDefault();
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  });
  return (
    <div className="nav steps">
      <button onClick={() => go(at - 1)} disabled={at <= 0}>
        ← Zug zurück
      </button>
      <button onClick={() => go(at + 1)} disabled={at >= max}>
        Zug vor →
      </button>
      {children}
    </div>
  );
}

export function OptionsToggle({ open, set }: { open: boolean; set: (v: boolean) => void }) {
  return (
    <button aria-pressed={open} onClick={() => set(!open)}>
      Zugmöglichkeiten
    </button>
  );
}

/** Bisherige Züge; ein Klick springt zur Stellung nach diesem Zug. */
export function MoveLine({ sans, at, go, tone }: { sans: string[]; at: number; go: (i: number) => void; tone?: (i: number) => string }) {
  if (!sans.length) return <p className="line">Grundstellung</p>;
  return (
    <ol className="movelist mv" aria-label="Züge">
      {sans.map((s, i) => (
        <li key={i}>
          <button aria-current={i === at - 1} className={`${i >= at ? 'future' : ''} ${tone?.(i) ?? ''}`} onClick={() => go(i + 1)}>
            {i % 2 === 0 ? moveLabel(s, i) : fig(s)}
          </button>
        </li>
      ))}
    </ol>
  );
}
