import { useEffect, useState, type ReactNode } from 'react';
import { evalText, fig, markMoves, winProb } from '../lib/chess';
import { getEval, useStore } from '../lib/store';
import type { Color, Eval, TimeClass } from '../lib/types';
import { useData } from './data';

export const pct = (x: number, digits = 0): string => `${x.toFixed(digits).replace('.', ',')} %`;
export const num = (n: number): string => n.toLocaleString('de-DE');
export const date = (t: number): string => new Date(t).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' });
export const colorName = (c: Color): string => (c === 'white' ? 'Weiß' : 'Schwarz');
export const TC: Record<TimeClass, string> = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapid', daily: 'Fernschach' };

/** Text mit `Zügen` in Figurennotation */
export function Prose({ text }: { text: string }) {
  return (
    <>
      {markMoves(text).split('`').map((t, i) =>
        i % 2 ? (
          <span key={i} className="mv">
            {fig(t)}
          </span>
        ) : (
          t
        ),
      )}
    </>
  );
}

/** Anteile Sieg / Remis / Niederlage. Bei Meisterpartien: Weiß / Remis / Schwarz. */
export function ResultBar({ w, d, l, names = ['Siege', 'Remis', 'Niederlagen'], book = false }: { w: number; d: number; l: number; names?: [string, string, string]; book?: boolean }) {
  const n = w + d + l;
  if (!n) return <span className="muted">–</span>;
  const title = [w, d, l].map((x, i) => `${names[i]}: ${num(x)} (${pct((100 * x) / n)})`).join('\n');
  return (
    <span className={`rbar${book ? ' book' : ''}`} role="img" aria-label={title.replace(/\n/g, ', ')} title={title}>
      {w > 0 && <i className="win" style={{ flexGrow: w }} />}
      {d > 0 && <i className="draw" style={{ flexGrow: d }} />}
      {l > 0 && <i className="loss" style={{ flexGrow: l }} />}
    </span>
  );
}

export function Legend({ names = ['Sieg', 'Remis', 'Niederlage'], book = false }: { names?: [string, string, string]; book?: boolean }) {
  return (
    <span className={`legend${book ? ' book' : ''}`}>
      {(['win', 'draw', 'loss'] as const).map((k, i) => (
        <span key={k}>
          <i className={k} />
          {names[i]}
        </span>
      ))}
    </span>
  );
}

export function useEval(epd: string, depth = 18, enabled = true): Eval | null {
  const [ev, setEv] = useState<Eval | null>(() => useStore.getState().evals.get(epd) ?? null);
  useEffect(() => {
    let live = true;
    setEv(useStore.getState().evals.get(epd) ?? null);
    if (!enabled) return;
    const t = setTimeout(() => {
      getEval(epd, depth).then(
        (e) => live && setEv(e),
        () => undefined,
      );
    }, 120);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [epd, depth, enabled]);
  return ev?.epd === epd ? ev : null;
}

export function EvalBar({ ev, side }: { ev: Eval | null; side: Color }) {
  const w = ev ? winProb(ev, 'white') : 50;
  return (
    <div className={`evalbar ${side}`} role="img" aria-label={ev ? `Bewertung ${evalText(ev)}` : 'Bewertung wird berechnet'} title={ev ? `${evalText(ev)} (Stockfish, Tiefe ${ev.depth})` : 'Wird berechnet'}>
      <i style={{ height: `${w}%` }} />
    </div>
  );
}

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, ReactNode][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map(([v, t]) => (
        <button key={v} aria-pressed={v === value} onClick={() => onChange(v)}>
          {t}
        </button>
      ))}
    </div>
  );
}

export function Progress({ value, max, label }: { value: number; max: number; label: string }) {
  return (
    <div className="progress">
      <div className="progress-label">{label}</div>
      <progress value={max ? value : undefined} max={max || 1} aria-label={label} />
    </div>
  );
}

const MONTHS: [number, string][] = [
  [3, 'Letzte 3 Monate'],
  [6, 'Letzte 6 Monate'],
  [12, 'Letzte 12 Monate'],
  [24, 'Letzte 2 Jahre'],
  [0, 'Alle Partien'],
];

export function FilterBar() {
  const filter = useStore((s) => s.settings.filter);
  const games = useStore((s) => s.games);
  const set = useStore((s) => s.set);
  const stop = useStore((s) => s.stopAnalysis);
  const present = (['bullet', 'blitz', 'rapid', 'daily'] as const).filter((tc) => games.some((g) => g.tc === tc));
  const change = (f: Partial<typeof filter>) => {
    stop();
    set({ filter: { ...filter, ...f } });
  };
  return (
    <div className="filters">
      <label>
        <span className="sr">Zeitraum</span>
        <select value={filter.months} onChange={(e) => change({ months: Number(e.target.value) })}>
          {MONTHS.map(([m, t]) => (
            <option key={m} value={m}>
              {t}
            </option>
          ))}
        </select>
      </label>
      <div className="seg" role="group" aria-label="Bedenkzeit">
        {present.map((tc) => {
          const on = filter.tcs.includes(tc);
          return (
            <button
              key={tc}
              aria-pressed={on}
              onClick={() => {
                const tcs = on ? filter.tcs.filter((x) => x !== tc) : [...filter.tcs, tc];
                if (present.some((p) => tcs.includes(p))) change({ tcs });
              }}
            >
              {TC[tc]}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function AnalysisStatus() {
  const a = useStore((s) => s.analysing);
  const err = useStore((s) => s.engineError);
  const run = useStore((s) => s.runAnalysis);
  const stop = useStore((s) => s.stopAnalysis);
  if (err)
    return (
      <div className="note bad" role="alert">
        {err} <button onClick={() => location.reload()}>Seite neu laden</button>
      </div>
    );
  if (a)
    return (
      <div className="status">
        <Progress value={a.done} max={a.total} label={`${a.phase === 1 ? 'Stockfish prüft deine Stellungen' : 'Auffällige Züge werden genauer nachgerechnet'}: ${num(a.done)} von ${num(a.total)}`} />
        <button onClick={stop}>Anhalten</button>
      </div>
    );
  return <MissingHint onRun={run} />;
}

function MissingHint({ onRun }: { onRun: () => void }) {
  const { reports, games } = useData();
  const need = reports.white.needed + reports.black.needed;
  const done = reports.white.done + reports.black.done;
  if (!games.length || done >= need) return null;
  return (
    <div className="status">
      <p>
        {done ? `${num(need - done)} Stellungen aus dieser Auswahl sind noch nicht geprüft.` : 'Diese Auswahl ist noch nicht geprüft.'}
      </p>
      <button className="primary" onClick={onRun}>
        Analyse starten
      </button>
    </div>
  );
}
