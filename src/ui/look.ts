// Aussehen der Bretter: Figurensätze und Brettfarben.
// Die Figuren liegen als SVG-Dateien unter src/assets/pieces (nur Sätze mit offener Lizenz, siehe public/figuren-lizenzen.txt).
// Jeder Satz ist ein eigenes Paket und wird erst geladen, wenn er gebraucht wird.
import { useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import type { BoardId, PieceSetId } from '../lib/types';

export interface PieceSet {
  id: PieceSetId;
  name: string;
  by: string;
  license: string;
}

/** Der erste Satz ist der Standard; er kommt fest aus dem Stylesheet der Brettbibliothek */
export const PIECE_SETS: PieceSet[] = [
  { id: 'cburnett', name: 'Cburnett', by: 'Colin M. L. Burnett', license: 'GPL 2+' },
  { id: 'merida', name: 'Merida', by: 'Armando Hernandez Marroquin', license: 'GPL 2+' },
];

export interface BoardLook {
  id: BoardId;
  name: string;
  light: string;
  dark: string;
  frame: string;
  /** Farbe für den letzten Zug, wo das Gelbgrün des Holzbretts untergeht */
  last?: string;
  /** Deckkraft der Pfeile, wo sie dieselbe Farbe wie die Felder haben */
  arrows?: number;
}

/** Das erste Brett ist der Standard; seine Farben stehen in styles.css */
export const BOARDS: BoardLook[] = [
  { id: 'holz', name: 'Holz', light: '#f0d9b5', dark: '#b58863', frame: '#8a5f3c' },
  { id: 'nussbaum', name: 'Nussbaum', light: '#e3c8a0', dark: '#9c6b4b', frame: '#5b3825' },
  { id: 'wald', name: 'Wald', light: '#eef0da', dark: '#7c9c62', frame: '#4f6b3c', last: 'rgb(255 205 0 / 0.5)', arrows: 0.9 },
  { id: 'meer', name: 'Meer', light: '#e6edf3', dark: '#7f9db9', frame: '#4b6a87', arrows: 0.9 },
  { id: 'stein', name: 'Stein', light: '#e8e5df', dark: '#959086', frame: '#6c675e' },
  { id: 'flieder', name: 'Flieder', light: '#f1e9f4', dark: '#a48fb8', frame: '#6f5a85' },
];

export type Pieces = Record<string, string>;
const ROLES = { P: 'pawn', N: 'knight', B: 'bishop', R: 'rook', Q: 'queen', K: 'king' } as const;
const FILES = import.meta.glob<Record<string, string>>('../assets/pieces/*/index.ts', { import: 'default' });
const loaded = new Map<string, Promise<Pieces>>();

/** Alle zwölf Figuren eines Satzes als data-Adressen, Schlüssel wie wK oder bN */
export function loadPieces(id: PieceSetId): Promise<Pieces> {
  let p = loaded.get(id);
  if (!p) {
    p = FILES[`../assets/pieces/${id}/index.ts`]().then((raw) =>
      Object.fromEntries(Object.entries(raw).map(([f, svg]) => [f.slice(2, 4), `data:image/svg+xml,${encodeURIComponent(svg).replace(/'/g, '%27')}`])),
    );
    // Nach einem Fehlschlag (offline, alte Seite nach einem Update) beim nächsten Mal neu versuchen
    p.catch(() => loaded.delete(id));
    loaded.set(id, p);
  }
  return p;
}

export const pieceCss = (set: Pieces): string =>
  Object.entries(set)
    .map(([k, url]) => `html .cg-wrap piece.${ROLES[k[1] as keyof typeof ROLES]}.${k[0] === 'w' ? 'white' : 'black'}{background-image:url('${url}')}`)
    .join('\n');

/** Farben eines Bretts; im dunklen Design etwas gedämpft, wie beim Holzbrett (light-dark folgt dem color-scheme der Seite) */
export function tones(b: BoardLook): { light: string; dark: string; frame: string } {
  const tone = (c: string, keep: number) => `light-dark(${c}, color-mix(in srgb, ${c} ${keep}%, #1d1611))`;
  return { light: tone(b.light, 90), dark: tone(b.dark, 87), frame: tone(b.frame, 65) };
}

/** CSS-Variablen für die Seite; der Standard braucht keine */
export function boardVars(id: BoardId): Record<string, string> {
  const b = BOARDS.find((x) => x.id === id);
  if (!b || b === BOARDS[0]) return {};
  const t = tones(b);
  return { '--b-light': t.light, '--b-dark': t.dark, '--b-frame': t.frame, ...(b.last && { '--sq-last': b.last }), ...(b.arrows && { '--arrows': String(b.arrows) }) };
}
const VARS = ['--b-light', '--b-dark', '--b-frame', '--sq-last', '--arrows'];

/** Setzt Figuren und Brettfarben für die ganze App. Liefert false, bis der gewählte Satz beim Start geladen ist. */
export function useLook(): boolean {
  const pieces = useStore((s) => s.settings.pieces);
  const board = useStore((s) => s.settings.board);
  const [ready, setReady] = useState(pieces === PIECE_SETS[0].id);
  useEffect(() => {
    let live = true;
    const id = 'figuren';
    const old = document.getElementById(id);
    if (pieces === PIECE_SETS[0].id || !PIECE_SETS.some((p) => p.id === pieces)) {
      old?.remove();
      setReady(true);
      return;
    }
    loadPieces(pieces)
      .then((set) => {
        if (!live) return;
        const el = document.getElementById(id) ?? document.head.appendChild(Object.assign(document.createElement('style'), { id }));
        el.textContent = pieceCss(set);
      })
      .catch(() => {
        // Dann bleiben die bisherigen Figuren stehen
      })
      .finally(() => live && setReady(true));
    return () => {
      live = false;
    };
  }, [pieces]);
  useEffect(() => {
    const v = boardVars(board);
    for (const k of VARS) {
      if (v[k]) document.documentElement.style.setProperty(k, v[k]);
      else document.documentElement.style.removeProperty(k);
    }
  }, [board]);
  return ready;
}
