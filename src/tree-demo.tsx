/*
 * Vorschau des Wachstumsbaums, nur im Entwicklungsserver: http://localhost:<port>/tree.html
 * (vite build baut nur index.html). Beispielbäume mit 3, 15, 40 und 80 Ästen, alle Stufen,
 * fällige Äste, Knöpfe für jedes Ereignis und eine Vorschau mit ruhiger Bewegung.
 */
import { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { STAGES, STAGE_NAME, type Branch, type GrowthEvent, type Stage, type TreeModel } from './lib/growth';
import type { Priority } from './lib/pack';
import { branchSummary, hashString, seeded } from './lib/treeLayout';
import { GrowthTree } from './ui/GrowthTree';

type Spec = [id: string, parent: string | null, name: string, fork: number, plies: number, prio: Priority, stage?: Stage, progress?: number, due?: number];

const mk = (packId: string, name: string, specs: Spec[]): TreeModel => ({
  packId,
  name,
  branches: specs.map(([id, parent, n, fork, plies, priority, stage = 'knospe', progress = 0, due = 0]) => ({ id, parent, name: n, fork, plies, priority, stage, progress, due, size: Math.ceil(plies / 2) })),
});

const london = mk('london', 'Londoner System', [
  ['haupt', null, 'Londoner System: Hauptvariante', 0, 14, 1, 'silber', 0.55],
  ['kid', 'haupt', 'Königsindischer Aufbau', 3, 12, 1, 'lernend', 0.4, 2],
  ['c5', 'haupt', 'Früher Angriff mit …c5', 4, 11, 2, 'gold', 1],
]);

const caro = mk('caro-kann', 'Caro-Kann', [
  ['klassisch', null, 'Klassische Variante 4…Lf5', 0, 20, 1, 'gold', 1],
  ['vorstoss', 'klassisch', 'Vorstoßvariante 3.e5', 4, 16, 1, 'silber', 0.7, 3],
  ['short', 'vorstoss', 'Short-System 4.Sf3', 7, 16, 2, 'bronze', 0.3],
  ['tal', 'vorstoss', 'Tal-Variante 4.h4', 7, 13, 3, 'knospe'],
  ['bayonett', 'vorstoss', 'Bajonett 4.g4', 7, 12, 3, 'lernend', 0.2],
  ['abtausch', 'klassisch', 'Abtauschvariante 3.exd5', 4, 14, 1, 'bronze', 0.8],
  ['panow', 'abtausch', 'Panow-Angriff 4.c4', 7, 18, 2, 'lernend', 0.6, 1],
  ['zweispringer', 'klassisch', 'Zwei-Springer-Variante', 3, 14, 2, 'knospe'],
  ['fantasy', 'klassisch', 'Fantasy-Variante 3.f3', 4, 12, 2, 'lernend', 0.15],
  ['karpow', 'klassisch', 'Karpow-Variante 4…Sd7', 7, 16, 1, 'silber', 0.3],
  ['bronstein', 'klassisch', 'Bronstein-Larsen 4…Sf6 5…gxf6', 7, 14, 3, 'knospe'],
  ['hauptzug', 'klassisch', 'Hauptlinie 6.h4 h6 7.Sf3', 11, 22, 1, 'bronze', 0.5, 2],
  ['lf4', 'hauptzug', 'Abspiel mit 11.Lf4', 19, 26, 2, 'lernend', 0.35],
  ['tartakower', 'karpow', 'Tartakower-Idee', 10, 18, 3, 'knospe'],
  ['zweisprlg4', 'zweispringer', 'Zwei Springer 3…Lg4', 5, 13, 2, 'bronze', 0.1, 4],
]);

/** größere Bäume: echte Hauptvarianten, darunter erzeugte Abspiele */
/**
 * Erzeugt einen Vorschau-Baum. ausgewogen: wie ein echtes Repertoire mit mehreren Hauptvarianten, keine davon
 * trägt mehr als etwa ein Viertel der Äste. Sonst wachsen neue Äste bevorzugt an frühen Ästen (ein schiefer Baum).
 */
function generated(packId: string, name: string, count: number, top: string[], seed = 7, ausgewogen = false): TreeModel {
  const r = seeded(hashString(packId) + seed);
  const specs: Spec[] = [['stamm', null, top[0] ?? 'Hauptvariante', 0, 22, 1]];
  const plies = new Map<string, [number, number]>([['stamm', [0, 22]]]);
  // Hauptvarianten (Kinder des Stamms) und ihre Äste
  const mains = Math.max(top.length - 1, Math.round(Math.sqrt(count) * 1.1));
  const groups: string[][] = [];
  for (let i = 1; i < count; i++) {
    const ids = [...plies.keys()];
    let parent: string;
    if (i < top.length || (ausgewogen && groups.length < mains)) parent = 'stamm';
    else if (ausgewogen) {
      // in eine der kleineren Hauptvarianten, dort flach oder als Kette
      const order = groups.map((g, k) => [g.length + r() * 2.5, k] as const).sort((a, b) => a[0] - b[0]);
      const g = groups[order[Math.floor(Math.pow(r(), 2) * Math.min(3, order.length))][1]];
      parent = g[Math.floor(Math.pow(r(), 1.3) * g.length)];
    }
    // flache Bäume bevorzugen, aber auch tiefere Ketten
    else parent = ids[Math.floor(Math.pow(r(), 1.6) * ids.length)];
    const [pf, pp] = plies.get(parent)!;
    const fork = Math.min(pp - 1, pf + 1 + Math.floor(r() * Math.max(1, pp - pf - 2)));
    const len = fork + 4 + Math.floor(r() * 12);
    const id = `v${i}`;
    plies.set(id, [fork, len]);
    if (parent === 'stamm') groups.push([id]);
    else groups.find((g) => g.includes(parent))?.push(id);
    const x = r();
    const stage: Stage = x < 0.28 ? 'knospe' : x < 0.52 ? 'lernend' : x < 0.72 ? 'bronze' : x < 0.88 ? 'silber' : 'gold';
    const due = stage !== 'knospe' && r() < 0.22 ? 1 + Math.floor(r() * 6) : 0;
    const prio = (i < top.length ? (i < 4 ? 1 : 2) : r() < 0.2 ? 1 : r() < 0.6 ? 2 : 3) as Priority;
    specs.push([id, parent, top[i] ?? `${name} – Abspiel ${i}`, fork, len, prio, stage, stage === 'gold' ? 1 : Math.round(r() * 100) / 100, due]);
  }
  specs[0][6] = 'silber';
  specs[0][7] = 0.4;
  return mk(packId, name, specs);
}

const dutch = generated('leningrad', 'Leningrader Holländisch', 40, [
  'Leningrader Hauptvariante 7.Sc3 d6',
  'Hauptlinie 7…De8',
  'System mit 7…c6',
  'Variante mit 7…Sc6',
  'Frühes 4.Sh3',
  'Staunton-Gambit 2.e4',
  'Lf4-System',
  'Lg5-System',
  'Anti-Leningrad 2.Sc3',
  'Weiß spielt 2.g3 ohne c4',
]);

const big = generated('gross', 'Großer Baum', 80, [], 3, true);
// absichtlich einseitig: so wachsen manche echte Repertoires (eine Hauptvariante sehr tief ausgearbeitet)
const schief = generated('gross', 'Schiefer Baum', 80, [], 3);

const stages = mk('stufen', 'Alle Stufen', [
  ['s0', null, 'Stamm', 0, 18, 1, 'silber', 0.5],
  ['k', 's0', 'Knospe (nie geübt)', 2, 10, 2, 'knospe'],
  ['l1', 's0', 'Wächst, 10 %', 3, 12, 2, 'lernend', 0.1],
  ['l2', 's0', 'Wächst, 60 %', 4, 13, 2, 'lernend', 0.6],
  ['b', 's0', 'Bronze', 6, 14, 1, 'bronze', 0.3],
  ['s', 's0', 'Silber', 8, 15, 1, 'silber', 0.75],
  ['g', 's0', 'Gold', 10, 16, 1, 'gold', 1],
  ['lw', 's0', 'Wächst, welk', 12, 18, 3, 'lernend', 0.5, 2],
  ['bw', 's0', 'Bronze, welk', 13, 18, 2, 'bronze', 0.4, 1],
  ['gw', 's0', 'Gold, welk', 14, 20, 2, 'gold', 1, 5],
]);

const chain = mk('kette', 'Tiefe Kette', Array.from({ length: 12 }, (_, i): Spec => [`c${i}`, i ? `c${i - 1}` : null, `Kettenglied ${i + 1}`, i * 2, i * 2 + 6, ((i % 3) + 1) as Priority, STAGES[i % 5], 0.5, i % 7 === 3 ? 2 : 0]));

const MODELS: Record<string, TreeModel> = { london, caro, dutch, big, schief, stages, chain };
const LABEL: Record<string, string> = { london: '3 Äste', caro: '15 Äste', dutch: '40 Äste', big: '80 Äste', schief: '80 schief', stages: 'Alle Stufen', chain: 'Tiefe Kette' };

const next = (s: Stage): Stage => STAGES[Math.min(STAGES.length - 1, STAGES.indexOf(s) + 1)];

function Demo() {
  const [models, setModels] = useState(MODELS);
  const [key, setKey] = useState(() => new URLSearchParams(location.search).get('m') ?? 'caro');
  const [size, setSize] = useState<'large' | 'small'>(() => (new URLSearchParams(location.search).get('size') === 'small' ? 'small' : 'large'));
  const [still, setStill] = useState(false);
  const [selected, setSelected] = useState<string | undefined>();
  const [events, setEvents] = useState<GrowthEvent[]>([]);
  const [log, setLog] = useState<string[]>([]);
  const model = models[key];
  const sel = model.branches.find((b) => b.id === selected);

  const update = (patch: Record<string, Partial<Branch>>, ev: GrowthEvent[]) => {
    setModels((m) => ({ ...m, [key]: { ...m[key], branches: m[key].branches.map((b) => (patch[b.id] ? { ...b, ...patch[b.id] } : b)) } }));
    setEvents(ev);
    setLog((l) => [`${new Date().toLocaleTimeString('de-DE')}: ${ev.map((e) => `${e.kind} ${e.branch}${e.to ? ` → ${e.to}` : ''}`).join(', ')}`, ...l].slice(0, 6));
  };
  const pick = (ok: (b: Branch) => boolean, avoid: string[] = []) => (sel && ok(sel) && !avoid.includes(sel.id) ? sel : model.branches.find((b) => ok(b) && !avoid.includes(b.id)));

  const trigger = (kind: GrowthEvent['kind'] | 'alle') => {
    if (kind === 'spross') {
      const b = pick((b) => b.stage === 'knospe') ?? pick(() => true)!;
      update({ [b.id]: { stage: 'lernend', progress: 0.35, due: 0 } }, [{ branch: b.id, kind: 'spross', from: 'knospe', to: 'lernend' }]);
    } else if (kind === 'stufe') {
      const b = pick((b) => b.stage !== 'gold' && b.stage !== 'knospe') ?? pick((b) => b.stage !== 'gold')!;
      if (!b) return;
      update({ [b.id]: { stage: next(b.stage), progress: 0.15 } }, [{ branch: b.id, kind: 'stufe', from: b.stage, to: next(b.stage) }]);
    } else if (kind === 'gegossen') {
      const b = pick((b) => b.due > 0) ?? pick((b) => b.stage !== 'knospe')!;
      update({ [b.id]: { due: 0 } }, [{ branch: b.id, kind: 'gegossen' }]);
    } else {
      const a = pick((b) => b.stage === 'knospe');
      const s = pick((b) => b.stage !== 'gold' && b.stage !== 'knospe', a ? [a.id] : []);
      const w = pick((b) => b.due > 0, [a?.id ?? '', s?.id ?? '']);
      const patch: Record<string, Partial<Branch>> = {};
      const ev: GrowthEvent[] = [];
      if (a) {
        patch[a.id] = { stage: 'lernend', progress: 0.3 };
        ev.push({ branch: a.id, kind: 'spross', from: 'knospe', to: 'lernend' });
      }
      if (s) {
        patch[s.id] = { stage: next(s.stage), progress: 0.1 };
        ev.push({ branch: s.id, kind: 'stufe', from: s.stage, to: next(s.stage) });
      }
      if (w) {
        patch[w.id] = { ...patch[w.id], due: 0 };
        ev.push({ branch: w.id, kind: 'gegossen' });
      }
      update(patch, ev);
    }
  };
  // für automatische Tests
  (window as unknown as { __tree: unknown }).__tree = { trigger, setKey, setSize, setStill, setSelected, models, key, events, log };

  const small = useMemo(() => Object.keys(MODELS), []);
  return (
    <main className="demo">
      <style>{css}</style>
      <header>
        <h1>Wachstumsbaum <small>Vorschau, nur Entwicklung</small></h1>
        <div className="demo-row" role="group" aria-label="Beispielbaum">
          {Object.keys(MODELS).map((k) => (
            <button key={k} className={k === key ? 'on' : ''} aria-pressed={k === key} onClick={() => (setKey(k), setSelected(undefined), setEvents([]))}>
              {LABEL[k]}
            </button>
          ))}
        </div>
        <div className="demo-row">
          <button aria-pressed={size === 'large'} className={size === 'large' ? 'on' : ''} onClick={() => setSize('large')}>Groß</button>
          <button aria-pressed={size === 'small'} className={size === 'small' ? 'on' : ''} onClick={() => setSize('small')}>Klein</button>
          <label><input type="checkbox" checked={still} onChange={(e) => setStill(e.target.checked)} /> Ruhige Bewegung (reduced motion)</label>
          <button onClick={() => { const d = document.documentElement; d.dataset.theme = d.dataset.theme === 'dark' ? 'light' : 'dark'; }}>Hell/Dunkel</button>
        </div>
        <div className="demo-row" role="group" aria-label="Ereignisse">
          <button onClick={() => trigger('spross')}>Spross</button>
          <button onClick={() => trigger('stufe')}>Stufe</button>
          <button onClick={() => trigger('gegossen')}>Gießen</button>
          <button onClick={() => trigger('alle')}>Alle nacheinander</button>
        </div>
      </header>
      <div className="demo-main">
        <section className="demo-tree">
          <GrowthTree model={model} events={events} onEventsPlayed={() => { setEvents([]); setLog((l) => ['onEventsPlayed()', ...l].slice(0, 6)); }} onSelect={setSelected} selected={selected} size={size} reducedMotion={still} />
        </section>
        <aside className="demo-side">
          <h2>{model.name}</h2>
          <p>{sel ? branchSummary(sel) : 'Ast anklicken oder mit Tab auswählen.'}</p>
          {sel && <p className="muted">Priorität {sel.priority}, Abzweig bei Halbzug {sel.fork}, {sel.plies} Halbzüge, Stufe {STAGE_NAME[sel.stage]}</p>}
          <ol className="demo-log" data-log>{log.map((l, i) => <li key={i}>{l}</li>)}</ol>
        </aside>
      </div>
      <h2>Klein (Übersichtskarten)</h2>
      <div className="demo-cards">
        {small.map((k) => (
          <div key={k} className="demo-card">
            <GrowthTree model={models[k]} size="small" onSelect={() => setKey(k)} reducedMotion={still} />
            <span>{models[k].name}</span>
          </div>
        ))}
      </div>
    </main>
  );
}

const css = `
.demo { max-width: 1200px; margin: 0 auto; padding: 1rem; display: grid; gap: 1rem; }
.demo header { display: grid; gap: .6rem; }
.demo-row { display: flex; flex-wrap: wrap; gap: .4rem; align-items: center; }
.demo button { font: inherit; padding: .3rem .7rem; border-radius: 6px; border: 1px solid var(--line); background: var(--surface); color: var(--ink); cursor: pointer; }
.demo button.on { background: var(--accent); color: var(--accent-ink); border-color: var(--accent); }
.demo-main { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); gap: 1rem; align-items: start; }
@media (max-width: 860px) { .demo-main { grid-template-columns: 1fr; } }
.demo-tree { background: var(--surface); border: 1px solid var(--line); border-radius: 12px; padding: .5rem; }
.demo-side { display: grid; gap: .5rem; }
.demo-log { font-size: .8rem; color: var(--muted); padding-left: 1.2rem; }
.demo-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: .8rem; }
.demo-card { background: var(--surface); border: 1px solid var(--line); border-radius: 12px; padding: .4rem; display: grid; justify-items: center; gap: .2rem; font-size: .85rem; }
`;

createRoot(document.getElementById('root')!).render(<Demo />);
