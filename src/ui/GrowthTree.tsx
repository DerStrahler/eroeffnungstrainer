/*
 * Wachstumsbaum: Belohnung und Überblick. Jeder Ast ist eine Variante der Eröffnung.
 * Knospe (nie geübt) → Blätter wachsen (lernend) → Bronze-, Silberblüte → goldene Frucht.
 * Fällige Wiederholungen lassen den Ast welken, Üben gießt ihn.
 *
 * Ereignisse (GrowthEvent) werden beim Anzeigen einmal nacheinander abgespielt, danach kommt onEventsPlayed().
 * Geometrie: src/lib/treeLayout.ts (rein, getestet). Aussehen und Bewegung: growth-tree.css.
 */
import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { STAGES, STAGE_NAME, type GrowthEvent, type Stage, type TreeModel } from '../lib/growth';
import { bezierPoint, branchCurve, branchSummary, dueText, hashString, layoutTree, progressText, seeded, treeSummary, type BranchGeo, type TreeLayout } from '../lib/treeLayout';
import './growth-tree.css';

export interface GrowthTreeProps {
  model: TreeModel;
  events?: GrowthEvent[];
  onEventsPlayed?: () => void;
  onSelect?: (branchId: string) => void;
  selected?: string;
  size?: 'small' | 'large';
  /** erzwingt ruhige Darstellung (sonst nach prefers-reduced-motion) */
  reducedMotion?: boolean;
}

const VIEW = { small: { width: 320, height: 240, minLeaf: 5.5, minOrn: 3.8 }, large: { width: 600, height: 400, minLeaf: 7, minOrn: 5 } };
const STEP_MS: Record<GrowthEvent['kind'], number> = { spross: 1800, stufe: 1500, gegossen: 1900 };
const STEP_MS_STILL = 700;
/** Höchstzahl flatternder Blätter je Baum (jede Blattanimation kostet je Bild Stil- und Malzeit) */
const FLUTTER_BUDGET = 90;
const LEAD_MS = 450;
const GAP_MS = 220;
const NEXT: Partial<Record<Stage, Stage>> = { lernend: 'bronze', bronze: 'silber', silber: 'gold' };

interface Disp {
  stage: Stage;
  progress: number;
  wilted: boolean;
  absent: boolean;
}
interface Play {
  list: GrowthEvent[];
  step: number;
  run: number;
}

function usePrefersReducedMotion(): boolean {
  const q = '(prefers-reduced-motion: reduce)';
  const [r, setR] = useState(() => typeof matchMedia === 'function' && matchMedia(q).matches);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const m = matchMedia(q);
    const f = () => setR(m.matches);
    f();
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, []);
  return r;
}

/** Zustand jedes Asts, wie er gerade zu sehen ist: Endzustand, aber noch nicht abgespielte Ereignisse rückgängig */
function displayStates(layout: TreeLayout, play: Play | null): Record<string, Disp> {
  const out: Record<string, Disp> = {};
  for (const g of layout.branches) out[g.id] = { stage: g.branch.stage, progress: g.branch.progress, wilted: g.branch.due > 0, absent: false };
  if (!play) return out;
  for (let i = play.list.length - 1; i > play.step; i--) {
    const e = play.list[i];
    const d = out[e?.branch];
    if (!d) continue;
    if (e.kind === 'gegossen') d.wilted = true;
    else if (e.kind === 'stufe') {
      const to = STAGES.indexOf(d.stage);
      const fi = e.from ? STAGES.indexOf(e.from) : -1;
      const from = fi >= 0 && fi < to ? STAGES[fi] : STAGES[Math.max(0, to - 1)];
      d.stage = from;
      d.progress = from === 'knospe' ? 0 : from === 'lernend' ? 0.7 : 1;
    } else if (e.kind === 'spross') {
      if (d.stage === 'knospe') d.absent = true;
      else {
        d.stage = 'knospe';
        d.progress = 0;
        d.wilted = false;
      }
    }
  }
  return out;
}

function leafScale(d: Disp, rank: number, n: number): number {
  if (d.absent || d.stage === 'knospe') return 0;
  if (d.stage === 'lernend') {
    const k = Math.max(2, Math.ceil(n * (0.2 + 0.8 * d.progress)));
    return rank < k ? Math.round((0.62 + 0.38 * d.progress) * 100) / 100 : 0;
  }
  return 1;
}

/* ---------- Formen ---------- */

