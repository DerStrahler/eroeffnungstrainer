import { describe, expect, it } from 'vitest';
import {
  LEAF_STACK,
  bezierPoint,
  bezierTangent,
  branchCurve,
  branchSummary,
  dueText,
  hashString,
  layoutTree,
  leafCenter,
  progressText,
  sanitize,
  seeded,
  treeSummary,
  type BranchGeo,
  type LayoutOptions,
  type TreeLayout,
} from '../src/lib/treeLayout';
import { STAGES, type Branch, type Stage, type TreeModel } from '../src/lib/growth';
import type { Priority } from '../src/lib/pack';

/* ---------- Testbäume ---------- */

// dieselben Größen wie in GrowthTree (VIEW)
const LARGE: LayoutOptions = { width: 600, height: 400, minLeaf: 7, minOrn: 5 };
const SMALL: LayoutOptions = { width: 320, height: 240, minLeaf: 5.5, minOrn: 3.8 };
const SIZES = [
  ['groß', LARGE],
  ['klein', SMALL],
] as const;

function branch(id: string, parent: string | null, fork: number, plies: number, r: () => number, priority?: Priority): Branch {
  const x = r();
  const stage: Stage = x < 0.25 ? 'knospe' : x < 0.5 ? 'lernend' : x < 0.7 ? 'bronze' : x < 0.87 ? 'silber' : 'gold';
  return {
    id,
    parent,
    name: `Variante ${id}`,
    priority: priority ?? ((1 + Math.floor(r() * 3)) as Priority),
    plies,
    fork,
    stage,
    progress: Math.round(r() * 100) / 100,
    due: r() < 0.2 ? 1 + Math.floor(r() * 5) : 0,
    size: 2 + Math.floor(r() * 10),
  };
}

/** Repertoire wie im echten Leben: mehrere Hauptvarianten am Stamm, keine trägt mehr als etwa ein Viertel der Äste */
function repertoire(n: number, seed = 1): TreeModel {
  const r = seeded(hashString(`repertoire:${n}:${seed}`));
  const out: Branch[] = [{ ...branch('stamm', null, 0, 22, r, 1), stage: 'silber' }];
  if (n <= 1) return { packId: `rep${n}`, name: `Repertoire ${n}`, branches: out.slice(0, n) };
  const mains = Math.min(n - 1, Math.max(2, Math.round(Math.sqrt(n) * 1.3)));
  const groups: Branch[][] = [];
  for (let i = 1; i < n; i++) {
    let parent: Branch;
    if (i <= mains) parent = out[0];
    else {
      const g = [...groups].sort((a, b) => a.length - b.length)[Math.floor(r() * Math.min(3, groups.length))];
      parent = g[Math.floor(Math.pow(r(), 1.3) * g.length)];
    }
    const fork = Math.min(parent.plies - 1, parent.fork + 1 + Math.floor(r() * Math.max(1, parent.plies - parent.fork - 2)));
    const b = branch(`v${i}`, parent.id, fork, fork + 4 + Math.floor(r() * 12), r);
    out.push(b);
    if (i <= mains) groups.push([b]);
    else groups.find((g) => g.includes(parent))!.push(b);
  }
  return { packId: `rep${n}`, name: `Repertoire ${n}`, branches: out };
}

/** einseitig: neue Äste wachsen bevorzugt an frühen Ästen, eine Hauptvariante trägt den Großteil */
function lopsided(n: number, seed = 3): TreeModel {
  const r = seeded(hashString(`schief:${n}:${seed}`));
  const out: Branch[] = [branch('stamm', null, 0, 22, r, 1)];
  for (let i = 1; i < n; i++) {
    const parent = out[Math.floor(Math.pow(r(), 1.6) * out.length)];
    const fork = Math.min(parent.plies - 1, parent.fork + 1 + Math.floor(r() * Math.max(1, parent.plies - parent.fork - 2)));
    out.push(branch(`v${i}`, parent.id, fork, fork + 4 + Math.floor(r() * 12), r));
  }
  return { packId: `schief${n}`, name: `Schief ${n}`, branches: out };
}

