/*
 * Geometrie des Wachstumsbaums: reine, deterministische Funktion von TreeModel → TreeLayout.
 *
 * - Der Stamm ist der gemeinsame Anfang der Eröffnung; jede Variante (Branch) ist ein Ast.
 * - Kinder wachsen an der Stelle aus ihrem Elternast, an der sie abzweigen (fork, Halbzug).
 * - Länge wächst sanft (logarithmisch) mit der Zahl eigener Halbzüge, Dicke mit Priorität und
 *   mit allem, was der Ast trägt (Röhrenmodell wie bei echten Bäumen).
 * - Winkel: Jeder Ast bekommt einen Winkelbereich, Kinder teilen ihn nach Größe ihres Teilbaums.
 *   Kinder, die früh abzweigen, stehen außen (flacher), späte innen (steiler); dadurch kreuzen
 *   sich Geschwister kaum.
 * - Zufall nur aus Pseudozufall, der mit der Ast-id gesät ist: gleiches Modell → gleiche Geometrie.
 * - Am Ende wird alles so skaliert, dass es samt Blättern und Blüten in die viewBox passt.
 */
import { STAGES, STAGE_NAME, type Branch, type Stage, type TreeModel } from './growth';
import type { Priority } from './pack';

export interface Pt {
  x: number;
  y: number;
}

export interface LeafGeo {
  /** Ansatzpunkt am Ast */
  x: number;
  y: number;
  /** Drehung in Grad (SVG, 0 = zeigt nach rechts) */
  rot: number;
  /** Drehung, wenn der Ast welkt (hängt nach unten) */
  wilt: number;
  len: number;
  /** Pfad in lokalen Koordinaten, Ansatz bei 0,0, zeigt nach +x */
  d: string;
  /** Farbton 0 = Blatt, 1 = dunkel, 2 = hell */
  tone: 0 | 1 | 2;
  /** Reihenfolge, in der die Blätter beim Lernen erscheinen (0 = zuerst, an der Spitze) */
  rank: number;
  /** Lage am Ast, 0 = Ansatz, 1 = Spitze */
  t: number;
  /** 0..1, für versetzte Animationen */
  phase: number;
}

export interface BloomGeo {
  x: number;
  y: number;
  r: number;
  phase: number;
}

export interface BranchGeo {
  id: string;
  /** bereinigter Ast (Zahlen begrenzt, ungültige Eltern entfernt) */
  branch: Branch;
  parent: string | null;
  children: string[];
  depth: number;
  /** Mittellinie als kubische Bézierkurve */
  start: Pt;
  c1: Pt;
  c2: Pt;
  tip: Pt;
  /** Kurvenparameter auf dem Elternast, an dem dieser Ast ansetzt (0 bei Wurzelästen) */
  forkT: number;
  /** Mittellinie als SVG-Pfad */
  line: string;
  /** Rinde: spitz zulaufende Fläche */
  bark: string;
  /** dünner Zweig für Knospen (noch nie geübt) */
  twig: string;
  length: number;
  w0: number;
  w1: number;
  /** Richtung an der Spitze in Grad, 0 = nach oben, positiv = nach rechts */
  angle: number;
  leaves: LeafGeo[];
  /** zusätzliche Blüten am Ast (Silber, Gold) */
  blooms: BloomGeo[];
  /** Radius der Blüte / Frucht an der Spitze */
  orn: number;
  /** Breite der unsichtbaren Trefferfläche */
  hit: number;
  /** weiche Laubwolken hinter dem Ast (Kreise), wachsen mit der Stufe */
  blobs: { x: number; y: number; r: number }[];
  sway: { amp: number; dur: number; delay: number };
}

export interface TreeLayout {
  width: number;
  height: number;
  scale: number;
  trunk: { bark: string; grain: string[]; base: Pt; top: Pt; w0: number; w1: number };
  ground: { x: number; y: number; rx: number; ry: number };
  /** Kreis hinter der Krone (Himmel) */
  crown: { x: number; y: number; r: number };
  /** Eltern vor Kindern, Geschwister nach Abzweig sortiert */
  branches: BranchGeo[];
  index: Record<string, BranchGeo>;
  roots: string[];
  /** Ausdehnung von allem Gezeichneten (Rinde, Blätter auch welk, Blüten, Tropfen) */
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}

export interface LayoutOptions {
  width?: number;
  height?: number;
  /** Mindestlänge eines Blatts in viewBox-Einheiten */
  minLeaf?: number;
  /** Mindestradius der Blüte */
  minOrn?: number;
  margin?: number;
  /** größter Maßstab; kleine Bäume bleiben dadurch kleine, junge Bäume */
  maxScale?: number;
}

/* ---------- Zufall ---------- */

export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32 */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---------- Geometrie ---------- */

const DEG = Math.PI / 180;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const fin = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const r2 = (v: number) => Math.round(v * 100) / 100;
/** Richtung zu Winkel a (Grad, 0 = oben, positiv = rechts) in SVG-Koordinaten (y nach unten) */
const dirVec = (a: number): Pt => ({ x: Math.sin(a * DEG), y: -Math.cos(a * DEG) });
const angleOf = (v: Pt): number => Math.atan2(v.x, -v.y) / DEG;
const normAngle = (a: number): number => ((((a + 180) % 360) + 360) % 360) - 180;
const add = (p: Pt, v: Pt, k = 1): Pt => ({ x: p.x + v.x * k, y: p.y + v.y * k });
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const rp = (p: Pt): Pt => ({ x: r2(p.x), y: r2(p.y) });

export interface Cubic {
  p0: Pt;
  c1: Pt;
  c2: Pt;
  p1: Pt;
}