const r2 = (v: number) => Math.round(v * 100) / 100;
/** fünf runde Blütenblätter als ein Pfad */
function flowerPath(r: number, turn: number): string {
  let d = '';
  const pr = r * 0.46;
  for (let k = 0; k < 5; k++) {
    const a = ((turn + k * 72) * Math.PI) / 180;
    const cx = Math.sin(a) * r * 0.55,
      cy = -Math.cos(a) * r * 0.55;
    d += `M${r2(cx - pr)} ${r2(cy)}a${r2(pr)} ${r2(pr)} 0 1 0 ${r2(pr * 2)} 0a${r2(pr)} ${r2(pr)} 0 1 0 ${r2(-pr * 2)} 0`;
  }
  return d;
}
const budPath = (r: number) => `M0 ${r2(r * 0.25)}C${r2(-r * 0.72)} ${r2(-r * 0.05)} ${r2(-r * 0.42)} ${r2(-r * 0.95)} 0 ${r2(-r * 1.3)}C${r2(r * 0.42)} ${r2(-r * 0.95)} ${r2(r * 0.72)} ${r2(-r * 0.05)} 0 ${r2(r * 0.25)}Z`;
const sepalPath = (r: number, s: number) => `M0 ${r2(r * 0.25)}Q${r2(s * r * 0.85)} ${r2(r * 0.05)} ${r2(s * r * 0.7)} ${r2(-r * 0.55)}Q${r2(s * r * 0.3)} ${r2(-r * 0.15)} 0 ${r2(r * 0.25)}Z`;
const dropPath = (s: number) => `M0 ${r2(-s)}C${r2(s * 0.55)} ${r2(-s * 0.25)} ${r2(s * 0.72)} ${r2(s * 0.3)} 0 ${r2(s * 0.72)}C${r2(-s * 0.72)} ${r2(s * 0.3)} ${r2(-s * 0.55)} ${r2(-s * 0.25)} 0 ${r2(-s)}Z`;
const sparklePath = (s: number) => `M0 ${r2(-s)}Q${r2(s * 0.18)} ${r2(-s * 0.18)} ${r2(s)} 0Q${r2(s * 0.18)} ${r2(s * 0.18)} 0 ${r2(s)}Q${r2(-s * 0.18)} ${r2(s * 0.18)} ${r2(-s)} 0Q${r2(-s * 0.18)} ${r2(-s * 0.18)} 0 ${r2(-s)}Z`;

/* ---------- Baum ---------- */

interface TreeLayerProps {
  layout: TreeLayout;
  disp: Record<string, Disp>;
  /** aktuelles Ereignis */
  fx: GrowthEvent | null;
  /** Äste, für die noch ein Ereignis aussteht (Elemente müssen für Übergänge schon da sein) */
  pending: Record<string, Set<GrowthEvent['kind']>>;
  large: boolean;
  uid: string;
  /** Zustand vor dem aktuellen Ereignis */
  before: Record<string, Disp> | null;
  /** Blätter mit rank < flutter flattern (0 = keins) */
  flutter: number;
  /** holz: Rinde, Blätter, Blüten; zier: Knospe/Blüte/Frucht und Tropfen an den Spitzen. Beide Ebenen haben dieselben
   *  verschachtelten, gleich wiegenden Gruppen, so liegen die Zierden immer über dem Laub und wiegen trotzdem mit. */
  part: 'holz' | 'zier';
  /** Fingerabdruck je Ast samt Unterbaum, siehe branchSigs */
  sigs: Record<string, string>;
}

/** Fingerabdruck jedes Asts samt Unterbaum aus allem, was seine Ausgabe bestimmt. Bleibt er gleich, rendert der Ast
 *  nicht neu: ein Ereignisschritt rendert so nur den betroffenen Ast und seinen Pfad zur Wurzel statt des ganzen Baums. */
function branchSigs(layout: TreeLayout, disp: Record<string, Disp>, fx: GrowthEvent | null, pending: Record<string, Set<GrowthEvent['kind']>>, before: Record<string, Disp> | null): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (id: string): string => {
    const g = layout.index[id];
    const d = disp[id];
    if (!g || !d) return (out[id] = '-');
    const pend = pending[id] ? [...pending[id]].sort().join('+') : '';
    const mine = fx && fx.branch === id ? fx.kind : '';
    // der vorige Zustand zählt nur für den sprossenden Ast (Geisterzweig)
    const b = mine === 'spross' ? before?.[id] : undefined;
    const own = `${d.stage}:${d.progress}:${+d.wilted}:${+d.absent}:${mine}:${pend}:${b ? b.stage + +b.absent : ''}`;
    return (out[id] = own + '(' + g.children.map(walk).join(',') + ')');
  };
  layout.roots.forEach(walk);
  return out;
}

interface BranchProps {
  id: string;
  /** nur für den Vergleich in memo */
  sig: string;
  ctx: TreeLayerProps;
}

const sameBranch = (a: BranchProps, b: BranchProps) =>
  a.id === b.id && a.sig === b.sig && a.ctx.layout === b.ctx.layout && a.ctx.large === b.ctx.large && a.ctx.uid === b.ctx.uid && a.ctx.flutter === b.ctx.flutter && a.ctx.part === b.ctx.part;

