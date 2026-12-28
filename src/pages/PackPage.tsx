import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { needsArrows } from '../lib/arrows';
import { START, lineText, moveLabel } from '../lib/chess';
import { STAGE_NAME } from '../lib/growth';
import { PRIORITY_NAME, type Pack } from '../lib/pack';
import { SLOT_NAME, indexPack, lineState, nextLine, packCourse, packSummary, plain, slotOf, treeModel } from '../lib/repertoire';
import { cardFor, isDue } from '../lib/srs';
import { replacedPack, useStore } from '../lib/store';
import { CardSession } from '../train/CardSession';
import { PuzzleRun } from '../train/PuzzleRun';
import { Sparring } from '../train/Sparring';
import { TrapRun } from '../train/TrapRun';
import { QuizRun } from '../train/QuizRun';
import { quizQuestions, quizRound, type QuizQuestion } from '../lib/quiz';
import { loadClub } from '../lib/club';
import type { ClubStats, SparringResult } from '../lib/sparring';
import { loadPuzzles, pickPuzzles, puzzleStats, type Puzzle, type PuzzleSet } from '../lib/puzzles';
import { LineRun } from '../train/LineRun';
import { Prose } from '../ui/bits';
import { GrowthTree } from '../ui/GrowthTree';
import { useGrowth } from '../ui/growth';
import { progressText } from '../lib/treeLayout';
import { Medal, MedalCounts } from '../ui/medal';
import { ModeHelp } from '../ui/ModeInfo';
import { Board } from '../ui/Board';
import { PlanList, usePlan } from '../ui/Replies';
import { href } from '../ui/router';

const ORIGIN: Record<Pack['origin'], string> = { kuratiert: 'ausgearbeitet', basis: 'Grundkurs', automatisch: 'selbst erstellt' };

type Run =
  | { kind: 'line'; i: number; learn: boolean }
  | { kind: 'due' }
  | { kind: 'puzzles'; set: PuzzleSet; queue: Puzzle[] }
  | { kind: 'sparring'; boss: boolean; club?: ClubStats }
  | { kind: 'trap'; i: number }
  | { kind: 'quiz'; questions: QuizQuestion[] };

function TreeSection({ pack, selected, select }: { pack: Pack; selected: string | undefined; select: (id: string) => void }) {
  const { model, events, done } = useGrowth(pack);
  if (!model) return null;
  const up = events.filter((e) => e.kind === 'stufe' || e.kind === 'spross');
  return (
    <section className="tree-section">
      <GrowthTree model={model} events={events} onEventsPlayed={done} onSelect={select} selected={selected} size="large" />
      {up.length > 0 && (
        <p className="celebrate" role="status">
          {up
            .slice(0, 3)
            .map((e) => {
              const name = model.branches.find((b) => b.id === e.branch)?.name ?? '';
              return e.kind === 'spross' ? `Neuer Ast: ${name}` : `${name} ist jetzt ${STAGE_NAME[e.to!]}`;
            })
            .join(' · ')}
          {up.length > 3 && ` und ${up.length - 3} weitere`}
        </p>
      )}
    </section>
  );
}

/** Rätsel aus echten Partien mit dieser Eröffnung */
function Puzzles({ pack, onRun }: { pack: Pack; onRun: (r: Run) => void }) {
  const [set, setSet] = useState<PuzzleSet | null>(null);
  const recs = useStore((s) => s.progress.puz);
  const elo = useStore((s) => s.progress.puzElo);
  useEffect(() => {
    let live = true;
    void loadPuzzles(pack.id)?.then((x) => live && setSet(x));
    return () => {
      live = false;
    };
  }, [pack.id]);
  if (!set) return null;
  const st = puzzleStats(set, recs);
  return (
    <section className="puzzles">
      <div className="with-help">
        <h2>Rätsel aus deiner Eröffnung</h2>
        <ModeHelp id="raetsel" />
      </div>
      <p className="muted">
        {set.puzzles.length} Stellungen aus echten Partien mit {pack.name}, in denen ein Zug die Partie entscheidet. {st.solved} gelöst
        {st.due > 0 && `, ${st.due} wieder fällig`} · dein Rätselwert {elo}
      </p>
      <button className="primary" disabled={!st.due && !st.fresh} onClick={() => onRun({ kind: 'puzzles', set, queue: pickPuzzles(set, recs, elo, 5) })}>
        {st.due || st.fresh ? '5 Rätsel lösen' : 'Alle Rätsel gelöst'}
      </button>
    </section>
  );
}

