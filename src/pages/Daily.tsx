import { useEffect, useMemo, useState } from 'react';
import type { Pack } from '../lib/pack';
import { dailyPlan, nextFresh, packCourse, type DailyPlan } from '../lib/repertoire';
import { useStore } from '../lib/store';
import { loadPuzzles, pickPuzzles, type Puzzle, type PuzzleSet } from '../lib/puzzles';
import { PuzzleRun } from '../train/PuzzleRun';
import { TrapRun } from '../train/TrapRun';
import { CardSession } from '../train/CardSession';
import { LineRun } from '../train/LineRun';
import { Prose } from '../ui/bits';
import { href } from '../ui/router';
import { StreakBadge, useRound } from './Home';

type Plan = DailyPlan;

type Step = 'due' | 'learn' | 'test' | 'done';

/** Drei Bonusrätsel nach der Runde, reihum aus den Eröffnungen mit Rätseln */
function useBonus(packs: Pack[]): { pack: Pack; set: PuzzleSet; queue: Puzzle[] } | null {
  const recs = useStore((s) => s.progress.puz);
  const elo = useStore((s) => s.progress.puzElo);
  const [sets, setSets] = useState<{ pack: Pack; set: PuzzleSet }[]>([]);
  useEffect(() => {
    let live = true;
    void Promise.all(packs.map(async (pack) => ({ pack, set: await loadPuzzles(pack.id) }))).then((all) => {
      if (live) setSets(all.filter((x): x is { pack: Pack; set: PuzzleSet } => Boolean(x.set)));
    });
    return () => {
      live = false;
    };
    // nur beim Öffnen
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return useMemo(() => {
    if (!sets.length) return null;
    const day = Math.floor(Date.now() / 86400e3);
    for (let k = 0; k < sets.length; k++) {
      const { pack, set } = sets[(day + k) % sets.length];
      const queue = pickPuzzles(set, recs, elo, 3);
      if (queue.length) return { pack, set, queue };
    }
    return null;
    // Auswahl einmal festlegen, sobald die Rätsel geladen sind
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sets]);
}

export function Daily() {
  const { active: packs, paused } = useRound();
  const cards = useStore((s) => s.cards);
  // Die Runde wird beim Öffnen festgelegt und ändert sich beim Üben nicht mehr
  const [plan] = useState<Plan>(() => dailyPlan(packs, cards, undefined, paused));
  const steps = useMemo<Step[]>(() => [...(plan.due.length ? (['due'] as const) : []), ...(plan.fresh ? (['learn', 'test'] as const) : []), 'done'], [plan]);
  const [at, setAt] = useState(0);
  const step = steps[at];
  const next = () => setAt((a) => Math.min(a + 1, steps.length - 1));
  const course = useMemo(() => (plan.fresh ? packCourse(plan.fresh.pack) : null), [plan]);
  const bonus = useBonus(packs);
  const [puzzles, setPuzzles] = useState<'no' | 'run' | 'done'>('no');
  // Eine noch nicht gesammelte Falle als zweiter Bonus, reihum aus den Eröffnungen
  const collected = useStore((s) => s.progress.traps);
  const saveProgress = useStore((s) => s.saveProgress);
  const logActivity = useStore((s) => s.logActivity);
  const [trapRun, setTrapRun] = useState<'no' | 'run' | 'done'>('no');
  const [trap] = useState(() => {
    const day = Math.floor(Date.now() / 86400e3);
    for (let k = 0; k < packs.length; k++) {
      const pack = packs[(day + k) % packs.length];
      const t = pack.traps.find((x) => !collected.includes(`${pack.id}|${x.id}`));
      if (t) return { pack, t };
    }
    return null;
  });

  if (!packs.length && paused.length)
    return (
      <p className="empty">
        Alle deine Eröffnungen haben gerade Pause. <a href={href('')}>Im Repertoire einschalten</a>
      </p>
    );
  if (!packs.length)
    return (
      <p className="empty">
        Wähle zuerst deine Eröffnungen. <a href={href('start')}>Eröffnungen wählen</a>
      </p>
    );
  if (step === 'due') return <CardSession queue={plan.due} intro="tagesrunde" title="Tagesrunde: Wiederholen" crumb={<a href={href('')}>Repertoire</a>} onFinish={next} finishLabel={plan.fresh ? 'Weiter zur neuen Variante' : 'Runde abschließen'} />;
  if ((step === 'learn' || step === 'test') && plan.fresh && course) {
    const i = plan.fresh.pack.lines.indexOf(plan.fresh.line);
    return (
      <>
        {step === 'learn' && (
          <p className="note">
            Neue Variante aus <b>{plan.fresh.pack.name}</b>: Spiel sie mit den Pfeilen nach, danach fragt die App sie ohne Hilfe ab.
          </p>
        )}
        <LineRun key={step} course={course} index={i} learn={step === 'learn'} onTest={() => setAt(steps.indexOf('test'))} onClose={() => setAt(steps.indexOf('done'))} />
      </>
    );
  }
  if (trapRun === 'run' && trap) {
    const key = `${trap.pack.id}|${trap.t.id}`;
    return (
      <TrapRun
        trap={trap.t}
        side={trap.pack.side}
        collected={false}
        onResult={(r) => {
          void logActivity(1);
          const now = useStore.getState().progress.traps;
          if (r.ok && !now.includes(key)) void saveProgress({ traps: [...now, key] });
        }}
        onClose={() => setTrapRun('done')}
      />
    );
  }
  if (puzzles === 'run' && bonus) return <PuzzleRun set={bonus.set} queue={bonus.queue} title={`Bonus: ${bonus.pack.name}`} onFinish={() => setPuzzles('done')} finishLabel="Zurück zur Runde" />;
  const nothing = !plan.due.length && !plan.fresh;
  const more = nextFresh(packs, cards);
  return (
    <section className="daily done-round">
      <h1>{nothing ? 'Heute ist alles gegossen' : 'Runde geschafft!'}</h1>
      <StreakBadge />
      {!nothing && (
        <ul className="lines">
          {plan.due.length > 0 && <li>{plan.due.length} Stellungen wiederholt</li>}
          {plan.fresh && (
            <li>
              Neue Variante: <Prose text={plan.fresh.line.name} />
            </li>
          )}
        </ul>
      )}
      <p className="muted">{nothing ? 'Keine Wiederholung ist fällig und alle Varianten sind begonnen. Morgen geht es weiter.' : 'Schau dir an, wie dein Baum gewachsen ist.'}</p>
      <div className="row">
        <a className="button primary big" href={href('')}>
          Zum Baum
        </a>
        {trap && trapRun === 'no' && (
          <button className="big" onClick={() => setTrapRun('run')}>
            Bonus: Falle „<Prose text={trap.t.name} />“ sammeln
          </button>
        )}
        {bonus && puzzles === 'no' && (
          <button className="big" onClick={() => setPuzzles('run')}>
            Bonus: 3 Rätsel aus {bonus.pack.name}
          </button>
        )}
        {more && (
          <a className="button ghost" href={href('repertoire', more.pack.id)}>
            Noch eine Variante: <Prose text={more.line.name} />
          </a>
        )}
      </div>
    </section>
  );
}