export function bezierPoint(c: Cubic, t: number): Pt {
  const u = 1 - t;
  const a = u * u * u,
    b = 3 * u * u * t,
    d = 3 * u * t * t,
    e = t * t * t;
  return { x: a * c.p0.x + b * c.c1.x + d * c.c2.x + e * c.p1.x, y: a * c.p0.y + b * c.c1.y + d * c.c2.y + e * c.p1.y };
}

export function bezierTangent(c: Cubic, t: number): Pt {
  const u = 1 - t;
  const x = 3 * u * u * (c.c1.x - c.p0.x) + 6 * u * t * (c.c2.x - c.c1.x) + 3 * t * t * (c.p1.x - c.c2.x);
  const y = 3 * u * u * (c.c1.y - c.p0.y) + 6 * u * t * (c.c2.y - c.c1.y) + 3 * t * t * (c.p1.y - c.c2.y);
  const l = Math.hypot(x, y);
  if (l > 1e-9) return { x: x / l, y: y / l };
  const dx = c.p1.x - c.p0.x,
    dy = c.p1.y - c.p0.y,
    l2 = Math.hypot(dx, dy);
  return l2 > 1e-9 ? { x: dx / l2, y: dy / l2 } : { x: 0, y: -1 };
}

/** Kurve eines Asts aus dem Layout */
export const branchCurve = (b: Pick<BranchGeo, 'start' | 'c1' | 'c2' | 'tip'>): Cubic => ({ p0: b.start, c1: b.c1, c2: b.c2, p1: b.tip });

const SAMPLES = 24;
/** kumulierte Bogenlänge an SAMPLES+1 gleichmäßigen Kurvenparametern */
function arcTable(c: Cubic): number[] {
  const out = [0];
  let prev = c.p0;
  for (let i = 1; i <= SAMPLES; i++) {
    const p = bezierPoint(c, i / SAMPLES);
    out.push(out[i - 1] + dist(prev, p));
    prev = p;
  }
  return out;
}
/** Kurvenparameter t zum Anteil f der Bogenlänge */
function tAtFrac(table: number[], f: number): number {
  const total = table[SAMPLES];
  if (!(total > 0)) return clamp(f, 0, 1);
  const target = clamp(f, 0, 1) * total;
  let i = 1;
  while (i < SAMPLES && table[i] < target) i++;
  const a = table[i - 1],
    b = table[i];
  const k = b > a ? (target - a) / (b - a) : 0;
  return clamp((i - 1 + k) / SAMPLES, 0, 1);
}

const mapCubic = (c: Cubic, f: (p: Pt) => Pt): Cubic => ({ p0: f(c.p0), c1: f(c.c1), c2: f(c.c2), p1: f(c.p1) });
const fmt = (p: Pt) => `${r2(p.x)} ${r2(p.y)}`;
const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** weiche Linie durch Punkte (quadratische Kurven über die Mittelpunkte), ohne Anfangsbefehl */
function smoothRest(ps: Pt[]): string {
  if (ps.length < 3) return ps.slice(1).map((p) => `L${fmt(p)}`).join('');
  let s = `L${fmt(mid(ps[0], ps[1]))}`;
  for (let i = 1; i < ps.length - 1; i++) s += `Q${fmt(ps[i])} ${fmt(mid(ps[i], ps[i + 1]))}`;
  return s + `L${fmt(ps[ps.length - 1])}`;
}

/** spitz zulaufende Fläche um die Mittellinie, mit runder Spitze */
function taperPath(c: Cubic, table: number[], w0: number, w1: number): string {
  const N = 12;
  const L: Pt[] = [],
    R: Pt[] = [];
  for (let i = 0; i <= N; i++) {
    const f = i / N;
    const t = tAtFrac(table, f);
    const p = bezierPoint(c, t);
    const tg = bezierTangent(c, t);
    const n = { x: -tg.y, y: tg.x };
    const w = (w1 + (w0 - w1) * Math.pow(1 - f, 1.25)) / 2;
    L.push(add(p, n, w));
    R.push(add(p, n, -w));
  }
  const rr = r2(Math.max(w1 / 2, 0.05));
  R.reverse();
  return `M${fmt(L[0])}${smoothRest(L)}A${rr} ${rr} 0 0 1 ${fmt(R[0])}${smoothRest(R)}Z`;
}

/** Blatt in lokalen Koordinaten: Ansatz bei 0,0, Spitze bei len,0 */
function leafPath(len: number, half: number, bend: number): string {
  const h = half,
    b = bend;
  return `M0 0C${r2(len * 0.25)} ${r2(-h * 1.15 + b * 0.5)} ${r2(len * 0.68)} ${r2(-h * 0.95 + b)} ${r2(len)} ${r2(b)}C${r2(len * 0.68)} ${r2(h * 0.95 + b)} ${r2(len * 0.25)} ${r2(h * 1.15 + b * 0.5)} 0 0Z`;
}

/* ---------- Aufbau ---------- */

const PRIO_W: Record<Priority, number> = { 1: 3.6, 2: 2.8, 3: 2.2 };
const PRIO_L: Record<Priority, number> = { 1: 1, 2: 0.94, 3: 0.88 };
const PRIO_O: Record<Priority, number> = { 1: 6, 2: 5.4, 3: 4.8 };
const UNIT = 60;
/** Blätter verschiedener Äste gelten als deckungsgleich, wenn ihre Mitten näher als dieser Anteil der Blattlänge liegen */
export const LEAF_STACK = 0.3;