// eigener Name für die innere Funktion: hieße sie Branch, verwiese <Branch> darin auf sie statt auf die memo-Hülle
const Branch = memo(function BranchView({ id, ctx }: BranchProps): ReactNode {
  const { layout, disp, fx, pending, large, uid, before, flutter, part, sigs } = ctx;
  const kids = (g: BranchGeo) => g.children.map((c) => <Branch key={c} id={c} sig={sigs[c]} ctx={ctx} />);
  const g = layout.index[id];
  const d = disp[id];
  if (!g || !d) return null;
  const mine = fx && fx.branch === id ? fx.kind : null;
  const pend = pending[id];
  const knospe = d.stage === 'knospe';
  const showLeaves = !knospe || !!pend?.has('spross');
  const bloomy = d.stage === 'silber' || d.stage === 'gold';
  const showBlooms = bloomy || !!pend?.has('stufe') || mine === 'stufe';
  const showDrop = d.wilted || !!pend?.has('gegossen') || mine === 'gegossen';
  const ghostBefore = mine === 'spross' && before?.[id]?.stage === 'knospe' && !before[id].absent && !knospe;
  const cls = `gt-b gt-b--${d.stage}${d.wilted ? ' is-wilted' : ''}${d.absent ? ' is-absent' : ''}${mine ? ` is-${mine}` : ''}`;
  const style = {
    transformOrigin: `${g.start.x}px ${g.start.y}px`,
    animationDuration: `${g.sway.dur}s`,
    animationDelay: `${g.sway.delay}s`,
    '--amp': `${g.sway.amp}deg`,
  } as CSSProperties;
  const n = g.leaves.length;
  const ring = large && (d.stage === 'bronze' || d.stage === 'silber');
  const turn = (hashString(id) % 72) | 0;
  const ornament = (
    <g className="gt-orn" transform={`translate(${g.tip.x} ${g.tip.y})`}>
      {ring && (
        <g className={`gt-ring gt-ring--${NEXT[d.stage]}`}>
          <circle className="gt-ring-arc" r={r2(g.orn * 1.55)} pathLength={100} transform="rotate(-90)" style={{ strokeDasharray: `${Math.round(d.progress * 100)} 100` }} />
        </g>
      )}
      <g className="gt-orn-in">
        <g className="gt-bud">
          <g transform={`rotate(${g.angle})`}>
            <path className="gt-sepal" d={sepalPath(g.orn, -1)} />
            <path className="gt-sepal" d={sepalPath(g.orn, 1)} />
            <path className="gt-bud-s" d={budPath(g.orn)} />
          </g>
        </g>
        <g className="gt-flower">
          <path className="gt-petals" d={flowerPath(g.orn, turn)} />
          <circle className="gt-heart" r={r2(g.orn * 0.34)} />
        </g>
        <g className="gt-fruit">
          <path className="gt-fruit-leaf" d={`M0 ${r2(-g.orn * 0.45)}q${r2(g.orn * 0.5)} ${r2(-g.orn * 0.75)} ${r2(g.orn * 1.15)} ${r2(-g.orn * 0.55)}q${r2(-g.orn * 0.45)} ${r2(g.orn * 0.55)} ${r2(-g.orn * 1.15)} ${r2(g.orn * 0.55)}Z`} />
          <circle className="gt-fruit-s" cy={r2(g.orn * 0.45)} r={r2(g.orn * 1.02)} fill={`url(#${uid}-fruit)`} />
          <ellipse className="gt-fruit-hl" cx={r2(-g.orn * 0.35)} cy={r2(g.orn * 0.12)} rx={r2(g.orn * 0.26)} ry={r2(g.orn * 0.36)} />
        </g>
        <g transform={`translate(${r2(g.orn * 0.85)} ${r2(-g.orn * 0.85)})`}>
          <path className="gt-shine" d={sparklePath(g.orn * 0.62)} style={{ '--ph': (hashString(id) % 100) / 100 } as CSSProperties} />
        </g>
      </g>
    </g>
  );
  const drop = showDrop ? (
    <g className="gt-drop-at" transform={`translate(${r2(g.tip.x + g.orn * 1.7)} ${r2(g.tip.y - g.orn * 2.1)})`}>
      <g className="gt-drop">
        <path className="gt-drop-s" d={dropPath(g.orn * 1.05)} />
        <ellipse className="gt-drop-hl" cx={r2(-g.orn * 0.25)} cy={r2(g.orn * 0.1)} rx={r2(g.orn * 0.18)} ry={r2(g.orn * 0.3)} />
      </g>
    </g>
  ) : null;
  if (part === 'zier')
    return (
      <g key={id} className={cls} data-t={id} style={style}>
        {ornament}
        {drop}
        {kids(g)}
      </g>
    );
  return (
    <g key={id} className={cls} data-b={id} style={style}>
      {ghostBefore && <path className="gt-twig gt-ghost" d={g.twig} data-anim="ghostfade" />}
      <path className={knospe ? 'gt-twig' : 'gt-bark'} d={knospe ? g.twig : g.bark} mask={mine === 'spross' ? `url(#${uid}-grow)` : undefined} />
      {showLeaves && (
        <g className="gt-leaves">
          {g.leaves.map((l, i) => (
            <g key={i} transform={`translate(${l.x} ${l.y})`}>
              <g className={`gt-leaf t${l.tone}${l.rank < flutter ? ' is-flut' : ''}`} style={{ '--rot': `${l.rot}deg`, '--wrot': `${l.wilt}deg`, '--ls': leafScale(d, l.rank, n), '--i': l.rank, '--t': l.t, '--ph': l.phase } as CSSProperties}>
                <path className="gt-leaf-s" d={l.d} />
              </g>
            </g>
          ))}
        </g>
      )}
      {showBlooms && (
        <g className="gt-blooms">
          {g.blooms.map((b, i) => (
            <g key={i} transform={`translate(${b.x} ${b.y})`}>
              <g className="gt-bloom" style={{ '--ph': b.phase, '--i': i } as CSSProperties}>
                <path className="gt-petals" d={flowerPath(b.r, turn + i * 23)} />
                <circle className="gt-heart" r={r2(b.r * 0.32)} />
              </g>
            </g>
          ))}
        </g>
      )}
      {kids(g)}
    </g>
  );
}, sameBranch);

