// Auswahl von Figurensatz und Brettfarbe mit Vorschau. Echte Radioknöpfe: Pfeiltasten und Vorleseprogramme funktionieren von selbst.
import './look.css';
import { useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import type { PieceSetId } from '../lib/types';
import { BOARDS, PIECE_SETS, loadPieces, tones, type BoardLook, type Pieces } from './look';

const TOP = ['bK', 'bQ', 'bN', 'bP'];
const BOTTOM = ['wK', 'wQ', 'wN', 'wP'];

/** Acht Felder in zwei Reihen, ohne board in den Farben der Seite */
function Mini({ set, keys, board }: { set?: Pieces; keys: (string | null)[]; board?: BoardLook }) {
  const t = board && tones(board);
  return (
    <span className="look-mini" aria-hidden="true" style={t && { borderColor: t.frame }}>
      {keys.map((k, i) => {
        const dark = (i + Math.floor(i / 4)) % 2 === 1;
        return <span key={i} className={dark ? 'dark' : undefined} style={{ ...(t && { backgroundColor: dark ? t.dark : t.light }), ...(k && set && { backgroundImage: `url("${set[k]}")` }) }} />;
      })}
    </span>
  );
}

export function LookPicker() {
  const { pieces, board } = useStore((s) => s.settings);
  const set = useStore((s) => s.set);
  const [sets, setSets] = useState<Partial<Record<PieceSetId, Pieces>>>({});
  useEffect(() => {
    let live = true;
    for (const p of PIECE_SETS)
      loadPieces(p.id)
        .then((x) => live && setSets((s) => ({ ...s, [p.id]: x })))
        .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return (
    <>
      <fieldset className="look">
        <legend>Figuren</legend>
        {PIECE_SETS.map((p) => (
          <label key={p.id} className="look-card">
            <input type="radio" name="figuren" checked={pieces === p.id} onChange={() => set({ pieces: p.id })} />
            <Mini set={sets[p.id]} keys={[...TOP, ...BOTTOM]} />
            <span className="look-name">{p.name}</span>
          </label>
        ))}
      </fieldset>
      <fieldset className="look">
        <legend>Brettfarbe</legend>
        {BOARDS.map((b) => (
          <label key={b.id} className="look-card">
            <input type="radio" name="brettfarbe" checked={board === b.id} onChange={() => set({ board: b.id })} />
            <Mini board={b} set={sets[pieces]} keys={[null, 'bQ', null, 'bN', 'wN', null, 'wQ', null]} />
            <span className="look-name">{b.name}</span>
          </label>
        ))}
      </fieldset>
    </>
  );
}
