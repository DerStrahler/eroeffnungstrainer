import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BOARDS, PIECE_SETS, boardVars, loadPieces, pieceCss } from '../src/ui/look';

const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

describe('Figurensätze', () => {
  it('jeder Satz im Ordner steht in der Liste und in der Lizenzdatei', () => {
    const dirs = readdirSync('src/assets/pieces').sort();
    expect(PIECE_SETS.map((p) => p.id).sort()).toEqual(dirs);
    const text = readFileSync('public/figuren-lizenzen.txt', 'utf8');
    for (const p of PIECE_SETS) for (const part of [p.id, p.name, p.by]) expect(text).toContain(part);
  });
  it('nur offene Lizenzen, keine „nicht kommerziell“', () => {
    for (const p of PIECE_SETS) expect(p.license).toMatch(/^(GPL [23]\+|CC BY 4\.0|MIT|Apache 2\.0|CC0)$/);
  });
  it.each(PIECE_SETS.map((p) => p.id))('%s hat zwölf Figuren, ohne Skripte und fremde Adressen', async (id) => {
    const set = await loadPieces(id);
    expect(Object.keys(set).sort()).toEqual(['bB', 'bK', 'bN', 'bP', 'bQ', 'bR', 'wB', 'wK', 'wN', 'wP', 'wQ', 'wR']);
    expect(new Set(Object.values(set)).size).toBe(12);
    for (const url of Object.values(set)) {
      const svg = decodeURIComponent(url.slice(url.indexOf(',') + 1));
      expect(svg).toMatch(/^\s*(<\?xml[^>]*>\s*)?<svg/);
      expect(svg).not.toMatch(/<script|<image|<foreignObject|\son\w+=|href="(?!#)/i);
      // würde die url('…') im Stylesheet beenden
      expect(url).not.toMatch(/['\s]/);
    }
    expect(pieceCss(set).split('\n')).toHaveLength(12);
    expect(pieceCss(set)).toContain('piece.knight.black{');
  });
});

describe('Brettfarben', () => {
  it('helle und dunkle Felder unterscheiden sich mindestens so gut wie beim Holzbrett', () => {
    const wood = contrast(BOARDS[0].light, BOARDS[0].dark);
    for (const b of BOARDS) expect(contrast(b.light, b.dark), b.id).toBeGreaterThanOrEqual(wood - 0.01);
  });
  it('Standard und unbekannte Werte setzen nichts, alle anderen Farben für Felder und Rahmen', () => {
    expect(boardVars('holz')).toEqual({});
    expect(boardVars('gibtsnicht' as never)).toEqual({});
    for (const b of BOARDS.slice(1)) expect(Object.keys(boardVars(b.id))).toEqual(expect.arrayContaining(['--b-light', '--b-dark', '--b-frame']));
  });
  it('das Holzbrett in der Liste entspricht dem Stylesheet', () => {
    const css = readFileSync('src/styles.css', 'utf8');
    for (const c of [BOARDS[0].light, BOARDS[0].dark, BOARDS[0].frame]) expect(css).toContain(`, ${c});`);
  });
});