const TreeLayer = memo(function TreeLayer(props: TreeLayerProps) {
  const { layout, part, sigs } = props;
  const roots = layout.roots.map((id) => <Branch key={id} id={id} sig={sigs[id]} ctx={props} />);
  if (part === 'zier') return <g className="gt-tips">{roots}</g>;
  return (
    <g className="gt-tree">
      <path className="gt-trunk" d={layout.trunk.bark} />
      {layout.trunk.grain.map((d, i) => (
        <path key={i} className="gt-grain" d={d} />
      ))}
      {roots}
    </g>
  );
});

/** Effekte zum aktuellen Ereignis (Glanz, Funken, Tropfen, Wachstumsmaske) */
function FxLayer({ layout, fx, uid, still, step }: { layout: TreeLayout; fx: GrowthEvent; uid: string; still: boolean; step: string }) {
  const g = layout.index[fx.branch];
  if (!g) return null;
  const rnd = seeded(hashString(fx.branch + step));
  const tip = g.tip;
  if (still) {
    return (
      <g className="gt-fx" aria-hidden="true">
        {fx.kind !== 'gegossen' && (
          <g transform={`translate(${tip.x} ${tip.y})`}>
            <circle r={r2(g.orn * 4.2)} fill={`url(#${uid}-burst)`} data-anim="glowfade" />
          </g>
        )}
      </g>
    );
  }
  if (fx.kind === 'spross') {
    return (
      <g className="gt-fx" aria-hidden="true">
        <defs>
          <mask id={`${uid}-grow`} maskUnits="userSpaceOnUse" x={0} y={0} width={layout.width} height={layout.height}>
            <path d={g.line} fill="none" stroke="#fff" strokeWidth={r2(g.w0 * 2 + 6)} pathLength={1} strokeDasharray="1 2" strokeDashoffset={1} data-anim="grow" />
          </mask>
        </defs>
        {Array.from({ length: 6 }, (_, i) => {
          const a = rnd() * Math.PI * 2;
          const d = g.orn * (2.2 + rnd() * 1.6);
          return (
            <g key={i} transform={`translate(${tip.x} ${tip.y})`}>
              <circle className="gt-spark gt-spark--leaf" r={r2(Math.max(0.9, g.orn * 0.22))} data-anim="spark" data-dx={r2(Math.cos(a) * d)} data-dy={r2(Math.sin(a) * d)} data-delay={1050 + i * 40} />
            </g>
          );
        })}
      </g>
    );
  }
  if (fx.kind === 'stufe') {
    return (
      <g className="gt-fx" aria-hidden="true">
        <g transform={`translate(${tip.x} ${tip.y})`}>
          <circle r={r2(g.orn * 5)} fill={`url(#${uid}-burst)`} data-anim="burst" />
          <circle className="gt-burst-ring" r={r2(g.orn * 2)} data-anim="ring" />
        </g>
        {Array.from({ length: 10 }, (_, i) => {
          const a = (i / 10) * Math.PI * 2 + rnd() * 0.5;
          const d = g.orn * (3 + rnd() * 2.4);
          return (
            <g key={i} transform={`translate(${tip.x} ${tip.y})`}>
              <path className="gt-spark" d={sparklePath(Math.max(1.4, g.orn * (0.36 + rnd() * 0.2)))} data-anim="spark" data-dx={r2(Math.cos(a) * d)} data-dy={r2(Math.sin(a) * d)} data-delay={80 + Math.round(rnd() * 220)} />
            </g>
          );
        })}
      </g>
    );
  }
  // gegossen: Tropfen fallen auf den Ast
  const c = branchCurve(g);
  const spots = [0.42, 0.62, 0.8, 0.97].map((t) => bezierPoint(c, t));
  const fall = Math.max(30, Math.min(70, layout.height * 0.14));
  return (
    <g className="gt-fx" aria-hidden="true">
      {spots.map((p, i) => (
        <g key={i} transform={`translate(${r2(p.x + (rnd() - 0.5) * 4)} ${r2(p.y - 2)})`}>
          <ellipse className="gt-splash" rx={r2(g.orn * 1.3)} ry={r2(g.orn * 0.45)} data-anim="splash" data-delay={i * 150 + 520} />
          <path className="gt-rain" d={dropPath(Math.max(2, g.orn * 0.8))} data-anim="drop" data-fall={fall} data-delay={i * 150} />
        </g>
      ))}
    </g>
  );
}