function chain(n: number): TreeModel {
  const r = seeded(7);
  return {
    packId: 'kette',
    name: 'Kette',
    branches: Array.from({ length: n }, (_, i) => branch(`c${i}`, i ? `c${i - 1}` : null, i * 2, i * 2 + 6, r)),
  };
}

// strikt: hier dürfen sich Astenden nicht berühren. Die 60er-Kette ist ein Belastungstest (kein echtes Repertoire):
// sie muss gültig, erreichbar und in der viewBox sein, ihre Zierden dürfen sich aber berühren.
const MODELS: [string, TreeModel, boolean][] = [
  ...[3, 15, 40, 80].map((n): [string, TreeModel, boolean] => [`${n} Äste`, repertoire(n), true]),
  ['80 Äste, einseitig', lopsided(80), true],
  ['Kette mit 12 Gliedern', chain(12), true],
  ['Kette mit 60 Gliedern', chain(60), false],
];

/* ---------- Hilfen ---------- */

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

/** Anteil der Äste, die an der größten Hauptvariante hängen */
function largestShare(m: TreeModel): number {
  const byId = new Map(m.branches.map((b) => [b.id, b]));
  const root = m.branches.find((b) => b.parent === null)!;
  const count = new Map<string, number>();
  for (const b of m.branches) {
    let cur = b;
    while (cur.parent && cur.parent !== root.id) cur = byId.get(cur.parent)!;
    if (cur.id !== root.id) count.set(cur.id, (count.get(cur.id) ?? 0) + 1);
  }
  return Math.max(...count.values()) / m.branches.length;
}

/** alle Zahlen im Ergebnis (rekursiv) */
function numbers(v: unknown, out: number[] = []): number[] {
  if (typeof v === 'number') out.push(v);
  else if (Array.isArray(v)) for (const x of v) numbers(x, out);
  else if (v && typeof v === 'object') for (const x of Object.values(v)) numbers(x, out);
  return out;
}
function strings(v: unknown, out: string[] = []): string[] {
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) for (const x of v) strings(x, out);
  else if (v && typeof v === 'object') for (const x of Object.values(v)) strings(x, out);
  return out;
}

/** Seite eines Astes gegenüber dem Verlauf des Elternasts am Abzweig (−1, 0 = fast parallel, 1) */
function sideOf(L: TreeLayout, g: BranchGeo): number {
  if (!g.parent) return 0;
  const t = bezierTangent(branchCurve(L.index[g.parent]), g.forkT);
  const d = (((Math.atan2(g.tip.x - g.start.x, -(g.tip.y - g.start.y)) - Math.atan2(t.x, -t.y)) * 180) / Math.PI + 540) % 360 - 180;
  return Math.abs(d) < 3 ? 0 : Math.sign(d);
}

/** Spitze in Rohmaßen relativ zum Stammfuß, unabhängig vom Maßstab */
const rel = (L: TreeLayout, g: BranchGeo) => ({ x: (g.tip.x - L.trunk.base.x) / L.scale, y: (g.tip.y - L.trunk.base.y) / L.scale });

/* ---------- Tests ---------- */

describe('Testbäume', () => {
  it('das ausgewogene Repertoire hat keine Hauptvariante mit mehr als einem Viertel der Äste, das einseitige schon', () => {
    for (const n of [40, 80]) expect(largestShare(repertoire(n))).toBeLessThanOrEqual(0.25);
    expect(largestShare(repertoire(15))).toBeLessThanOrEqual(4 / 15);
    expect(largestShare(lopsided(80))).toBeGreaterThan(0.4);
  });
});