/** kleinste Abweichung eines Seitenasts vom Elternast (Grad) */
const MINDEV = 7;
/** Ausweichversuche für Astenden (Drehung in Grad, Längenfaktor), die kleinste Änderung zuerst */
const DODGE: { da: number; k: number }[] = (() => {
  const out: { da: number; k: number; cost: number }[] = [];
  for (const da of [0, -4, 4, -8, 8, -12, 12, -17, 17, -23, 23, -30, 30, -38, 38, -46, 46])
    for (const k of [1, 0.94, 1.06, 0.88, 1.12, 0.82, 1.18, 0.76, 1.24, 0.7, 1.32, 0.64, 1.42, 0.58, 0.52, 0.46, 0.4, 0.34])
      out.push({ da, k, cost: Math.abs(1 - k) + Math.abs(da) / 40 + (k > 1 ? 0.02 : 0) });
  return out.sort((a, b) => a.cost - b.cost || Math.abs(a.da) - Math.abs(b.da) || a.da - b.da || b.k - a.k).map(({ da, k }) => ({ da, k }));
})();
/** Lage der Laubwolken am Ast */
const BLOBS = [0.55, 0.9];
const PHI = 84;
const ABS = 104;

interface RawLeaf {
  base: Pt;
  rot: number;
  wilt: number;
  len: number;
  wid: number;
  bend: number;
  tone: 0 | 1 | 2;
  rank: number;
  t: number;
  phase: number;
}

interface Node {
  b: Branch;
  kids: Node[];
  parent: Node | null;
  depth: number;
  weight: number;
  base: number;
  rnd: () => number;
  dir: number;
  w0: number;
  w1: number;
  orn: number;
  len: number;
  forkT: number;
  cubic: Cubic;
  table: number[];
  leaves: RawLeaf[];
  blooms: { at: Pt; r: number; phase: number }[];
  /** Seite am Elternast (−1 links, 1 rechts, 0 Wurzel) */
  side: number;
  sway: { amp: number; dur: number; delay: number };
}

/** Zahlen begrenzen, doppelte ids und ungültige Eltern entfernen, Kreise auflösen */
export function sanitize(model: TreeModel): Branch[] {
  const seen = new Set<string>();
  const out: Branch[] = [];
  for (const b of model?.branches ?? []) {
    if (!b || typeof b.id !== 'string' || seen.has(b.id)) continue;
    seen.add(b.id);
    const plies = Math.max(1, Math.round(fin(b.plies, 1)));
    const prio = (b.priority === 1 || b.priority === 2 || b.priority === 3 ? b.priority : 2) as Priority;
    out.push({
      id: b.id,
      parent: typeof b.parent === 'string' ? b.parent : null,
      name: typeof b.name === 'string' && b.name ? b.name : b.id,
      priority: prio,
      plies,
      fork: clamp(Math.round(fin(b.fork, 0)), 0, plies),
      stage: STAGES.includes(b.stage) ? b.stage : 'knospe',
      progress: clamp(fin(b.progress, 0), 0, 1),
      due: Math.max(0, Math.round(fin(b.due, 0))),
      size: Math.max(0, Math.round(fin(b.size, 0))),
    });
  }
  const byId = new Map(out.map((b) => [b.id, b]));
  for (const b of out) if (b.parent === b.id || (b.parent !== null && !byId.has(b.parent))) b.parent = null;
  for (const b of out) {
    const path = new Set<string>();
    let cur: Branch | undefined = b;
    while (cur && cur.parent !== null) {
      if (path.has(cur.id)) {
        cur.parent = null;
        break;
      }
      path.add(cur.id);
      cur = byId.get(cur.parent);
    }
  }
  return out;
}

/** fester Zufallswert in [0, 1) je id und Zweck */
const keyOf = (id: string, salt: string) => seeded(hashString(salt + ':' + id))();
const cmpId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const cmpKids = (a: Node, b: Node) => a.b.fork - b.b.fork || a.b.priority - b.b.priority || cmpId(a.b.id, b.b.id);

