import { describe, expect, it } from 'vitest';
import { GUIDES } from '../src/lib/guides';
import type { Pack, PackLine } from '../src/lib/pack';
import { guidePack, migrateIds, moveBranches, supersede } from '../src/lib/repertoire';

const line = (id: string, sans: string, parent: string | null = null): PackLine =>
  ({ id, name: id, sans: sans.split(' '), parent, priority: 'wichtig', notes: [], plan: '' }) as unknown as PackLine;
const basis = GUIDES.map(guidePack);
const curated = (id: string, side: Pack['side'], nameEn: string, lines: PackLine[] = []): Pack => ({ ...basis[0], id, side, nameEn, origin: 'kuratiert', lines });

describe('Ausgearbeitete Pakete ersetzen Grundkurse', () => {
  it('ersetzt nur bei gleicher Seite und Familie', () => {
    const { basis: keep, replaced } = supersede([curated('london', 'white', 'London System'), curated('caro-kann', 'black', 'Caro-Kann Defense: Advance Variation')], basis);
    expect(replaced.get('basis-london')).toBe('london');
    expect(replaced.get('basis-caro-kann')).toBe('caro-kann');
    expect(keep.some((p) => p.id === 'basis-london' || p.id === 'basis-caro-kann')).toBe(false);
    // „Gegen das London-System“ ist ein Schwarz-Kurs und bleibt
    expect(keep.some((p) => p.id === 'basis-anti-london')).toBe(true);
    expect(keep.length).toBe(basis.length - 2);
    // Ein Weiß-Paket mit schwarzer Familie ersetzt nichts
    expect(supersede([curated('x', 'white', 'Caro-Kann Defense')], basis).replaced.size).toBe(0);
  });

  it('stellt das Repertoire um, Reihenfolge bleibt, doppelte fallen weg', () => {
    const r = new Map([['basis-london', 'london']]);
    expect(migrateIds(['basis-london', 'basis-dutch'], r)).toEqual(['london', 'basis-dutch']);
    expect(migrateIds(['london', 'basis-london'], r)).toEqual(['london']);
    expect(migrateIds([], r)).toEqual([]);
  });

  it('hängt eigene Äste an die passendste Variante und lässt Enthaltenes weg', () => {
    const target = [line('main', 'd4 d5 Bf4 Nf6 e3 e6'), line('c5', 'd4 d5 Bf4 c5 e3 Nc6', 'main')];
    const moved = moveBranches(
      [line('echo-7-a', 'd4 d5 Bf4 c5 e3 Nc6 c3 Qb6', 'klassisch'), line('echo-3-b', 'd4 d5 Bf4'), line('echo-5-c', 'd4 g6 Bf4 Bg7', 'weg')],
      target,
    );
    expect(moved.map((l) => [l.id, l.parent])).toEqual([
      ['echo-7-a', 'c5'],
      ['echo-5-c', 'main'],
    ]);
  });
});