describe('layoutTree', () => {
  it('ist deterministisch und unabhängig von der Reihenfolge der Eingabe', () => {
    for (const [, m] of MODELS) {
      const a = layoutTree(m, LARGE);
      expect(layoutTree(m, LARGE)).toEqual(a);
      const r = seeded(99);
      const shuffled = { ...m, branches: [...m.branches].sort(() => r() - 0.5) };
      expect(layoutTree(shuffled, LARGE)).toEqual(a);
    }
  });

  it('nutzt die id als Saat: anderer Name, gleiche Form; andere ids, andere Form', () => {
    const m = repertoire(15);
    const a = layoutTree(m, LARGE);
    const renamed = layoutTree({ ...m, branches: m.branches.map((b) => ({ ...b, name: b.name + ' (neu)' })) }, LARGE);
    expect(renamed.branches.map((g) => g.line)).toEqual(a.branches.map((g) => g.line));
    const reIded = layoutTree({ ...m, branches: m.branches.map((b) => ({ ...b, id: 'x' + b.id, parent: b.parent && 'x' + b.parent })) }, LARGE);
    expect(reIded.branches.map((g) => g.line)).not.toEqual(a.branches.map((g) => g.line));
  });

  for (const [label, m, strict] of MODELS)
    for (const [sz, opts] of SIZES)
      describe(`${label}, ${sz}`, () => {
        const L = layoutTree(m, opts);

        it('enthält nur endliche Zahlen und keine NaN in Pfaden', () => {
          expect(numbers(L).every(Number.isFinite)).toBe(true);
          for (const s of strings(L)) expect(s).not.toMatch(/NaN|Infinity|undefined/);
        });

        it('liegt vollständig in der viewBox (eigene Nachrechnung, nicht nur bounds)', () => {
          const W = opts.width!,
            H = opts.height!;
          const inside = (x: number, y: number, pad = 0) => x - pad >= -0.5 && x + pad <= W + 0.5 && y - pad >= -0.5 && y + pad <= H + 0.5;
          expect(L.bounds.minX).toBeGreaterThanOrEqual(-0.5);
          expect(L.bounds.minY).toBeGreaterThanOrEqual(-0.5);
          expect(L.bounds.maxX).toBeLessThanOrEqual(W + 0.5);
          expect(L.bounds.maxY).toBeLessThanOrEqual(H + 0.5);
          for (const g of L.branches) {
            const c = branchCurve(g);
            for (let i = 0; i <= 16; i++) {
              const p = bezierPoint(c, i / 16);
              expect(inside(p.x, p.y, g.w0 / 2), `${g.id} Rinde`).toBe(true);
            }
            for (const l of g.leaves) expect(inside(l.x, l.y, l.len), `${g.id} Blatt`).toBe(true);
            expect(inside(g.tip.x, g.tip.y, g.orn * 1.5), `${g.id} Zierde`).toBe(true);
          }
        });

        it('jeder Ast ist vom Stamm aus erreichbar, Kinder beginnen auf ihrem Elternast', () => {
          expect(L.branches.length).toBe(sanitize(m).length);
          const seen = new Set<string>();
          for (const g of L.branches) {
            if (g.parent === null) {
              expect(L.roots).toContain(g.id);
              expect(dist(g.start, L.trunk.top), `${g.id} sitzt auf dem Stamm`).toBeLessThanOrEqual(L.trunk.w1);
            } else {
              // Vorordnung: der Elternast ist schon da
              expect(seen.has(g.parent), `${g.id} nach ${g.parent}`).toBe(true);
              const at = bezierPoint(branchCurve(L.index[g.parent]), g.forkT);
              expect(dist(at, g.start), `${g.id} auf ${g.parent}`).toBeLessThan(0.05);
              expect(L.index[g.parent].children).toContain(g.id);
            }
            seen.add(g.id);
          }
        });

        it.runIf(strict)('Astenden (Knospe, Blüte, Frucht) überlappen sich nicht', () => {
          const B = L.branches;
          for (let i = 0; i < B.length; i++)
            for (let j = i + 1; j < B.length; j++)
              expect(dist(B[i].tip, B[j].tip), `${B[i].id} / ${B[j].id}`).toBeGreaterThanOrEqual(B[i].orn + B[j].orn);
        });

        it('kein Blatt liegt deckungsgleich auf einem Blatt eines anderen Astes', () => {
          const leaves = L.branches.flatMap((g) => g.leaves.map((l) => ({ id: g.id, c: leafCenter(l, l.rot), len: l.len })));
          for (let i = 0; i < leaves.length; i++)
            for (let j = i + 1; j < leaves.length; j++) {
              const a = leaves[i],
                b = leaves[j];
              if (a.id !== b.id) expect(dist(a.c, b.c), `${a.id} / ${b.id}`).toBeGreaterThanOrEqual(LEAF_STACK * Math.min(a.len, b.len));
            }
        });

        it('Blätter haben eine lückenlose Reihenfolge, jeder Ast hat Laub', () => {
          for (const g of L.branches) {
            expect(g.leaves.map((l) => l.rank)).toEqual(g.leaves.map((_, i) => i));
            expect(g.leaves.length).toBeGreaterThanOrEqual(2);
          }
        });

        it('Geschwister fächern sich auf: verschiedene Richtungen, auf beiden Seiten verteilt', () => {
          for (const g of L.branches) {
            const kids = g.children.map((id) => L.index[id]);
            for (let i = 0; i < kids.length; i++)
              for (let j = i + 1; j < kids.length; j++) expect(Math.abs(kids[i].angle - kids[j].angle) + dist(kids[i].tip, kids[j].tip)).toBeGreaterThan(1);
          }
          if (strict && L.branches.length >= 15) {
            // ausgewogen genug: auf jeder Seite des Stamms liegen Astenden
            const mid = L.trunk.top.x;
            const left = L.branches.filter((g) => g.tip.x < mid - 5).length;
            const right = L.branches.filter((g) => g.tip.x > mid + 5).length;
            expect(Math.min(left, right)).toBeGreaterThanOrEqual(Math.floor(L.branches.length * 0.15));
          }
        });
      });

  describe('bleibt stabil, wenn ein Ast dazukommt', () => {
    // Für jeden vorhandenen Ast wird ein neuer Seitenast angehängt und die alten Spitzen verglichen
    // (in Rohmaßen relativ zum Stammfuß, damit das Mitwachsen des ganzen Baums nicht zählt)
    // Schwellen in Rohmaßen (UNIT = 60 ist etwa eine Astlänge): mittlere Bewegung je Hinzufügen, 75-%-Quantil,
    // Median über alle Hinzufügungen. Kleine Bäume machen dem Neuen sichtbar Platz, große kaum.
    const cases: [string, TreeModel, number, number, number, number][] = [
      ['3 Äste', repertoire(3), 1, 45, 70, 25],
      ['15 Äste', repertoire(15), 1, 20, 25, 10],
      ['40 Äste', repertoire(40), 2, 10, 10, 5],
      ['80 Äste', repertoire(80), 4, 10, 10, 5],
      ['80 Äste, einseitig', lopsided(80), 4, 15, 20, 5],
    ];
    for (const [label, m, step, maxMean, maxP75, maxMedian] of cases)
      it(label, () => {
        const L = layoutTree(m, LARGE);
        const means: number[] = [];
        for (let k = 0; k < m.branches.length; k += step) {
          const p = m.branches[k];
          const neu: Branch = { ...p, id: `neu-${p.id}`, parent: p.id, fork: Math.min(p.plies - 1, p.fork + 2), plies: p.plies + 5, stage: 'knospe', progress: 0, due: 0 };
          const L2 = layoutTree({ ...m, branches: [...m.branches, neu] }, LARGE);
          expect(L2.index[neu.id], 'neuer Ast ist da').toBeTruthy();
          const moves = L.branches.map((g) => dist(rel(L, g), rel(L2, L2.index[g.id]))).sort((a, b) => a - b);
          const mean = moves.reduce((s, x) => s + x, 0) / moves.length;
          means.push(mean);
          expect(mean, `${p.id}: mittlere Bewegung`).toBeLessThan(maxMean);
          expect(moves[Math.floor(moves.length * 0.75)], `${p.id}: 75 %`).toBeLessThan(maxP75);
          // kein alter Ast wechselt die Seite (Ausnahme: ein bisher einziges Kind bekommt ein Geschwister)
          const onlyChild = L.index[p.id].children.length === 1 ? L.index[p.id].children[0] : null;
          for (const g of L.branches) {
            if (g.id === onlyChild) continue;
            const a = sideOf(L, g),
              b = sideOf(L2, L2.index[g.id]);
            if (a && b) expect(b, `${p.id}: ${g.id} wechselt die Seite`).toBe(a);
          }
        }
        means.sort((a, b) => a - b);
        expect(means[Math.floor(means.length / 2)], 'Median der mittleren Bewegung').toBeLessThan(maxMedian);
      });

    it('ein neuer Hauptast am Stamm verschiebt die anderen Hauptäste nur stetig', () => {
      const m = repertoire(40);
      const L = layoutTree(m, LARGE);
      const neu: Branch = { ...m.branches[1], id: 'neu-haupt', parent: 'stamm', fork: 3, plies: 12, stage: 'knospe' };
      const L2 = layoutTree({ ...m, branches: [...m.branches, neu] }, LARGE);
      for (const id of L.index['stamm'].children) {
        expect(sideOf(L2, L2.index[id])).toBe(sideOf(L, L.index[id]));
        expect(dist(rel(L, L.index[id]), rel(L2, L2.index[id]))).toBeLessThan(30);
      }
    });
  });

  it('leeres Modell: nur Stamm, alles endlich', () => {
    for (const m of [{ packId: 'leer', name: 'Leer', branches: [] }, {} as TreeModel, null as unknown as TreeModel])
      for (const [, opts] of SIZES) {
        const L = layoutTree(m, opts);
        expect(L.branches).toEqual([]);
        expect(L.roots).toEqual([]);
        expect(numbers(L).every(Number.isFinite)).toBe(true);
        expect(L.trunk.bark).not.toMatch(/NaN/);
      }
    expect(treeSummary({ packId: 'leer', name: 'Leer', branches: [] })).toBe('Wachstumsbaum Leer: noch keine Varianten');
  });

  it('ein einzelner Ast sitzt auf dem Stamm und passt in beide Größen', () => {
    const m = repertoire(1);
    for (const [, opts] of SIZES) {
      const L = layoutTree(m, opts);
      expect(L.branches).toHaveLength(1);
      expect(L.roots).toEqual(['stamm']);
      const g = L.branches[0];
      expect(dist(g.start, L.trunk.top)).toBeLessThanOrEqual(L.trunk.w1);
      expect(g.tip.y).toBeLessThan(g.start.y);
      expect(L.bounds.maxX).toBeLessThanOrEqual(opts.width!);
    }
  });

  it('säubert kaputte Eingaben: doppelte ids, Kreise, fehlende Eltern, unsinnige Zahlen', () => {
    const bad = [
      { id: 'a', parent: 'b', name: 'A', priority: 1, plies: 10, fork: 0, stage: 'gold', progress: 2, due: -3, size: 1 },
      { id: 'b', parent: 'a', name: '', priority: 7, plies: NaN, fork: 99, stage: 'platin', progress: NaN, due: 2.6, size: Infinity },
      { id: 'a', parent: null, name: 'doppelt', priority: 1, plies: 5, fork: 0, stage: 'knospe', progress: 0, due: 0, size: 0 },
      { id: 'c', parent: 'gibtsnicht', name: 'C', priority: 2, plies: 8, fork: 2, stage: 'bronze', progress: 0.5, due: 0, size: 3 },
      { id: 'd', parent: 'd', name: 'D', priority: 3, plies: 8, fork: 2, stage: 'silber', progress: 0.5, due: 0, size: 3 },
      null,
    ] as unknown as Branch[];
    const list = sanitize({ packId: 'x', name: 'X', branches: bad });
    expect(list.map((b) => b.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(list.find((b) => b.id === 'a')).toMatchObject({ name: 'A', progress: 1, due: 0 });
    expect(list.find((b) => b.id === 'b')).toMatchObject({ name: 'b', priority: 2, plies: 1, fork: 1, stage: 'knospe', progress: 0, due: 3, size: 0 });
    expect(list.find((b) => b.id === 'c')!.parent).toBeNull();
    expect(list.find((b) => b.id === 'd')!.parent).toBeNull();
    // der Kreis a ↔ b ist aufgelöst: alle Äste erreichen eine Wurzel
    const byId = new Map(list.map((b) => [b.id, b]));
    for (const b of list) {
      let cur: Branch | undefined = b;
      for (let i = 0; i < 10 && cur?.parent; i++) cur = byId.get(cur.parent);
      expect(cur?.parent ?? null).toBeNull();
    }
    const L = layoutTree({ packId: 'x', name: 'X', branches: bad }, LARGE);
    expect(L.branches).toHaveLength(4);
    expect(numbers(L).every(Number.isFinite)).toBe(true);
  });

  it('ist schnell genug für 80 Äste und tiefe Ketten', () => {
    const big = repertoire(80);
    const deep = chain(60);
    layoutTree(big, LARGE);
    const t0 = performance.now();
    for (let i = 0; i < 5; i++) layoutTree(big, LARGE);
    const t1 = performance.now();
    layoutTree(deep, LARGE);
    const t2 = performance.now();
    expect((t1 - t0) / 5).toBeLessThan(150);
    expect(t2 - t1).toBeLessThan(150);
  });
});

describe('Texte', () => {
  it('fällige Stellungen', () => {
    expect(dueText(0)).toBe('nichts fällig');
    expect(dueText(1)).toBe('1 Stellung fällig');
    expect(dueText(3)).toBe('3 Stellungen fällig');
  });

  it('Fortschritt bis zur nächsten Stufe', () => {
    expect(progressText({ stage: 'knospe', progress: 0 })).toBe('noch nicht geübt');
    expect(progressText({ stage: 'lernend', progress: 0.42 })).toBe('Bronze zu 42 % erreicht');
    expect(progressText({ stage: 'bronze', progress: 0.5 })).toBe('Silber zu 50 % erreicht');
    expect(progressText({ stage: 'silber', progress: 1 })).toBe('Gold zu 100 % erreicht');
    expect(progressText({ stage: 'gold', progress: 1 })).toBe('höchste Stufe');
  });

  it('Zusammenfassungen für Screenreader', () => {
    expect(branchSummary({ name: 'Vorstoßvariante', stage: 'lernend', progress: 0.3, due: 3 })).toBe('Vorstoßvariante: Wächst, Bronze zu 30 % erreicht, 3 Stellungen fällig');
    const m: TreeModel = {
      packId: 'p',
      name: 'Caro-Kann',
      branches: (['gold', 'silber', 'lernend', 'lernend', 'knospe'] as Stage[]).map((stage, i) => ({
        id: `b${i}`,
        parent: i ? 'b0' : null,
        name: `B${i}`,
        priority: 1,
        plies: 10,
        fork: 1,
        stage,
        progress: 0.5,
        due: i === 2 ? 2 : i === 3 ? 1 : 0,
        size: 1,
      })),
    };
    expect(treeSummary(m)).toBe('Wachstumsbaum Caro-Kann: 5 Varianten (1 Gold, 1 Silber, 2 wachsen, 1 Knospe); 3 Stellungen fällig in 2 Varianten');
    expect(STAGES).toHaveLength(5);
  });
});