export function layoutTree(model: TreeModel, opts: LayoutOptions = {}): TreeLayout {
  const W = opts.width ?? 600;
  const H = opts.height ?? 400;
  const margin = opts.margin ?? Math.max(4, Math.min(W, H) * 0.025);
  const minLeaf = opts.minLeaf ?? 5;
  const minOrn = opts.minOrn ?? 3.4;
  const maxScale = opts.maxScale ?? 0.9 + 0.3 * Math.log2(1 + (model?.branches?.length ?? 0));
  const groundY = H - Math.max(10, H * 0.075);

  const list = sanitize(model);
  const nodes = new Map<string, Node>();
  for (const b of list) {
    nodes.set(b.id, {
      b, kids: [], parent: null, depth: 0, weight: 1, base: 0, rnd: seeded(hashString(b.id)),
      dir: 0, w0: 0, w1: 0, orn: 0, len: 0, forkT: 0,
      cubic: { p0: { x: 0, y: 0 }, c1: { x: 0, y: 0 }, c2: { x: 0, y: 0 }, p1: { x: 0, y: 0 } },
      table: [], leaves: [], blooms: [], sway: { amp: 0, dur: 0, delay: 0 }, side: 0,
    });
  }
  const roots: Node[] = [];
  for (const n of nodes.values()) {
    const p = n.b.parent === null ? undefined : nodes.get(n.b.parent);
    if (p) {
      n.parent = p;
      p.kids.push(n);
    } else roots.push(n);
  }
  for (const n of nodes.values()) n.kids.sort(cmpKids);
  roots.sort((a, b) => a.b.priority - b.b.priority || cmpId(a.b.id, b.b.id));

  // Tiefe (Vorordnung), Teilbaumgröße und Dicke (Nachordnung), ohne Rekursion
  const order: Node[] = [];
  const stack = [...roots].reverse();
  while (stack.length) {
    const n = stack.pop()!;
    n.depth = n.parent ? n.parent.depth + 1 : 0;
    order.push(n);
    for (let i = n.kids.length - 1; i >= 0; i--) stack.push(n.kids[i]);
  }
  for (let i = order.length - 1; i >= 0; i--) {
    const n = order[i];
    const own = PRIO_W[n.b.priority];
    let sum = 0;
    for (const k of n.kids) {
      n.weight += k.weight;
      sum += Math.pow(k.w0, 2.4);
    }
    n.w0 = Math.min(13, Math.max(own, Math.pow(sum, 1 / 2.4)));
    n.w1 = Math.max(0.9, own * 0.3);
    n.orn = PRIO_O[n.b.priority];
    n.base = n.parent ? n.b.fork : n.kids.length ? Math.max(0, Math.min(...n.kids.map((k) => k.b.fork)) - 1) : 0;
  }

  // Winkel. Damit der Baum sich nicht umbaut, wenn eine Variante dazukommt, hängen Seite und Reihenfolge
  // nur an den ids (fester Schlüssel), nicht an den Gewichten; die Gewichte verteilen nur stetig den Platz.
  // Wurzeläste: nach Schlüssel aufgefächert, die wichtigsten eher zur Mitte
  const squeeze: Record<Priority, number> = { 1: 0.5, 2: 0.8, 3: 1 };
  const placed: Node[] = [...roots]
    .map((n) => ({ n, k: 0.5 + (keyOf(n.b.id, 'wurzel') - 0.5) * squeeze[n.b.priority] }))
    .sort((a, b) => a.k - b.k || cmpId(a.n.b.id, b.n.b.id))
    .map((x) => x.n);

  // Die Winkelvergabe ist iterativ (tiefe Ketten), jeder Eintrag: Ast und sein Bereich
  const work: { n: Node; lo: number; hi: number; dir?: number }[] = [];
  {
    const total = placed.reduce((s, n) => s + n.weight, 0);
    let lo = -PHI;
    for (const n of placed) {
      const hi = lo + (2 * PHI * n.weight) / total;
      work.push({ n, lo, hi, dir: placed.length === 1 ? (keyOf(n.b.id, 'richtung') - 0.5) * 8 : undefined });
      lo = hi;
    }
  }
  while (work.length) {
    const { n, lo, hi, dir } = work.pop()!;
    const span = hi - lo;
    n.dir = dir ?? (lo + hi) / 2 + (keyOf(n.b.id, 'richtung') - 0.5) * Math.min(5, span * 0.15);
    if (!n.kids.length) continue;
    const gap = Math.min(Math.max(10, 20 - n.depth * 2.5), span * 0.25);
    // einzelne Kinder (Ketten) weiter abspreizen, sonst stapeln sie sich
    const floor = n.kids.length === 1 ? 26 : Math.max(11, 22 - n.depth * 3);
    const left: Node[] = [],
      right: Node[] = [];
    let wl = 0,
      wr = 0;
    // Die Seite entscheidet der feste Schlüssel; ein einzelnes Kind eines schon schräg stehenden Astes wächst
    // aber zur Mitte hin, damit sich lange Ketten nicht einrollen
    for (const c of n.kids) {
      const key = keyOf(c.b.id, 'seite') < 0.5 ? -1 : 1;
      const side = n.kids.length === 1 && Math.abs(n.dir) > 12 ? -Math.sign(n.dir) : key;
      c.side = side;
      if (side < 0) {
        left.push(c);
        wl += c.weight;
      } else {
        right.push(c);
        wr += c.weight;
      }
    }
    // Der Ast weicht etwas zur leichteren Seite aus, damit die schwere Seite mehr Platz bekommt (wie ein echter Baum im Gleichgewicht)
    if (wl !== wr) {
      const split = lo + (span * (wl + 0.5)) / (wl + wr + 1);
      const max = n.parent ? Math.min(12, span * 0.2) : 14;
      n.dir = clamp(n.dir + clamp(split - n.dir, -max, max), lo, hi);
    }
    // Kinder einer Seite: von innen (später Abzweig) nach außen (früher Abzweig)
    const sides: [Node[], number, number, number][] = [
      [[...left].reverse(), n.dir - gap, lo, -1],
      [[...right].reverse(), n.dir + gap, hi, 1],
    ];
    for (const [kids, inner, outer, side] of sides) {
      if (!kids.length) continue;
      const tot = kids.reduce((s, k) => s + k.weight, 0);
      const width = Math.max(0, (outer - inner) * side);
      let cur = 0;
      let last = 0;
      kids.forEach((k, i) => {
        const w = (width * k.weight) / tot;
        let dev = Math.abs(inner + side * (cur + w / 2) - n.dir);
        cur += w;
        const need = i === 0 ? floor : last + 5;
        if (dev < need) dev = need;
        last = dev;
        const d = clamp(n.dir + side * dev, -ABS + 2, ABS - 2);
        work.push({ n: k, lo: d - w / 2, hi: d + w / 2, dir: undefined });
        // Mitte des Bereichs ist die Richtung; leichte Streuung kommt beim Abarbeiten dazu
      });
    }
  }

  // Rohgeometrie: Stammfuß bei 0,0, y nach oben negativ
  const trunkRnd = seeded(hashString('stamm:' + (model?.packId ?? '')));
  const trunkH = UNIT * (0.5 + 0.06 * Math.log2(1 + list.length));
  const lean = (trunkRnd() - 0.5) * 6;
  const trunk: Cubic = {
    p0: { x: 0, y: 0 },
    c1: { x: lean * -0.4, y: -trunkH * 0.4 },
    c2: { x: lean * 0.8, y: -trunkH * 0.72 },
    p1: { x: lean, y: -trunkH },
  };
  const rootW = Math.pow(roots.reduce((s, n) => s + Math.pow(n.w0, 2.4), 0), 1 / 2.4) || 3;
  const trunkW1 = Math.min(16, Math.max(3.6, rootW * 1.12));
  const trunkW0 = trunkW1 * 1.55;
  // Umriss der Krone: Ellipse über dem Stamm; Äste, die darüber hinaus wachsen würden, werden kürzer
  const envR = UNIT * (1.25 + 0.32 * Math.log2(1 + list.length));
  const env = { x: trunk.p1.x, y: trunk.p1.y - envR * 0.5, rx: envR * 1.3, ry: envR * 0.88 };
  const inEnv = (p: Pt) => Math.pow((p.x - env.x) / env.rx, 2) + Math.pow((p.y - env.y) / env.ry, 2);

  // Ein Durchgang baut die Rohgeometrie. sepK: Mindestabstand der Astenden in Vielfachen der Zierden
  // (hängt vom Maßstab ab, weil Zierden eine Mindestgröße haben; daher notfalls ein zweiter Durchgang)
  const build = (sepK: number) => {
  const tips: { p: Pt; orn: number }[] = [];
  for (const n of order) {
    n.rnd = seeded(hashString(n.b.id));
    const r = n.rnd;
    // eigene Zufallsfolgen, damit sich Blätter, Blüten und Wiegen nicht ändern, wenn sich die Länge ändert
    const lr = seeded(hashString('blatt:' + n.b.id));
    const br = seeded(hashString('bluete:' + n.b.id));
    const sr = seeded(hashString('wiegen:' + n.b.id));
    const own = Math.max(1, n.b.plies - n.base);
    n.len = UNIT * (0.55 + 0.5 * Math.log(1 + own)) * Math.max(0.42, Math.pow(0.8, n.depth)) * PRIO_L[n.b.priority] * (0.92 + 0.16 * r());
    let start: Pt;
    let baseTan: number;
    if (n.parent) {
      const p = n.parent;
      const f = clamp((n.b.fork - p.base) / Math.max(1, p.b.plies - p.base), 0, 1);
      const frac = clamp(0.07 + 0.86 * f + (r() - 0.5) * 0.03, 0.04, 0.97);
      n.forkT = tAtFrac(p.table, frac);
      start = bezierPoint(p.cubic, n.forkT);
      baseTan = angleOf(bezierTangent(p.cubic, n.forkT));
      // nicht dicker als der Elternast an dieser Stelle
      const pw = p.w1 + (p.w0 - p.w1) * Math.pow(1 - frac, 1.25);
      n.w0 = Math.min(n.w0, pw * 0.92);
      n.w1 = Math.min(n.w1, n.w0 * 0.6);
    } else {
      const i = placed.indexOf(n);
      const off = placed.length > 1 ? ((i + 0.5) / placed.length - 0.5) * trunkW1 * 0.55 : 0;
      start = { x: trunk.p1.x + off, y: trunk.p1.y + Math.abs(off) * 0.2 };
      baseTan = angleOf(bezierTangent(trunk, 1));
      n.forkT = 0;
    }
    const jitter = (r() - 0.5) * 6;
    // Die zugeteilte Seite gilt gegenüber dem wirklichen Verlauf des Elternasts am Abzweig (der sich durch Ausweichen leicht drehen kann)
    if (n.side && normAngle(n.dir - baseTan) * n.side < MINDEV) n.dir = clamp(baseTan + n.side * MINDEV, -ABS, ABS);
    // in der Krone bleiben (Halbierungssuche auf der Länge), aber nie kürzer als ein Stummel
    if (inEnv(add(start, dirVec(n.dir), n.len)) > 1) {
      const min = Math.min(n.len, UNIT * 0.32);
      let a = min,
        b = n.len;
      if (inEnv(add(start, dirVec(n.dir), a)) > 1) b = a;
      else
        for (let i = 0; i < 18; i++) {
          const m = (a + b) / 2;
          if (inEnv(add(start, dirVec(n.dir), m)) > 1) b = m;
          else a = m;
        }
      n.len = Math.max(min, b);
    }
    // Astenden nicht aufeinander: etwas kürzer, länger oder leicht gedreht wachsen, bis die Spitze frei ist
    if (tips.length) {
      const stub = Math.min(n.len, UNIT * 0.32);
      let best = { len: n.len, dir: n.dir, free: -Infinity };
      // nie über den Elternast hinweg auf die andere Seite drehen
      const side0 = n.side || Math.sign(normAngle(n.dir - baseTan));
      // erst innerhalb der Kronenform suchen, notfalls auch etwas darüber hinaus (die Krone ist nur eine Richtschnur)
      search: for (const loose of [false, true])
        for (const { da, k } of DODGE) {
          const len = Math.max(stub, n.len * k);
          const d = clamp(n.dir + da, -ABS, ABS);
          if (n.parent && da !== 0 && normAngle(d - baseTan) * side0 < MINDEV) continue;
          const p = add(start, dirVec(d), len);
          const out = (k !== 1 || da !== 0) && inEnv(p) > 1;
          if (out !== loose && (out || loose)) continue;
          let free = Infinity;
          for (const o of tips) free = Math.min(free, dist(p, o.p) - (o.orn + n.orn) * sepK);
          if (free > best.free) best = { len, dir: d, free };
          if (free >= 0) break search;
        }
      n.len = best.len;
      n.dir = best.dir;
    }
    const dev = normAngle(n.dir - baseTan);
    const a0 = clamp(n.dir + 0.3 * dev, -ABS, ABS);
    const a1 = n.dir - 0.22 * dev + jitter;
    const end = add(start, dirVec(n.dir), n.len);
    tips.push({ p: end, orn: n.orn });
    n.cubic = { p0: start, c1: add(start, dirVec(a0), n.len * 0.36), c2: add(end, dirVec(a1), -n.len * 0.34), p1: end };
    n.table = arcTable(n.cubic);

    // Blätter: zwei an der Spitze zuerst, dann von der Spitze abwärts
    const count = clamp(Math.round(n.len / 10), 3, 11);
    const sideSeed = lr() < 0.5 ? -1 : 1;
    const raw: Omit<RawLeaf, 'rank'>[] = [];
    const leafAt = (f: number, side: number, spread: number, scale: number) => {
      const t = tAtFrac(n.table, f);
      const p = bezierPoint(n.cubic, t);
      const tg = bezierTangent(n.cubic, t);
      const nrm = { x: -tg.y, y: tg.x };
      const w = n.w1 + (n.w0 - n.w1) * Math.pow(1 - f, 1.25);
      const rot = angleOf(tg) - 90 + side * spread;
      const wilt = wiltOf(rot);
      const len = (12 + lr() * 4.5) * scale * (n.b.priority === 1 ? 1.05 : n.b.priority === 3 ? 0.92 : 1);
      const x = lr();
      raw.push({
        base: add(p, nrm, side * w * 0.3),
        rot, wilt, len, wid: len * (0.2 + lr() * 0.05), bend: side * len * (0.04 + lr() * 0.06),
        tone: x < 0.52 ? 0 : x < 0.85 ? 1 : 2, t: f, phase: lr(),
      });
    };
    leafAt(0.985, -1, 22 + lr() * 10, 0.78);
    leafAt(0.985, 1, 22 + lr() * 10, 0.78);
    for (let k = 0; k < count; k++) {
      const f = 0.93 - (0.62 * k) / Math.max(1, count - 1) + (lr() - 0.5) * 0.04;
      leafAt(clamp(f, 0.25, 0.95), (k % 2 ? 1 : -1) * sideSeed, 38 + lr() * 26, 1 - 0.12 * (1 - f));
    }
    n.leaves = raw.map((l, i) => ({ ...l, rank: i }));
    // Blüten an Silber- und Goldästen: auf ein paar Blättern
    const nb = clamp(Math.round(n.len / 40), 1, 3);
    n.blooms = [];
    for (let k = 0; k < nb; k++) {
      const l = n.leaves[2 + Math.floor(((k + br() * 0.8) / nb) * (n.leaves.length - 2))] ?? n.leaves[n.leaves.length - 1];
      n.blooms.push({ at: add(l.base, dirVec(l.rot + 90), l.len * 0.35), r: n.orn * 0.5, phase: br() });
    }
    n.sway = { amp: r2(0.45 + 0.25 * Math.min(n.depth, 3) + sr() * 0.3), dur: r2(6 + sr() * 4), delay: r2(-sr() * 10) };
  }
  };

  // Maßstab: größter, bei dem alles (mit Mindestgrößen) in die viewBox passt
  const leafLen = (len: number, s: number) => Math.max(len * s, minLeaf * (len / 14));
  const ornR = (o: number, s: number) => Math.max(o * s, minOrn * (o / 5.4));
  const blobR = (len: number, f: number) => len * (f < 0.7 ? 0.24 : 0.2) + 7;
  const extents = (s: number) => {
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    const grow = (x: number, y: number, pad: number) => {
      if (x - pad < minX) minX = x - pad;
      if (x + pad > maxX) maxX = x + pad;
      if (y - pad < minY) minY = y - pad;
      if (y + pad > maxY) maxY = y + pad;
    };
    const tw0 = Math.max(trunkW0 * s, 4);
    grow(-tw0 / 2 - tw0 * 0.35, 0, 1);
    grow(tw0 / 2 + tw0 * 0.35, 0, 1);
    for (let i = 0; i <= 6; i++) {
      const p = bezierPoint(trunk, i / 6);
      grow(p.x * s, p.y * s, Math.max(trunkW1 * s, 3) / 2);
    }
    for (const n of order) {
      const pad = Math.max(n.w0 * s, 1.6) / 2;
      for (let i = 0; i <= 8; i++) {
        const p = bezierPoint(n.cubic, i / 8);
        grow(p.x * s, p.y * s, pad);
      }
      for (const l of n.leaves) grow(l.base.x * s, l.base.y * s, leafLen(l.len, s) * 1.2);
      const o = ornR(n.orn, s);
      grow(n.cubic.p1.x * s, n.cubic.p1.y * s, o * 1.9);
      // Wassertropfen beim Welken
      grow(n.cubic.p1.x * s + o * 1.7, n.cubic.p1.y * s - o * 2.1, o * 1.1);
      for (const b of n.blooms) grow(b.at.x * s, b.at.y * s, ornR(b.r, s) * 1.6);
      for (const f of BLOBS) {
        const bc = bezierPoint(n.cubic, tAtFrac(n.table, f));
        grow(bc.x * s, bc.y * s, blobR(n.len * s, f));
      }
    }
    return { minX, maxX, minY, maxY };
  };
  const fits = (s: number) => {
    const e = extents(s);
    return e.maxX - e.minX <= W - 2 * margin && groundY + e.minY >= margin && groundY + e.maxY <= H - 1;
  };
  const fit = () => {
    let lo = 0.02,
      hi = maxScale;
    if (fits(hi)) return hi;
    for (let i = 0; i < 26; i++) {
      const m = (lo + hi) / 2;
      if (fits(m)) lo = m;
      else hi = m;
    }
    return lo;
  };
  // Abstand der Astenden: Zierden (Radius orn) sollen sich nicht berühren, mit etwas Luft
  const sepFor = (s: number) => 1.25 * Math.max(1, minOrn / 5.4 / s);
  let sepK = sepFor(maxScale);
  build(sepK);
  let s = fit();
  for (let pass = 0; pass < 2 && sepFor(s) > sepK + 1e-9; pass++) {
    sepK = sepFor(s) * 1.04;
    build(sepK);
    s = fit();
  }
  const ex = extents(s);
  const ox = W / 2 - (ex.minX + ex.maxX) / 2;
  const T = (p: Pt): Pt => ({ x: ox + p.x * s, y: groundY + p.y * s });

  // Endgültige Geometrie
  const index: Record<string, BranchGeo> = {};
  const branches: BranchGeo[] = order.map((n) => {
    const c = mapCubic(n.cubic, T);
    const table = arcTable(c);
    const w0 = Math.max(n.w0 * s, 1.6);
    const w1 = Math.min(w0 * 0.7, Math.max(n.w1 * s, 0.8));
    const orn = ornR(n.orn, s);
    const g: BranchGeo = {
      id: n.b.id,
      branch: n.b,
      parent: n.parent ? n.parent.b.id : null,
      children: n.kids.map((k) => k.b.id),
      depth: n.depth,
      start: rp(c.p0),
      c1: rp(c.c1),
      c2: rp(c.c2),
      tip: rp(c.p1),
      forkT: r2(n.forkT * 10000) / 10000,
      line: `M${fmt(c.p0)}C${fmt(c.c1)} ${fmt(c.c2)} ${fmt(c.p1)}`,
      bark: taperPath(c, table, w0, w1),
      twig: taperPath(c, table, Math.max(w0 * 0.55, 1.4), Math.max(w1 * 0.7, 0.7)),
      length: r2(table[SAMPLES]),
      w0: r2(w0),
      w1: r2(w1),
      angle: r2(angleOf(bezierTangent(c, 1))),
      leaves: n.leaves.map((l) => {
        const p = T(l.base);
        const len = leafLen(l.len, s);
        const k = len / l.len;
        return { x: r2(p.x), y: r2(p.y), rot: r2(l.rot), wilt: r2(l.wilt), len: r2(len), d: leafPath(len, l.wid * k, l.bend * k), tone: l.tone, rank: l.rank, t: r2(l.t), phase: r2(l.phase) };
      }),
      blooms: n.blooms.map((b) => {
        const p = T(b.at);
        return { x: r2(p.x), y: r2(p.y), r: r2(ornR(b.r, s)), phase: r2(b.phase) };
      }),
      orn: r2(orn),
      hit: r2(Math.max(w0 + 8, 12)),
      blobs: BLOBS.map((f) => {
        const p = bezierPoint(c, tAtFrac(table, f));
        return { x: r2(p.x), y: r2(p.y), r: r2(blobR(table[SAMPLES], f)) };
      }),
      sway: n.sway,
    };
    index[g.id] = g;
    return g;
  });

  untangleLeaves(branches);

  const tc = mapCubic(trunk, T);
  const tw1 = Math.max(trunkW1 * s, 3);
  const tw0 = Math.max(trunkW0 * s, 4);
  const flare = tw0 * 0.35;
  const b0 = tc.p0,
    t1 = tc.p1;
  const trunkPath =
    `M${r2(b0.x - tw0 / 2 - flare)} ${r2(b0.y + 0.5)}` +
    `C${r2(b0.x - tw0 / 2)} ${r2(b0.y - 1)} ${r2(tc.c1.x - tw1 * 0.62)} ${r2(tc.c1.y)} ${r2(tc.c2.x - tw1 * 0.55)} ${r2(tc.c2.y)}` +
    `C${r2(tc.c2.x - tw1 * 0.52)} ${r2(tc.c2.y - 2)} ${r2(t1.x - tw1 / 2)} ${r2(t1.y + 2)} ${r2(t1.x - tw1 / 2)} ${r2(t1.y)}` +
    `C${r2(t1.x - tw1 / 2)} ${r2(t1.y - tw1 * 0.7)} ${r2(t1.x + tw1 / 2)} ${r2(t1.y - tw1 * 0.7)} ${r2(t1.x + tw1 / 2)} ${r2(t1.y)}` +
    `C${r2(t1.x + tw1 / 2)} ${r2(t1.y + 2)} ${r2(tc.c2.x + tw1 * 0.52)} ${r2(tc.c2.y - 2)} ${r2(tc.c2.x + tw1 * 0.55)} ${r2(tc.c2.y)}` +
    `C${r2(tc.c1.x + tw1 * 0.62)} ${r2(tc.c1.y)} ${r2(b0.x + tw0 / 2)} ${r2(b0.y - 1)} ${r2(b0.x + tw0 / 2 + flare)} ${r2(b0.y + 0.5)}Z`;
  const grain = [-0.18, 0.16].map((k) => {
    const a = { x: b0.x + tw0 * k, y: b0.y - 2 };
    const m = { x: tc.c1.x + tw1 * k * 1.2, y: tc.c1.y };
    const e = { x: t1.x + tw1 * k * 0.8, y: t1.y + (b0.y - t1.y) * 0.12 };
    return `M${fmt(a)}Q${fmt(m)} ${fmt(e)}`;
  });

  const bounds = measure(branches, tc, tw0 + flare * 2, tw1);
  const crownW = bounds.maxX - bounds.minX;
  const crownTop = bounds.minY;
  const rx = clamp(crownW * 0.32, 26, W * 0.3);
  const crownR = clamp(Math.max(crownW, groundY - crownTop) * 0.5, 30, Math.min(W, H) * 0.6);

  return {
    width: W,
    height: H,
    scale: r2(s * 1000) / 1000,
    trunk: { bark: trunkPath, grain, base: rp(b0), top: rp(t1), w0: r2(tw0), w1: r2(tw1) },
    ground: { x: r2(b0.x), y: r2(b0.y + 1.5), rx: r2(rx), ry: r2(Math.max(4, rx * 0.12)) },
    crown: { x: r2((bounds.minX + bounds.maxX) / 2), y: r2(Math.min(groundY - crownR * 0.75, (crownTop + groundY) / 2)), r: r2(crownR) },
    branches,
    index,
    roots: placed.map((n) => n.b.id),
    bounds,
  };
}

