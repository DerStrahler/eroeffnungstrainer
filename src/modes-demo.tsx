/*
 * Vorführseite für die Spielmodi, nur in der Entwicklung: http://localhost:<port>/modes.html
 * Adresse: ?pack=white|black&mode=sparring|boss|<Fallen-id>&line=<Varianten-id>&seed=<Zahl>
 * Ergebnisse landen in window.__results (für Oberflächentests).
 */
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@lichess-org/chessground/assets/chessground.base.css';
import '@lichess-org/chessground/assets/chessground.cburnett.css';
import './styles.css';
import whitePack from '../tests/fixtures/pack-modes.json';
import blackPack from '../tests/fixtures/pack-modes-black.json';
import type { Pack } from './lib/pack';
import { Sparring } from './train/Sparring';
import { TrapRun } from './train/TrapRun';

const PACKS = { white: whitePack as Pack, black: blackPack as Pack };
type Key = keyof typeof PACKS;

declare global {
  interface Window {
    __results: unknown[];
  }
}
window.__results = [];

/** Kleiner Zufallsgenerator mit Startwert (mulberry32), damit Tests wiederholbar sind */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const q = new URLSearchParams(location.search);
const seed = q.get('seed');
const random = seed ? seeded(Number(seed)) : Math.random;

function Demo() {
  const [pk, setPk] = useState<Key>(q.get('pack') === 'black' ? 'black' : 'white');
  const [mode, setMode] = useState(q.get('mode') ?? 'sparring');
  const [run, setRun] = useState(0);
  const [log, setLog] = useState<unknown[]>([]);
  const [got, setGot] = useState<Set<string>>(new Set());
  const pack = PACKS[pk];
  const trap = pack.traps.find((t) => t.id === mode);
  const pick = (p: Key, m: string) => {
    setPk(p);
    setMode(m);
    setRun((r) => r + 1);
  };
  const push = (r: unknown) => {
    window.__results.push(r);
    setLog((l) => [...l, r]);
  };
  return (
    <>
      <nav className="top" aria-label="Demo">
        <span className="brand">Spielmodi (Demo)</span>
      </nav>
      <main>
        <div className="row demo-bar">
          {(['white', 'black'] as const).map((p) => (
            <div key={p} className="row">
              <strong>{PACKS[p].name}:</strong>
              <button aria-pressed={pk === p && mode === 'sparring'} onClick={() => pick(p, 'sparring')}>
                Sparring
              </button>
              <button aria-pressed={pk === p && mode === 'boss'} onClick={() => pick(p, 'boss')}>
                Boss
              </button>
              {PACKS[p].traps.map((t) => (
                <button key={t.id} aria-pressed={pk === p && mode === t.id} onClick={() => pick(p, t.id)}>
                  {t.name}
                </button>
              ))}
            </div>
          ))}
        </div>
        {trap ? (
          <TrapRun
            key={`${pk}-${mode}-${run}`}
            trap={trap}
            side={pack.side}
            collected={got.has(`${pack.id}|${trap.id}`)}
            onResult={(r) => {
              push(r);
              if (r.ok) setGot((g) => new Set(g).add(`${pack.id}|${r.trapId}`));
            }}
            onNext={() => {
              const i = pack.traps.indexOf(trap);
              pick(pk, pack.traps[(i + 1) % pack.traps.length].id);
            }}
          />
        ) : (
          <Sparring key={`${pk}-${mode}-${run}`} pack={pack} boss={mode === 'boss'} line={q.get('line') ?? undefined} random={random} onResult={push} />
        )}
        <details className="demo-log">
          <summary>Ergebnisse ({log.length})</summary>
          <pre>{JSON.stringify(log, null, 1)}</pre>
        </details>
      </main>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<Demo />);