/** Äste, die aus deinen Partien entstanden sind: ansehen oder wieder entfernen */
function OwnBranches({ pack, select }: { pack: Pack; select: (id: string) => void }) {
  const extra = useStore((s) => s.progress.extra[pack.id]);
  const remove = useStore((s) => s.removeBranch);
  if (!extra?.length) return null;
  return (
    <section>
      <h2>Äste aus deinen Partien</h2>
      <p className="muted">Diese Varianten sind im Partie-Echo entstanden. Einen entfernten Ast legt die App nicht wieder von selbst an.</p>
      <ul className="own-branches">
        {extra.map((l) => (
          <li key={l.id}>
            <span>
              <b>
                <Prose text={l.name} />
              </b>
              <span className="mv small">{lineText(l.sans)}</span>
            </span>
            <span className="row">
              <button type="button" onClick={() => select(l.id)}>
                Ansehen
              </button>
              <button
                type="button"
                className="ghost"
                onClick={() => {
                  if (confirm(`„${plain(l.name)}“ aus deinem Repertoire entfernen? Der Lernstand dieses Astes geht verloren.`)) void remove(pack.id, l.id);
                }}
              >
                Entfernen
              </button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function LineDetail({ pack, id, onRun }: { pack: Pack; id: string; onRun: (r: Run) => void }) {
  const cards = useStore((s) => s.cards);
  const ix = indexPack(pack);
  const i = ix.lines.findIndex((x) => x.line.id === id);
  const end = i < 0 ? START : ix.lines[i].epds.at(-1)!;
  const v = usePlan(ix.lines[i]?.line, end);
  const drawing = useStore((s) => !!s.arrowing);
  if (i < 0) return null;
  const info = ix.lines[i];
  const l = info.line;
  const st = lineState(info, pack.side, cards);
  const parent = pack.lines.find((x) => x.id === l.parent);
  return (
    <section className="line-detail">
      <div className="row between">
        <div>
          <p className="small muted">
            {PRIORITY_NAME[l.priority]}
            {l.danger && ' · gefährliche Nebenvariante'}
            {l.share !== undefined && ` · kommt in ${Math.round(l.share)} % der Partien`}
            {parent && (
              <>
                {' · zweigt ab von '}
                <Prose text={parent.name} />
              </>
            )}
          </p>
          <h2>
            <Prose text={l.name} />
          </h2>
        </div>
        <Medal stage={st.stage} />
      </div>
      <p className="mv">{lineText(l.sans)}</p>
      <p className="small muted">
        {st.stage === 'knospe'
          ? 'Noch nicht geübt.'
          : `${STAGE_NAME[st.stage]}${st.stage !== 'gold' ? `, ${progressText(st)}` : ''}${st.due ? `. ${st.due} ${st.due === 1 ? 'Stellung ist' : 'Stellungen sind'} fällig` : ''}.`}
      </p>
      <div className="row">
        <button className="primary" onClick={() => onRun({ kind: 'line', i, learn: true })}>
          Lernen
        </button>
        {/* Bleibt am Handy neben dem Knopf, statt allein in die nächste Zeile zu rutschen */}
        <span className="with-help">
          <button onClick={() => onRun({ kind: 'line', i, learn: false })}>Abfragen</button>
          <ModeHelp id={['lernen', 'abfragen']} />
        </span>
        <a className="button ghost" href={href('baum', pack.side, l.sans.join('_'))}>
          Im Zugbaum
        </a>
      </div>
      {v.plan ? (
        <div className="plan-view">
          <div className="board-wrap">
            <Board
              epd={v.board?.epd ?? end}
              side={pack.side}
              last={v.board ? v.board.last : { epd: info.epds.at(-2)!, uci: info.steps.at(-1)!.uci }}
              arrows={v.arrows}
              still
              label="Endstellung der Variante"
            />
          </div>
          <PlanList v={v} />
        </div>
      ) : (
        l.plan && (
          <p>
            <b>Wie es weitergeht:</b> <Prose text={l.plan} />
          </p>
        )
      )}
      {drawing && needsArrows(l) && (l.id.startsWith('echo-') || pack.origin === 'automatisch') && (
        <p className="small muted" role="status">
          Stockfish sucht gerade die Antwortpfeile für diese Variante.
        </p>
      )}
      {l.notes.length > 0 && (
        <>
          <h3>Warum diese Züge</h3>
          <ul className="notes">
            {l.notes.map((n) => (
              <li key={n.ply}>
                <b className="mv">{moveLabel(l.sans[n.ply], n.ply)}</b> <Prose text={n.text} />
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

export function PackPage({ id }: { id: string }) {
  const pack = useStore((s) => s.packs.get(id));
  const ready = useStore((s) => s.ready);
  // Alte Lesezeichen auf einen ersetzten Grundkurs führen zum ausgearbeiteten Paket
  const moved = !pack && ready ? replacedPack(id) : undefined;
  useEffect(() => {
    if (moved) location.replace(href('repertoire', moved));
  }, [moved]);
  const cards = useStore((s) => s.cards);
  const traps = useStore((s) => s.progress.traps);
  const repertoire = useStore((s) => s.settings.repertoire);
  const setRep = useStore((s) => s.setRepertoire);
  const markMissed = useStore((s) => s.markMissed);
  const logActivity = useStore((s) => s.logActivity);
  const saveProgress = useStore((s) => s.saveProgress);
  const [run, setRunState] = useState<Run | null>(null);
  // Nach einer Übung an dieselbe Stelle der Seite zurück (etwa zu den Fallen), beim Start oben beginnen
  // Gemerkt wird der Abschnitt (über seine Überschrift) und wo er stand: Abschnitte darüber laden teils erst später
  const back = useRef<{ y: number; key?: string; top?: number } | null>(null);
  const setRun = (r: Run | null) => {
    if (r && !run) {
      const sec = document.activeElement?.closest('main section') ?? [...document.querySelectorAll('main section')].find((x) => x.getBoundingClientRect().bottom > 120);
      back.current = { y: scrollY, key: sec?.querySelector('h2')?.textContent ?? undefined, top: sec?.getBoundingClientRect().top };
    }
    setRunState(r);
  };
  useLayoutEffect(() => {
    if (run) scrollTo(0, 0);
    else if (back.current) {
      const { y, key, top } = back.current;
      back.current = null;
      scrollTo(0, y);
      const sec = key ? [...document.querySelectorAll('main section')].find((x) => x.querySelector('h2')?.textContent === key) : undefined;
      if (sec && top !== undefined) scrollBy(0, sec.getBoundingClientRect().top - top);
    }
  }, [run]);
  const sparring = async (boss: boolean) => setRun({ kind: 'sparring', boss, club: (await loadClub(pack!.id)) ?? undefined });
  const [round, setRound] = useState(0);
  const [selected, setSelected] = useState<string | undefined>(() => (pack ? (nextLine(pack, cards) ?? pack.lines[0])?.id : undefined));
  const course = useMemo(() => (pack ? packCourse(pack) : null), [pack]);
  if (!pack || !course)
    return (
      <p className="empty">
        Diese Eröffnung gibt es nicht. <a href={href('')}>Zum Repertoire</a>
      </p>
    );
  const ix = indexPack(pack);
  const close = () => {
    setRun(null);
    setRound((r) => r + 1);
  };
  if (run?.kind === 'line') {
    const next = nextLine(pack, cards);
    const ni = next ? pack.lines.indexOf(next) : -1;
    return (
      <LineRun
        key={`${run.i}-${run.learn}`}
        course={course}
        index={run.i}
        learn={run.learn}
        onTest={() => setRun({ kind: 'line', i: run.i, learn: false })}
        onNext={ni >= 0 && ni !== run.i ? () => setRun({ kind: 'line', i: ni, learn: true }) : undefined}
        onClose={close}
      />
    );
  }
  const own = new Set(ix.lines.flatMap((x) => x.own.map((e) => cardFor(cards, pack.side, e, x.moves.get(e)!)?.id ?? '')));
  const due = [...cards.values()].filter((c) => own.has(c.id) && isDue(c));
  if (run?.kind === 'sparring')
    return (
      <Sparring
        pack={pack}
        club={run.club}
        boss={run.boss}
        onClose={close}
        onResult={(r: SparringResult) => {
          void markMissed(
            pack,
            r.misses.map((m) => ({ epd: m.epd, line: m.line, uci: m.expected, san: m.expectedSan })),
          );
          void logActivity(Math.ceil(r.plies / 2));
        }}
      />
    );
  if (run?.kind === 'trap') {
    const t = pack.traps[run.i];
    const key = `${pack.id}|${t.id}`;
    return (
      <TrapRun
        key={t.id}
        trap={t}
        side={pack.side}
        collected={traps.includes(key)}
        onResult={(r) => {
          void logActivity(1);
          if (r.ok && !useStore.getState().progress.traps.includes(key)) void saveProgress({ traps: [...useStore.getState().progress.traps, key] });
        }}
        onNext={run.i + 1 < pack.traps.length ? () => setRun({ kind: 'trap', i: run.i + 1 }) : undefined}
        onClose={close}
      />
    );
  }
  const quiz = () => setRun({ kind: 'quiz', questions: quizRound(pack, 6, new Set(treeModel(pack, cards).branches.filter((b) => b.stage !== 'knospe').map((b) => b.id))) });
  if (run?.kind === 'quiz') return <QuizRun key={run.questions.map((q) => q.kind + q.line.id).join()} pack={pack} questions={run.questions} onAgain={quiz} onFinish={close} finishLabel="Zurück zur Eröffnung" />;
  if (run?.kind === 'puzzles') return <PuzzleRun set={run.set} queue={run.queue} title={`${pack.name}: Rätsel`} onFinish={close} finishLabel="Zurück zur Eröffnung" />;
  if (run?.kind === 'due') return <CardSession queue={due} title={`${pack.name}: Wiederholung`} crumb={<button className="link" onClick={close}>{pack.name}</button>} onFinish={close} />;
  const next = nextLine(pack, cards);
  // Der gewählte Ast kann gerade entfernt worden sein
  const shown = pack.lines.some((l) => l.id === selected) ? selected : (next ?? pack.lines[0])?.id;
  const inRep = repertoire.includes(pack.id);
  const sum = packSummary(treeModel(pack, cards));
  return (
    <>
      <header className="page-head">
        <div>
          <p className="crumb">
            <a href={href('')}>Repertoire</a>
          </p>
          <h1>
            {pack.name} <small>{SLOT_NAME[slotOf(pack)]}</small>
          </h1>
          <p className="muted">
            <span className={`badge origin${pack.origin === 'kuratiert' ? ' curated' : ''}`}>{ORIGIN[pack.origin]}</span> {pack.lines.length} Varianten · <MedalCounts c={sum} />
          </p>
        </div>
        <div className="row">
          {due.length > 0 && (
            <button className="primary big" onClick={() => setRun({ kind: 'due' })}>
              {due.length} {due.length === 1 ? 'Stellung' : 'Stellungen'} gießen
            </button>
          )}
          {next && (
            <button className={due.length ? '' : 'primary big'} onClick={() => setRun({ kind: 'line', i: pack.lines.indexOf(next), learn: true })}>
              Nächste Variante lernen
            </button>
          )}
        </div>
      </header>
      <p className="lead">
        <Prose text={pack.summary} />
      </p>
      <div className="pack-layout">
        <TreeSection key={round} pack={pack} selected={shown} select={setSelected} />
        {shown && <LineDetail pack={pack} id={shown} onRun={setRun} />}
      </div>
      <OwnBranches
        pack={pack}
        select={(id) => {
          setSelected(id);
          document.querySelector('.line-detail')?.scrollIntoView({ block: 'start' });
        }}
      />
      {pack.ideas.length > 0 && (
        <section>
          <h2>Die wichtigsten Ideen</h2>
          <div className="ideas">
            {pack.ideas.map((d, i) => (
              <article key={i} className="idea">
                <h3>
                  <Prose text={d.title} />
                </h3>
                <p>
                  <Prose text={d.text} />
                </p>
              </article>
            ))}
          </div>
        </section>
      )}
      <section className="play">
        <div className="with-help">
          <h2>Im Spiel üben</h2>
          <ModeHelp id="sparring" />
        </div>
        <div className="row">
          <button className="primary" onClick={() => void sparring(false)}>
            Sparring starten
          </button>
          {pack.lines.some((l) => l.danger) && (
            <button onClick={() => void sparring(true)}>Gegen eine gefährliche Nebenvariante</button>
          )}
        </div>
      </section>
      {quizQuestions(pack).length >= 3 && (
        <section className="play">
          <div className="with-help">
            <h2>Varianten-Quiz</h2>
            <ModeHelp id="quiz" />
          </div>
          <div className="row">
            <button onClick={quiz}>Quiz starten</button>
          </div>
        </section>
      )}
      <Puzzles pack={pack} onRun={setRun} />
      {pack.traps.length > 0 && (
        <section>
          <div className="with-help">
            <h2>Fallen</h2>
            <ModeHelp id="fallen" />
          </div>
          <p className="muted">
            {traps.filter((t) => t.startsWith(`${pack.id}|`)).length} von {pack.traps.length} gesammelt
          </p>
          <div className="traps">
            {pack.traps.map((t) => {
              const got = traps.includes(`${pack.id}|${t.id}`);
              return (
                <article key={t.id} className={`trap-card ${got ? 'collected' : 'locked'}`}>
                  <span className="small muted">{t.side === 'for' ? 'Deine Falle' : 'Pass auf'}</span>
                  <h3>
                    <Prose text={t.name} />
                  </h3>
                  <p className="mv">{lineText(t.sans.slice(0, t.mistake + 1))}</p>
                  {got && (
                    <p>
                      <Prose text={t.text} />
                    </p>
                  )}
                  <button className={got ? 'ghost' : 'primary'} onClick={() => setRun({ kind: 'trap', i: pack.traps.indexOf(t) })}>
                    {got ? 'Wiederholen' : 'Üben und sammeln'}
                  </button>
                </article>
              );
            })}
          </div>
        </section>
      )}
      {pack.videos.length > 0 && (
        <section>
          <h2>Videos</h2>
          <ul className="videos">
            {pack.videos.map((v, i) => (
              <li key={`${i}|${v.url}`}>
                <a href={v.url} target="_blank" rel="noreferrer">
                  {v.title}
                </a>{' '}
                <span className="muted small">
                  {v.channel} · {v.lang === 'de' ? 'Deutsch' : 'Englisch'}
                </span>
                <p className="small">
                  <Prose text={v.about} />
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
      {pack.sources.length > 0 && (
        <section>
          <h2>Quellen</h2>
          <ul className="sources small">
            {pack.sources.map((s, i) => (
              <li key={`${i}|${s.url}`}>
                <a href={s.url} target="_blank" rel="noreferrer">
                  {s.title}
                </a>
                {s.license && <span className="muted"> ({s.license})</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
      <p>
        {inRep ? (
          <button className="link" onClick={() => setRep(repertoire.filter((x) => x !== pack.id))}>
            Aus meinem Repertoire entfernen
          </button>
        ) : (
          <button className="primary" onClick={() => setRep([...repertoire, pack.id])}>
            Zu meinem Repertoire hinzufügen
          </button>
        )}
      </p>
    </>
  );
}