/** Welkwinkel: das Blatt hängt Richtung Boden */
const wiltOf = (rot: number) => rot + clamp(normAngle(90 - rot) * 0.62, -75, 75);

/** Mitte eines Blatts (es wächst vom Ansatz in Richtung rot) */
export const leafCenter = (l: Pick<LeafGeo, 'x' | 'y' | 'len'>, rot: number): Pt => ({ x: l.x + Math.cos(rot * DEG) * l.len * 0.5, y: l.y + Math.sin(rot * DEG) * l.len * 0.5 });

/** Blätter, die deckungsgleich auf einem Blatt eines anderen Astes lägen (unsichtbar doppelt), etwas wegdrehen;
 *  geht das nicht, fällt das doppelte Blatt weg. Knospen, Blüten und Früchte liegen in der Komponente in einer
 *  eigenen Ebene über dem Laub, Blätter dürfen sie also überlappen. */
function untangleLeaves(branches: BranchGeo[]) {
  const kept: { id: string; c: Pt; len: number }[] = [];
  const bad = (id: string, l: LeafGeo, rot: number) => {
    const c = leafCenter(l, rot);
    for (const k of kept) if (k.id !== id && dist(c, k.c) < LEAF_STACK * Math.min(l.len, k.len)) return true;
    return false;
  };
  for (const g of branches) {
    const keep: LeafGeo[] = [];
    for (const l of g.leaves) {
      if (bad(g.id, l, l.rot)) {
        const da = [20, -20, 34, -34, 48, -48].find((a) => !bad(g.id, l, l.rot + a));
        if (da === undefined) continue;
        l.rot = r2(l.rot + da);
        l.wilt = r2(wiltOf(l.rot));
      }
      keep.push(l);
      kept.push({ id: g.id, c: leafCenter(l, l.rot), len: l.len });
    }
    // Reihenfolge (rank) lückenlos halten: lernende Äste zeigen die ersten Blätter zuerst
    g.leaves = keep.map((l, i) => ({ ...l, rank: i }));
  }
}