function runAnimations(svg: SVGSVGElement, fx: GrowthEvent, still: boolean): Animation[] {
  const out: Animation[] = [];
  const A = (el: Element | null | undefined, kf: Keyframe[], o: KeyframeAnimationOptions) => {
    if (el && typeof (el as HTMLElement).animate === 'function') out.push((el as HTMLElement).animate(kf, o));
  };
  for (const el of svg.querySelectorAll<SVGElement>('[data-anim]')) {
    const kind = el.dataset.anim;
    const delay = Number(el.dataset.delay ?? 0);
    if (kind === 'grow') A(el, [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: 1150, easing: 'cubic-bezier(.35,.1,.25,1)', fill: 'both' });
    else if (kind === 'ghostfade') A(el, [{ opacity: 1 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }], { duration: 1500, fill: 'both' });
    else if (kind === 'burst') A(el, [{ transform: 'scale(0.15)', opacity: 0.95 }, { transform: 'scale(1)', opacity: 0 }], { duration: 950, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'both' });
    else if (kind === 'ring') A(el, [{ transform: 'scale(0.4)', opacity: 0.9 }, { transform: 'scale(2.1)', opacity: 0 }], { duration: 850, delay: 60, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'both' });
    else if (kind === 'glowfade') A(el, [{ opacity: 0 }, { opacity: 0.75, offset: 0.35 }, { opacity: 0 }], { duration: 650, fill: 'both' });
    else if (kind === 'spark') {
      const dx = Number(el.dataset.dx),
        dy = Number(el.dataset.dy);
      A(el, [
        { transform: 'translate(0px, 0px) scale(0.3)', opacity: 0 },
        { transform: `translate(${dx * 0.45}px, ${dy * 0.45}px) scale(1)`, opacity: 1, offset: 0.3 },
        { transform: `translate(${dx}px, ${dy - 3}px) scale(0.5)`, opacity: 0 },
      ], { duration: 950, delay, easing: 'cubic-bezier(.2,.6,.35,1)', fill: 'both' });
    } else if (kind === 'drop') {
      const fall = Number(el.dataset.fall);
      A(el, [
        { transform: `translate(0px, ${-fall}px) scale(0.8, 1)`, opacity: 0 },
        { transform: `translate(0px, ${-fall * 0.7}px) scale(0.8, 1)`, opacity: 1, offset: 0.25 },
        { transform: 'translate(0px, 0px) scale(1.1, 0.8)', opacity: 1, offset: 0.92 },
        { transform: 'translate(0px, 1px) scale(1.4, 0.4)', opacity: 0 },
      ], { duration: 560, delay, easing: 'cubic-bezier(.5,0,.9,.6)', fill: 'both' });
    } else if (kind === 'splash') A(el, [{ transform: 'scale(0.2)', opacity: 0.85 }, { transform: 'scale(1.5)', opacity: 0 }], { duration: 480, delay, easing: 'ease-out', fill: 'both' });
  }
  const b = svg.querySelector(`[data-b="${CSS.escape(fx.branch)}"]`);
  const t = svg.querySelector(`[data-t="${CSS.escape(fx.branch)}"]`);
  const orn = t?.querySelector(':scope > .gt-orn > .gt-orn-in');
  if (still) {
    A(b, [{ opacity: 0.3 }, { opacity: 1 }], { duration: 450, easing: 'ease-out' });
    A(t, [{ opacity: 0.3 }, { opacity: 1 }], { duration: 450, easing: 'ease-out' });
  }
  else if (fx.kind === 'stufe') A(orn, [{ transform: 'scale(1)' }, { transform: 'scale(1.5)', offset: 0.3 }, { transform: 'scale(0.92)', offset: 0.7 }, { transform: 'scale(1)' }], { duration: 900, delay: 100, easing: 'ease-out' });
  else if (fx.kind === 'spross') A(orn, [{ transform: 'scale(0)' }, { transform: 'scale(1.3)', offset: 0.65 }, { transform: 'scale(1)' }], { duration: 600, delay: 1000, easing: 'ease-out', fill: 'backwards' });
  else if (fx.kind === 'gegossen') {
    const drop = t?.querySelector(':scope > .gt-drop-at > .gt-drop');
    A(drop, [{ transform: 'translate(0px, 0px) scale(1)', opacity: 1 }, { transform: 'translate(0px, 3px) scale(1.25)', opacity: 0 }], { duration: 450, delay: 300, easing: 'ease-in', fill: 'forwards' });
  }
  return out;
}

