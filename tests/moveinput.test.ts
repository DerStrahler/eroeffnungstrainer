import { describe, expect, it } from 'vitest';
import { START, after, parseMoveInput } from '../src/lib/chess';

const play = (...uci: string[]) => uci.reduce((e, u) => after(e, u)!.epd, START);

describe('Zug eintippen', () => {
  it('versteht deutsche, englische und Feldschreibweise', () => {
    for (const t of ['Sf3', 'Nf3', 'nf3', 'g1f3', 'g1-f3', '♘f3', ' Sf3+ ']) expect(parseMoveInput(START, t), t).toBe('g1f3');
    for (const t of ['e4', 'e2e4', 'E2E4']) expect(parseMoveInput(START, t), t).toBe('e2e4');
    // b4 ist ein Bauernzug, kein Läufer
    expect(parseMoveInput(START, 'b4')).toBe('b2b4');
  });
  it('kennt Läufer, Dame, Turm und Rochade auf Deutsch', () => {
    const p = play('e2e4', 'e7e5', 'g1f3', 'b8c6');
    expect(parseMoveInput(p, 'Lc4')).toBe('f1c4');
    expect(parseMoveInput(p, 'Bb5')).toBe('f1b5');
    const castle = play('e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6');
    for (const t of ['0-0', 'O-O', 'o-o', '00']) expect(parseMoveInput(castle, t), t).toBe('e1h1');
    expect(parseMoveInput(castle, 'Ke2')).toBe('e1e2');
    expect(parseMoveInput(castle, 'De2')).toBe('d1e2');
    expect(parseMoveInput(castle, 'Th1')).toBeNull();
  });
  it('wandelt um mit deutschen und englischen Buchstaben', () => {
    const fen = '8/4P3/8/8/8/8/k7/4K3 w - -';
    for (const t of ['e8D', 'e8=D', 'e8Q', 'e8=Q', 'e7e8q', 'e7e8d']) expect(parseMoveInput(fen, t), t).toBe('e7e8q');
    for (const t of ['e8S', 'e8=N', 'e7e8n']) expect(parseMoveInput(fen, t), t).toBe('e7e8n');
  });
  it('lehnt Unsinn und unerlaubte Züge ab', () => {
    for (const t of ['', '   ', 'e5', 'Sf6', 'xyz', 'e2e5', 'Ke2']) expect(parseMoveInput(START, t), t).toBeNull();
  });
});

describe('Züge in Namen', async () => {
  const { markMoves } = await import('../src/lib/chess');
  const { plain } = await import('../src/lib/repertoire');
  it('markiert Figurenzüge ohne Backticks', () => {
    expect(markMoves('Hauptvariante: ...Nf6, ...e6 und ...c5')).toBe('Hauptvariante: `...Nf6`, ...e6 und ...c5');
    expect(markMoves('2.Nf3: Abtausch, Hauptweg mit 5.Nc3')).toBe('`2.Nf3`: Abtausch, Hauptweg mit `5.Nc3`');
    expect(markMoves('Hauptvariante: 2.c4 mit 7...Qe8')).toBe('Hauptvariante: 2.c4 mit `7...Qe8`');
    expect(markMoves('Jobava (Bf4 und Nc3), kurz O-O')).toBe('Jobava (`Bf4` und `Nc3`), kurz `O-O`');
  });
  it('lässt markierte Züge und gewöhnliche Wörter in Ruhe', () => {
    expect(markMoves('Gift auf b2: `...Qxb2` und `Nxd5`')).toBe('Gift auf b2: `...Qxb2` und `Nxd5`');
    expect(markMoves('Najdorf mit Be3, Englischer Angriff')).toBe('Najdorf mit `Be3`, Englischer Angriff');
    expect(markMoves('Bauern, Bc, Nebenvariante, BBC4, aNf3')).toBe('Bauern, Bc, Nebenvariante, BBC4, aNf3');
  });
  it('reiner Text ohne Backticks mit Figurensymbolen', () => {
    expect(plain('Gift auf b2: `...Qxb2` und `Nxd5`')).toBe('Gift auf b2: ...♕xb2 und ♘xd5');
    expect(plain('2.Nf3: Abtausch')).toBe('2.♘f3: Abtausch');
  });
});