/** Ausdehnung von Rinde, Blättern (in jeder Drehung, auch beim Aufploppen), Blüten und Tropfen */
export function measure(branches: BranchGeo[], trunk: Cubic, trunkBase: number, trunkTop: number) {
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  const grow = (x: number, y: number, pad: number) => {
    minX = Math.min(minX, x - pad);
    maxX = Math.max(maxX, x + pad);
    minY = Math.min(minY, y - pad);
    maxY = Math.max(maxY, y + pad);
  };
  grow(trunk.p0.x - trunkBase / 2, trunk.p0.y, 1);
  grow(trunk.p0.x + trunkBase / 2, trunk.p0.y, 1);
  for (let i = 0; i <= 6; i++) {
    const p = bezierPoint(trunk, i / 6);
    grow(p.x, p.y, trunkTop / 2);
  }
  for (const b of branches) {
    const c = branchCurve(b);
    for (let i = 0; i <= 8; i++) {
      const p = bezierPoint(c, i / 8);
      grow(p.x, p.y, b.w0 / 2);
    }
    for (const l of b.leaves) grow(l.x, l.y, l.len * 1.2);
    grow(b.tip.x, b.tip.y, b.orn * 1.9);
    grow(b.tip.x + b.orn * 1.7, b.tip.y - b.orn * 2.1, b.orn * 1.1);
    for (const m of b.blooms) grow(m.x, m.y, m.r * 1.6);
    for (const o of b.blobs) grow(o.x, o.y, o.r);
  }
  return { minX: r2(minX), minY: r2(minY), maxX: r2(maxX), maxY: r2(maxY) };
}

