// Tests für scripts/build-puzzles.mjs mit echten Zeilen aus der Lichess-Rätseldatenbank (tests/fixtures/puzzles-sample.csv)
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import zlib from 'node:zlib';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { Chess } from 'chessops/chess';
import { parseFen } from 'chessops/fen';
import { parseUci } from 'chessops/util';
import {
  columnIndex, formatPuzzleFile, main, matches, packLineTags, parseArgs, readPuzzles, selectPuzzles, splitCsvLine, tagsOfName, validatePuzzle, DEFAULTS,
} from '../scripts/build-puzzles.mjs';

const CSV = 'tests/fixtures/puzzles-sample.csv';
const tmp = mkdtempSync(join(tmpdir(), 'puzzles-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
const readAll = async (path) => {
  const out = [];
  for await (const p of readPuzzles(path)) out.push(p);
  return out;
};
const byId = async () => Object.fromEntries((await readAll(CSV)).map((p) => [p.id, p]));
const opt = (tags) => ({ ...DEFAULTS, tags: new Set(tags) });
const quiet = () => vi.spyOn(console, 'log').mockImplementation(() => {});

describe('CSV der Rätseldatenbank', () => {
  it('zerlegt Zeilen, auch mit Anführungszeichen', () => {
    expect(splitCsvLine('a,b,,c')).toEqual(['a', 'b', '', 'c']);
    expect(splitCsvLine('a,"b,c","d ""e"""')).toEqual(['a', 'b,c', 'd "e"']);
  });

  it('findet Spalten über die Kopfzeile, auch mit zusätzlichen Spalten', () => {
    const idx = columnIndex(readFileSync(CSV, 'utf8').split(/\r?\n/)[0]);
    expect(idx.PuzzleId).toBe(0);
    expect(idx.OpeningTags).toBe(9);
    expect(() => columnIndex('PuzzleId,FEN,Moves')).toThrow(/Rating/);
  });

  it('liest alle Zeilen und erkennt die Seite des Lösers', async () => {
    const all = await readAll(CSV);
    expect(all).toHaveLength(11);
    const p = all.find((x) => x.id === 'EvjSJ');
    // FEN mit Schwarz am Zug: Schwarz spielt den ersten Zug, Weiß löst
    expect(p).toMatchObject({ side: 'white', rating: 1641, popularity: 97, plays: 29449, moves: ['g5g2', 'e1c1', 'c8h3', 'd1g1'] });
    expect(p.tags).toEqual(['Queens_Pawn_Game', 'Queens_Pawn_Game_Accelerated_London_System']);
    expect(p.themes).toContain('castling');
    expect(all.find((x) => x.id === '0000D').tags).toEqual([]);
  });

  it('entpackt .zst beim Lesen', async () => {
    const zst = join(tmp, 'mini.csv.zst');
    writeFileSync(zst, zlib.zstdCompressSync(readFileSync(CSV)));
    expect((await readAll(zst)).map((p) => p.id)).toEqual((await readAll(CSV)).map((p) => p.id));
  });

  it('meldet eine Datei ohne Kopfzeile', async () => {
    const f = join(tmp, 'leer.csv');
    writeFileSync(f, '');
    await expect(readAll(f)).rejects.toThrow(/leer/);
  });
});

describe('Prüfung mit chessops', () => {
  it('akzeptiert alle echten Rätsel', async () => {
    for (const p of await readAll(CSV)) expect(validatePuzzle(p), p.id).toMatchObject({ ok: true, side: p.side });
  });

  it('schreibt Rochaden wie die App als König-auf-Turm, lässt Turmzüge auf g8 aber stehen', async () => {
    const p = await byId();
    expect(validatePuzzle(p.EvjSJ).moves).toEqual(['g5g2', 'e1a1', 'c8h3', 'd1g1']);
    // 3bc3I: e8g8 ist hier ein Turmzug (König steht auf h8), keine Rochade
    expect(validatePuzzle(p['3bc3I']).moves).toEqual(['b1c3', 'g8h8', 'd1h1', 'e8g8', 'g2f1', 'g8g1', 'h1g1', 'h2g1']);
  });

  it('verwirft illegale Züge, ungerade Zugzahl und kaputte FEN', async () => {
    const p = (await byId())['07yWG'];
    expect(validatePuzzle({ ...p, moves: ['d4d5', 'f5g4'] })).toMatchObject({ ok: false, why: expect.stringMatching(/Zug 2/) });
    expect(validatePuzzle({ ...p, moves: ['d4d5'] }).ok).toBe(false);
    expect(validatePuzzle({ ...p, moves: ['d4d5', 'f5g3', 'h1g1'] }).ok).toBe(false);
    expect(validatePuzzle({ ...p, fen: 'kein fen' }).ok).toBe(false);
    expect(validatePuzzle({ ...p, fen: '8/8/8/8/8/8/8/8 w - - 0 1' }).ok).toBe(false);
  });
});

describe('Filter', () => {
  it('nimmt nur passende Tags in den Grenzen für Wertung, Beliebtheit und Versuche', async () => {
    const all = await readAll(CSV);
    const caro = all.filter((p) => matches(p, opt(['Caro-Kann_Defense']))).map((p) => p.id);
    // 05I4m: Beliebtheit 33; 038pP: 37 Versuche; 01yS4: Wertung 2318
    expect(caro.sort()).toEqual(['07yWG', '3bc3I']);
    expect(all.filter((p) => matches(p, opt(['Dutch_Defense_Leningrad_Variation']))).map((p) => p.id)).toEqual(['2RBrT']);
    expect(all.filter((p) => matches(p, opt([]))).length).toBe(0);
  });
});

describe('Auswahl', () => {
  const mk = (id, rating, extra = {}) => ({ id, rating, popularity: 90, plays: 1000, themes: ['fork'], tags: ['T'], side: 'white', game: `https://lichess.org/game/${id.padEnd(8, 'x')}#1`, ...extra });

  it('nimmt zuerst Rätsel mit Löser auf der eigenen Seite', async () => {
    const all = (await readAll(CSV)).filter((p) => matches(p, opt(['Queens_Pawn_Game_Accelerated_London_System', 'Indian_Defense_London_System'])));
    expect(all.map((p) => p.id).sort()).toEqual(['015PN', '0EXTk', 'EvjSJ']);
    // 0EXTk: Löser ist Schwarz, zählt für ein Paket mit Weiß erst zuletzt
    expect(selectPuzzles(all, { side: 'white', max: 2 }).map((p) => p.id).sort()).toEqual(['015PN', 'EvjSJ']);
    expect(selectPuzzles(all, { side: 'black', max: 1 }).map((p) => p.id)).toEqual(['0EXTk']);
    // nur zum Auffüllen kommt die Gegenseite dazu
    expect(selectPuzzles(all, { side: 'white', max: 5 }).map((p) => p.id).sort()).toEqual(['015PN', '0EXTk', 'EvjSJ']);
  });

  it('zieht bevorzugte Varianten vor', () => {
    const c = [mk('a1', 1500, { tags: ['A'], popularity: 100 }), mk('b1', 1500, { tags: ['B'], popularity: 81 })];
    expect(selectPuzzles(c, { side: 'white', max: 1 }).map((p) => p.id)).toEqual(['a1']);
    expect(selectPuzzles(c, { side: 'white', max: 1, prefer: new Set(['B']) }).map((p) => p.id)).toEqual(['b1']);
  });

  it('verteilt über die Wertungsstufen', () => {
    const c = [...Array.from({ length: 30 }, (_, i) => mk(`h${i}`, 1900, { popularity: 99 })), mk('l1', 700), mk('l2', 710), mk('l3', 720)];
    const got = selectPuzzles(c, { side: 'white', max: 6 });
    expect(got.filter((p) => p.rating < 800)).toHaveLength(3);
    expect(got.filter((p) => p.rating >= 1800)).toHaveLength(3);
    expect(got.map((p) => p.rating)).toEqual([...got.map((p) => p.rating)].sort((a, b) => a - b));
  });

  it('wählt Motive abwechselnd statt nur das beste', () => {
    const c = [...Array.from({ length: 10 }, (_, i) => mk(`f${i}`, 1500, { popularity: 99 })), mk('pin', 1500, { popularity: 80, themes: ['pin', 'short'] })];
    expect(selectPuzzles(c, { side: 'white', max: 2 }).map((p) => p.id).sort()).toEqual(['f0', 'pin'].sort());
  });

  it('nimmt höchstens ein Rätsel je Partie', () => {
    const g = 'https://lichess.org/game/SAMEgame/black#30';
    const c = [mk('x1', 1500, { game: g }), mk('x2', 1500, { game: `${g.slice(0, -2)}40` }), mk('x3', 1500)];
    expect(selectPuzzles(c, { side: 'white', max: 3 }).map((p) => p.id).sort()).toEqual(['x1', 'x3']);
  });
});

describe('Varianten und Ausgabe', () => {
  it('bildet Tags aus Eröffnungsnamen wie Lichess', () => {
    expect(tagsOfName('Caro-Kann Defense: Advance Variation, Short Variation')).toEqual(['Caro-Kann_Defense', 'Caro-Kann_Defense_Advance_Variation']);
    expect(tagsOfName("Queen's Pawn Game: Accelerated London System")).toEqual(['Queens_Pawn_Game', 'Queens_Pawn_Game_Accelerated_London_System']);
    expect(tagsOfName('London System, with Bd3')).toEqual(['London_System_with_Bd3', 'London_System_with_Bd3_Other_variations']);
    expect(tagsOfName('Dutch Defense')).toEqual(['Dutch_Defense', 'Dutch_Defense_Other_variations']);
    expect(tagsOfName('Réti Opening: Anglo-Slav Variation')[0]).toBe('Reti_Opening');
  });

  it('erkennt, in welchen Varianten die Linien eines Pakets enden', () => {
    const pack = JSON.parse(readFileSync('tests/fixtures/pack-sample.json', 'utf8'));
    const openings = JSON.parse(readFileSync('src/data/openings.json', 'utf8'));
    const tags = packLineTags(pack, openings);
    expect([...tags.keys()].every((t) => /London_System/.test(t))).toBe(true);
    expect([...tags.values()].flat().sort()).toEqual(['qb6', 'stamm']);
  });

  it('schreibt gültiges JSON mit einem Rätsel je Zeile', () => {
    const text = formatPuzzleFile({ schema: 1, pack: 'x', tags: ['A'] }, [{ id: 'a', moves: ['e2e4', 'e7e5'] }, { id: 'b', moves: [] }]);
    expect(JSON.parse(text)).toEqual({ schema: 1, pack: 'x', tags: ['A'], puzzles: [{ id: 'a', moves: ['e2e4', 'e7e5'] }, { id: 'b', moves: [] }] });
    expect(text.split('\n').filter((l) => l.startsWith('    {'))).toHaveLength(2);
  });

  it('prüft Aufrufparameter', () => {
    expect(parseArgs(['x', '--max', '20', '--tags', 'A,B']).max).toBe(20);
    expect(parseArgs(['x', '--prefer', 'none']).prefer).toEqual([]);
    expect(() => parseArgs(['--max'])).toThrow();
    expect(() => parseArgs(['x', '--side', 'grün'])).toThrow();
    expect(() => parseArgs(['x', '--bla', '1'])).toThrow(/unbekannt/);
    expect(() => parseArgs(['x', '--tags', 'A;B'])).toThrow(/ungültig/);
  });
});

describe('Programm', () => {
  it('erzeugt eine Rätseldatei aus --tags', async () => {
    const log = quiet();
    const code = await main(['caro-kann', '--side', 'black', '--tags', 'Caro-Kann_Defense', '--db', CSV, '--out', tmp, '--packs', join(tmp, 'keine-pakete')]);
    log.mockRestore();
    expect(code).toBe(0);
    const f = JSON.parse(readFileSync(join(tmp, 'caro-kann.json'), 'utf8'));
    expect(f).toMatchObject({ schema: 1, pack: 'caro-kann', side: 'black', tags: ['Caro-Kann_Defense'], license: 'CC0-1.0' });
    expect(f.puzzles.map((p) => p.id).sort()).toEqual(['07yWG', '3bc3I']);
    expect(f.puzzles[0]).toEqual({
      id: '07yWG', fen: 'r4rk1/1p1n1pp1/p3p2p/4Pn2/3PpP1q/8/PP2B1PP/R2Q1RBK w - - 0 18', moves: ['d4d5', 'f5g3'], rating: 889,
      themes: ['mate', 'mateIn1', 'middlegame', 'oneMove', 'pin', 'smotheredMate'], side: 'black', opening: 'Caro-Kann_Defense_Advance_Variation', game: 'https://lichess.org/game/buBUyAsf#35',
    });
  });

  it('nimmt puzzleTags und Seite aus dem Paket und warnt bei unbekannten Tags', async () => {
    const pack = join(tmp, 'mein-london.json');
    writeFileSync(pack, JSON.stringify({ id: 'mein-london', side: 'white', puzzleTags: ['Queens_Pawn_Game_Accelerated_London_System', 'Gibt_Es_Nicht'], lines: [] }));
    const lines = [];
    const log = vi.spyOn(console, 'log').mockImplementation((s) => lines.push(String(s)));
    const code = await main([pack, '--db', CSV, '--out', join(tmp, 'out'), '--tags', 'Caro-Kann_Defense']);
    log.mockRestore();
    expect(code).toBe(0);
    const f = JSON.parse(readFileSync(join(tmp, 'out', 'mein-london.json'), 'utf8'));
    expect(f.side).toBe('white');
    expect(f.puzzles.map((p) => p.id)).toEqual(['EvjSJ', '015PN']);
    expect(f.puzzles[0].moves).toEqual(['g5g2', 'e1a1', 'c8h3', 'd1g1']);
    expect(lines.join('\n')).toContain('Tags ohne ein einziges Rätsel: Gibt_Es_Nicht');
  });

  it('bricht ohne Seite oder Datenbank verständlich ab', async () => {
    await expect(main(['neu', '--tags', 'A', '--db', CSV, '--packs', tmp])).rejects.toThrow(/Seite unbekannt/);
    const log = quiet();
    expect(await main(['neu', '--db', join(tmp, 'fehlt.csv.zst')])).toBe(1);
    log.mockRestore();
  });
});

describe('Erzeugte Rätseldateien in src/data/puzzles', () => {
  const dir = 'src/data/puzzles';
  const files = readdirSync(dir).filter((f) => f.endsWith('.json'));
  it('gibt es', () => expect(files.length).toBeGreaterThan(0));
  for (const name of files) {
    it(`${name}: gültig, klein, legal, Löser auf der Seite des Pakets`, () => {
      const f = JSON.parse(readFileSync(join(dir, name), 'utf8'));
      expect(f.pack).toBe(name.replace(/\.json$/, ''));
      expect(f.license).toBe('CC0-1.0');
      expect(statSync(join(dir, name)).size).toBeLessThan(60 * 1024);
      expect(new Set(f.puzzles.map((p) => p.id)).size).toBe(f.puzzles.length);
      for (const p of f.puzzles) {
        expect(validatePuzzle(p), p.id).toMatchObject({ ok: true, side: p.side, moves: p.moves });
        expect(p.side, p.id).toBe(f.side);
        expect(p.rating).toBeGreaterThanOrEqual(f.filter.rating[0]);
        expect(p.rating).toBeLessThanOrEqual(f.filter.rating[1]);
        expect(f.tags.some((t) => p.opening === t || p.opening.startsWith(`${t}_`)), p.id).toBe(true);
        if (p.themes.includes('mateIn1') || p.themes.includes('mateIn2')) {
          const pos = Chess.fromSetup(parseFen(p.fen).unwrap()).unwrap();
          for (const u of p.moves) pos.play(parseUci(u));
          expect(pos.isCheckmate(), `${p.id} endet nicht mit Matt`).toBe(true);
        }
      }
    });
  }
});