/* ---------- Komponente ---------- */

export function GrowthTree({ model, events, onEventsPlayed, onSelect, selected, size = 'large', reducedMotion }: GrowthTreeProps) {
  const large = size !== 'small';
  const view = large ? VIEW.large : VIEW.small;
  const layout = useMemo(() => layoutTree(model, view), [model, view]);
  const prefersStill = usePrefersReducedMotion();
  const still = !!reducedMotion || prefersStill;
  const uid = 'gt' + useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const svgRef = useRef<SVGSVGElement>(null);
  const figRef = useRef<HTMLElement>(null);
  const playedRef = useRef(onEventsPlayed);
  useLayoutEffect(() => {
    playedRef.current = onEventsPlayed;
  });

  // Ereignisse: bei neuem Inhalt von vorn abspielen (abgeleiteter Zustand, damit der Endzustand nie kurz aufblitzt)
  const evKey = events?.length ? JSON.stringify(events) : '';
  const [seenKey, setSeenKey] = useState('');
  const [play, setPlay] = useState<Play | null>(null);
  if (evKey !== seenKey) {
    setSeenKey(evKey);
    setPlay(evKey ? { list: events!.slice(), step: -1, run: (play?.run ?? 0) + 1 } : null);
  }

  useEffect(() => {
    if (!play) return;
    const cur = play.step >= 0 ? play.list[play.step] : null;
    const valid = !!cur && !!layout.index[cur.branch] && cur.kind in STEP_MS;
    const ms = play.step < 0 ? LEAD_MS : valid ? (still ? STEP_MS_STILL : STEP_MS[cur!.kind]) + GAP_MS : 0;
    const t = setTimeout(() => {
      if (play.step + 1 < play.list.length) setPlay({ ...play, step: play.step + 1 });
      else {
        setPlay(null);
        playedRef.current?.();
      }
    }, ms);
    return () => clearTimeout(t);
  }, [play, layout, still]);

  const disp = useMemo(() => displayStates(layout, play), [layout, play]);
  const fx = play && play.step >= 0 && layout.index[play.list[play.step]?.branch] && play.list[play.step].kind in STEP_MS ? play.list[play.step] : null;
  const before = useMemo(() => (play && play.step >= 0 ? displayStates(layout, { ...play, step: play.step - 1 }) : null), [layout, play]);
  const pending = useMemo(() => {
    const out: Record<string, Set<GrowthEvent['kind']>> = {};
    if (play) for (let i = Math.max(0, play.step); i < play.list.length; i++) (out[play.list[i].branch] ??= new Set()).add(play.list[i].kind);
    return out;
  }, [play]);
  const sigs = useMemo(() => branchSigs(layout, disp, fx, pending, before), [layout, disp, fx, pending, before]);
  const stepKey = play ? `${play.run}:${play.step}` : '';

  useLayoutEffect(() => {
    const svg = svgRef.current;
    if (!svg || !fx) return;
    const anims = runAnimations(svg, fx, still);
    return () => anims.forEach((a) => a.cancel());
    // nur einmal je Schritt
  }, [stepKey]);

  // außerhalb des Bildes ruhen die Dauerbewegungen (Ereignisse laufen über eigene Animationen weiter)
  const [offscreen, setOffscreen] = useState(false);
  useEffect(() => {
    const el = figRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => setOffscreen(!entries[entries.length - 1].isIntersecting), { rootMargin: '80px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  // flatternde Blätter je Ast, damit große Bäume flüssig bleiben (klein: keine Dauerbewegung, siehe CSS)
  const flutter = large ? Math.max(1, Math.floor(FLUTTER_BUDGET / Math.max(1, layout.branches.length))) : 0;

  // Hover und Fokus
  const [hover, setHover] = useState<string | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const hot = large ? (hover ?? focus) : null;
  const hotGeo = hot ? layout.index[hot] : undefined;
  const marks = [selected, hot].filter((id, i, a): id is string => !!id && !!layout.index[id] && a.indexOf(id) === i && !disp[id]?.absent);

  const golds = layout.branches.filter((g) => disp[g.id]?.stage === 'gold' && !disp[g.id].absent);
  const summary = useMemo(() => treeSummary(model), [model]);
  const interactive = large || !!onSelect;
  const tipHits = useMemo(() => {
    if (!interactive) return [];
    const vis = layout.branches.filter((g) => !disp[g.id]?.absent);
    return vis.map((g) => {
      let dmin = Infinity;
      for (const o of vis) if (o !== g) dmin = Math.min(dmin, Math.hypot(o.tip.x - g.tip.x, o.tip.y - g.tip.y));
      const r = Math.max(2, Math.min(Math.max(g.orn * 2.2, 9), dmin / 2 - 0.5));
      return { id: g.id, x: g.tip.x, y: g.tip.y, r: r2(r) };
    });
  }, [interactive, layout, disp]);

  const li = (id: string): ReactNode => {
    const g = layout.index[id];
    return (
      <li key={id}>
        {branchSummary(g.branch)}
        {g.children.length > 0 && <ul>{g.children.map(li)}</ul>}
      </li>
    );
  };

  return (
    <figure ref={figRef} className={`gt gt--${large ? 'large' : 'small'}${still ? ' gt--still' : ''}${play ? ' is-playing' : ''}${offscreen ? ' is-offscreen' : ''}`} style={{ aspectRatio: `${layout.width} / ${layout.height}` }}>
      <svg ref={svgRef} className="gt-svg" viewBox={`0 0 ${layout.width} ${layout.height}`} role="img" aria-label={summary}>
        <defs>
          <radialGradient id={`${uid}-sky`}>
            <stop offset="0" className="gt-sky-0" />
            <stop offset="0.62" className="gt-sky-1" />
            <stop offset="1" className="gt-sky-2" />
          </radialGradient>
          <radialGradient id={`${uid}-halo`}>
            <stop offset="0" className="gt-halo-0" />
            <stop offset="0.45" className="gt-halo-1" />
            <stop offset="1" className="gt-halo-2" />
          </radialGradient>
          <radialGradient id={`${uid}-burst`}>
            <stop offset="0" className="gt-burst-0" />
            <stop offset="0.35" className="gt-burst-1" />
            <stop offset="1" className="gt-burst-2" />
          </radialGradient>
          <radialGradient id={`${uid}-fruit`} cx="0.36" cy="0.32" r="0.75">
            <stop offset="0" className="gt-fruit-0" />
            <stop offset="0.55" className="gt-fruit-1" />
            <stop offset="1" className="gt-fruit-2" />
          </radialGradient>
        </defs>
        <g className="gt-scene">
          <circle className="gt-sky" cx={layout.crown.x} cy={layout.crown.y} r={layout.crown.r} fill={`url(#${uid}-sky)`} />
          <ellipse className="gt-ground" cx={layout.ground.x} cy={layout.ground.y} rx={layout.ground.rx} ry={layout.ground.ry} />
          <path className="gt-grass" d={grass(layout)} />
        </g>
        <g className="gt-canopy">
          {layout.branches.map((g) => {
            const d = disp[g.id];
            const k = !d || d.absent || d.stage === 'knospe' ? 0 : d.stage === 'lernend' ? 0.45 + 0.4 * d.progress : d.stage === 'bronze' ? 0.9 : 1;
            return g.blobs.map((o, i) => <circle key={g.id + i} className={d?.wilted ? 'is-wilted' : undefined} cx={o.x} cy={o.y} r={r2(o.r * k)} />);
          })}
        </g>
        <g className="gt-halos">
          {golds.map((g) => (
            <g key={g.id} transform={`translate(${g.tip.x} ${g.tip.y})`}>
              <circle className="gt-halo" r={r2(g.orn * 4.6)} fill={`url(#${uid}-halo)`} style={{ '--ph': (hashString(g.id) % 100) / 100 } as CSSProperties} />
            </g>
          ))}
        </g>
        <g className="gt-marks">
          {marks.map((id) => {
            const g = layout.index[id];
            const knospe = disp[id]?.stage === 'knospe';
            return (
              <g key={id} className={`gt-mark${id === selected ? ' is-sel' : ''}${id === hot ? ' is-hot' : ''}`}>
                <path d={knospe ? g.twig : g.bark} />
                <circle cx={g.tip.x} cy={g.tip.y} r={r2(g.orn * 2.1)} />
              </g>
            );
          })}
        </g>
        <TreeLayer layout={layout} disp={disp} fx={fx} pending={pending} large={large} uid={uid} before={before} flutter={flutter} sigs={sigs} part="holz" />
        <TreeLayer layout={layout} disp={disp} fx={fx} pending={pending} large={large} uid={uid} before={before} flutter={flutter} sigs={sigs} part="zier" />
        {fx && <FxLayer key={stepKey} layout={layout} fx={fx} uid={uid} still={still} step={stepKey} />}
      </svg>
      {interactive && (
        <svg className="gt-hit" viewBox={`0 0 ${layout.width} ${layout.height}`} role={large ? 'group' : undefined} aria-label={large ? `Varianten von ${model?.name || 'der Eröffnung'}` : undefined} aria-hidden={large ? undefined : true}>
          {layout.branches
            .filter((g) => !disp[g.id]?.absent)
            .map((g) => {
              const label = branchSummary({ ...g.branch, stage: disp[g.id].stage, progress: disp[g.id].progress });
              return (
                <g
                  key={g.id}
                  className="gt-hit-b"
                  data-hit={g.id}
                  tabIndex={large ? 0 : undefined}
                  role={large ? (onSelect ? 'button' : 'img') : undefined}
                  aria-label={large ? label : undefined}
                  aria-pressed={large && onSelect ? g.id === selected : undefined}
                  onPointerEnter={large ? () => setHover(g.id) : undefined}
                  onPointerLeave={large ? () => setHover((h) => (h === g.id ? null : h)) : undefined}
                  onFocus={large ? () => setFocus(g.id) : undefined}
                  onBlur={large ? () => setFocus((f) => (f === g.id ? null : f)) : undefined}
                  onClick={onSelect ? () => onSelect(g.id) : undefined}
                  onKeyDown={
                    large && onSelect
                      ? (e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onSelect(g.id);
                          }
                        }
                      : undefined
                  }
                >
                  <path d={g.line} style={{ strokeWidth: g.hit }} />
                </g>
              );
            })}
          {/* Spitzen obenauf und ohne Überlappung: so ist jeder Ast mit der Maus erreichbar, auch wenn spätere Äste ihn kreuzen */}
          <g className="gt-hit-tips" aria-hidden="true">
            {tipHits.map(({ id, x, y, r }) => (
              <circle
                key={id}
                className="gt-hit-tip"
                data-hit={id}
                cx={x}
                cy={y}
                r={r}
                onPointerEnter={large ? () => setHover(id) : undefined}
                onPointerLeave={large ? () => setHover((h) => (h === id ? null : h)) : undefined}
                onClick={onSelect ? () => onSelect(id) : undefined}
              />
            ))}
          </g>
        </svg>
      )}
      {hotGeo && (
        <Tip g={hotGeo} d={disp[hotGeo.id]} layout={layout} />
      )}
      <ul className="gt-sr">{layout.roots.map(li)}</ul>
    </figure>
  );
}

function Tip({ g, d, layout }: { g: BranchGeo; d: Disp; layout: TreeLayout }) {
  const x = g.tip.x / layout.width;
  const y = g.tip.y / layout.height;
  const below = y < 0.3;
  const shift = x < 0.2 ? '-14%' : x > 0.8 ? '-86%' : '-50%';
  const due = d.wilted ? Math.max(1, g.branch.due) : 0;
  return (
    <div className={`gt-tip${below ? ' is-below' : ''}`} aria-hidden="true" style={{ left: `${x * 100}%`, top: `${y * 100}%`, '--shift': shift } as CSSProperties}>
      <strong>{g.branch.name}</strong>
      <span className={`gt-tip-stage gt-tip-stage--${d.stage}`}>
        {STAGE_NAME[d.stage]} · {progressText(d)}
      </span>
      <span className={due > 0 ? 'gt-tip-due is-due' : 'gt-tip-due'}>{dueText(due)}</span>
    </div>
  );
}

/** ein paar Grashalme am Stammfuß */
function grass(layout: TreeLayout): string {
  const { x, y, rx } = layout.ground;
  const rnd = seeded(hashString('gras' + layout.branches.length));
  let d = '';
  const n = Math.round(Math.min(14, 6 + rx / 12));
  for (let i = 0; i < n; i++) {
    const gx = x + (rnd() - 0.5) * rx * 1.7;
    const h = 3 + rnd() * 5;
    const lean = (rnd() - 0.5) * 4;
    d += `M${r2(gx - 1)} ${r2(y)}Q${r2(gx + lean * 0.3)} ${r2(y - h * 0.6)} ${r2(gx + lean)} ${r2(y - h)}Q${r2(gx + lean * 0.2 + 0.6)} ${r2(y - h * 0.5)} ${r2(gx + 1)} ${r2(y)}Z`;
  }
  return d;
}