/* ---------- Texte (deutsch) ---------- */

const NEXT: Partial<Record<Stage, Stage>> = { knospe: 'lernend', lernend: 'bronze', bronze: 'silber', silber: 'gold' };

export function dueText(due: number): string {
  if (!(due > 0)) return 'nichts fällig';
  return due === 1 ? '1 Stellung fällig' : `${due} Stellungen fällig`;
}

export function progressText(b: Pick<Branch, 'stage' | 'progress'>): string {
  if (b.stage === 'knospe') return 'noch nicht geübt';
  if (b.stage === 'gold') return 'höchste Stufe';
  // „42 % bis Bronze“ klang nach Restweg; gemeint ist der erreichte Anteil
  return `${STAGE_NAME[NEXT[b.stage]!]} zu ${Math.round(clamp(fin(b.progress, 0), 0, 1) * 100)} % erreicht`;
}

export function branchSummary(b: Pick<Branch, 'name' | 'stage' | 'progress' | 'due'>): string {
  return `${b.name}: ${STAGE_NAME[b.stage]}, ${progressText(b)}, ${dueText(b.due)}`;
}

export function treeSummary(model: TreeModel): string {
  const list = sanitize(model);
  const name = model?.name || 'Eröffnung';
  if (!list.length) return `Wachstumsbaum ${name}: noch keine Varianten`;
  const count: Record<Stage, number> = { knospe: 0, lernend: 0, bronze: 0, silber: 0, gold: 0 };
  let due = 0,
    wilting = 0;
  for (const b of list) {
    count[b.stage]++;
    due += b.due;
    if (b.due > 0) wilting++;
  }
  const words: Record<Stage, [string, string]> = {
    gold: ['Gold', 'Gold'],
    silber: ['Silber', 'Silber'],
    bronze: ['Bronze', 'Bronze'],
    lernend: ['wächst', 'wachsen'],
    knospe: ['Knospe', 'Knospen'],
  };
  const parts = (['gold', 'silber', 'bronze', 'lernend', 'knospe'] as Stage[]).filter((s) => count[s]).map((s) => `${count[s]} ${words[s][count[s] === 1 ? 0 : 1]}`);
  const v = list.length === 1 ? '1 Variante' : `${list.length} Varianten`;
  const d = due ? `${dueText(due)} in ${wilting === 1 ? '1 Variante' : `${wilting} Varianten`}` : 'nichts fällig';
  return `Wachstumsbaum ${name}: ${v} (${parts.join(', ')}); ${d}`;
}
