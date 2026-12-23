import { useEffect, useMemo, useRef, useState } from 'react';
import { after, fig, moveLabel, type Step } from '../lib/chess';
import { plain } from '../lib/repertoire';
import { dwell } from '../lib/options';
import type { PackTrap } from '../lib/pack';
import { epdAfter } from '../lib/sparring';
import { getEval } from '../lib/store';
import { TRAP_TICK, classify, equallyGood, introSteps, outroSteps, trapPlan, type TrapMoveKind } from '../lib/traps';
import type { Color } from '../lib/types';
import { Board, type Arrow } from '../ui/Board';
import { Prose } from '../ui/bits';
import { useMsgCue } from '../ui/sound';
import { ModeHelp } from '../ui/ModeInfo';
import { MoveLine, StepNav } from './Steps';
import './modes.css';

const DEPTH = 15;

interface Props {
  trap: PackTrap;
  /** deine Seite im Paket; sie steht unten */
  side: Color;
  /** die Falle ist schon in deiner Sammlung */
  collected?: boolean;
  onResult?: (r: { trapId: string; ok: boolean }) => void;
  /** zeigt „Nächste Falle“ */
  onNext?: () => void;
  onClose?: () => void;
}

type Phase = 'intro' | 'task' | 'check' | 'fix' | 'alt' | 'outro' | 'done';

/**
 * Spielt eine Falle bis zum entscheidenden Moment vor; dann bist du dran.
 * Bei einer anderen Falle oder Seite beginnt alles von vorn.
 */
export function TrapRun(props: Props) {
  return <TrapRunInner key={`${props.trap.id}|${props.side}`} {...props} />;
}

function TrapRunInner({ trap, side, collected = false, onResult, onNext, onClose }: Props) {
  const plan = useMemo(() => trapPlan(trap, side), [trap, side]);
  const [run, setRun] = useState(0);
  /**
   * War die Falle schon vor diesem Versuch gesammelt? Wird nur zu Beginn eines Versuchs gelesen: Die Elternseite
   * setzt collected meist schon in onResult, und dann soll trotzdem „Neu in deiner Sammlung!“ stehen.
   */
  const [before, setBefore] = useState(collected);
  /** Züge, die gezeigt werden; at zählt, wie viele davon auf dem Brett stehen */
  const [path, setPath] = useState<Step[]>(() => (plan ? introSteps(plan) : []));
  const [at, setAt] = useState(0);
  const [phase, setPhase] = useState<Phase>('intro');
  const [trying, setTrying] = useState<string | null>(null);
  /** Ergebnis dieses Versuchs; steht nach dem ersten Zug fest */
  const [ok, setOk] = useState<boolean | null>(null);
  const [kind, setKind] = useState<TrapMoveKind | null>(null);
  /** Die Falle wird nach dem Ausweichen noch einmal vorgeführt */
  const [demo, setDemo] = useState(false);
  const [msg, setMsg] = useState<{ tone: string; text: string } | null>(null);
  useMsgCue(msg);
  const [nonce, setNonce] = useState(0);
  const token = useRef(0);
  const reported = useRef(false);
  const report = useRef(onResult);
  report.current = onResult;

  // Vorspielen im festen Takt
  useEffect(() => {
    if (phase !== 'intro' && phase !== 'outro') return;
    if (at >= path.length) {
      setPhase(phase === 'intro' ? 'task' : 'done');
      return;
    }
    const t = setTimeout(() => setAt((i) => i + 1), at === 0 ? TRAP_TICK + 200 : TRAP_TICK);
    return () => clearTimeout(t);
  }, [phase, at, path]);

  // Schon während des Vorspielens rechnen, damit die Prüfung gleich fertig ist
  useEffect(() => {
    if (!plan) return;
    getEval(plan.epd, DEPTH).catch(() => undefined);
    getEval(after(plan.epd, plan.want.uci)!.epd, DEPTH).catch(() => undefined);
  }, [plan, run]);

  useEffect(() => {
    if (phase !== 'done' || ok === null || reported.current) return;
    reported.current = true;
    report.current?.({ trapId: trap.id, ok });
  }, [phase, ok, trap.id]);

  if (!plan)
    return <p className="note bad">Die Falle „{plain(trap.name)}“ passt nicht zu deiner Seite oder enthält ungültige Züge.</p>;

  const cur = epdAfter(path, at);
  const forMe = trap.side === 'for';
  const wantSan = fig(plan.want.san);

  /** Zug ist gefunden (oder nach Hilfe gespielt): weiter wie in der Falle vorgesehen */
  const proceed = (k: 'want' | 'trap') => {
    setKind(k);
    setTrying(null);
    const tail = outroSteps(plan, k);
    const own = k === 'want' ? plan.want : plan.trapMove!;
    setPath([...introSteps(plan), own, ...tail]);
    setAt(plan.task + 1);
    setPhase(tail.length ? 'outro' : 'done');
  };

  const retry = () => {
    token.current++;
    reported.current = false;
    setBefore(collected);
    setRun((r) => r + 1);
    setPath(introSteps(plan));
    setAt(0);
    setPhase('intro');
    setTrying(null);
    setOk(null);
    setKind(null);
    setDemo(false);
    setMsg(null);
  };

  const showSolution = () => {
    token.current++;
    setOk(false);
    setPhase('fix');
    setMsg({ tone: '', text: `Der gesuchte Zug ist ${wantSan}. Spiele ihn auf dem Brett.` });
  };

  const showTrap = () => {
    token.current++;
    setDemo(true);
    setMsg(null);
    setPath(plan.steps);
    setNonce((n) => n + 1);
    setAt(plan.task);
    setPhase('outro');
  };

  const go = (n: number) => {
    if (phase !== 'done' || n < 0 || n > path.length) return;
    setNonce((x) => x + 1);
    setAt(n);
  };

  const onMove = async (u: string) => {
    const st = after(cur, u);
    if (!st) return;
    const k = classify(plan, u);
    const id = ++token.current;
    const t0 = performance.now();
    if (phase === 'fix') {
      if (k === 'want') {
        setMsg(null);
        return proceed('want');
      }
      setTrying(u);
      setPhase('check');
      await dwell(t0);
      if (token.current !== id) return;
      setTrying(null);
      setPhase('fix');
      setNonce((n) => n + 1);
      setMsg({ tone: 'bad', text: `Spiele ${wantSan}, den grün markierten Zug.` });
      return;
    }
    if (k === 'want') {
      setOk(true);
      setMsg({ tone: 'good', text: forMe ? `${wantSan}! Genau so bestrafst du den Fehler.` : `${wantSan}! Du fällst nicht herein.` });
      return proceed('want');
    }
    if (k === 'trap') {
      setOk(false);
      setMsg({ tone: 'bad', text: `${fig(st.san)} ist genau der Fehler, auf den dein Gegner wartet. Richtig ist ${wantSan}.` });
      return proceed('trap');
    }
    setTrying(u);
    setPhase('check');
    try {
      const [w, p] = await Promise.all([getEval(after(plan.epd, plan.want.uci)!.epd, DEPTH), getEval(st.epd, DEPTH)]);
      if (token.current !== id) return;
      const v = equallyGood(w, p, side);
      if (v.ok) {
        setOk(true);
        setKind('other');
        if (forMe) {
          // Den Rest der Falle mit dem Zug aus dem Paket zeigen
          setMsg({ tone: 'good', text: `${fig(st.san)} ist genauso stark! In der Falle geht es mit ${wantSan} weiter.` });
          setPhase('alt');
          await new Promise((r) => setTimeout(r, 1200));
          if (token.current !== id) return;
          setTrying(null);
          setNonce((n) => n + 1);
          setPath(plan.steps);
          setAt(plan.task);
          setPhase('outro');
        } else {
          setMsg({ tone: 'good', text: `${fig(st.san)} ist genauso gut wie ${wantSan}. Du fällst nicht herein.` });
          setTrying(null);
          setPath([...introSteps(plan), st]);
          setAt(plan.task + 1);
          setPhase('done');
        }
        return;
      }
      await dwell(t0);
      if (token.current !== id) return;
      setOk(false);
      setMsg({ tone: 'bad', text: `${fig(st.san)} ist ${Math.round(v.loss)} Prozentpunkte schlechter als ${wantSan}. Spiele jetzt den grün markierten Zug.` });
    } catch (e) {
      await dwell(t0);
      if (token.current !== id) return;
      setOk(false);
      setMsg({ tone: 'bad', text: `${(e as Error).message} Der gesuchte Zug ist ${wantSan}.` });
    }
    setTrying(null);
    setPhase('fix');
    setNonce((n) => n + 1);
  };

  const test = trying ? after(cur, trying) : null;
  const atTask = at === plan.task;
  const arrows: Arrow[] = atTask && !trying && (phase === 'fix' || (phase === 'done' && ok === false)) ? [{ uci: plan.want.uci, kind: 'best' }] : [];
  const got = ok === true && phase !== 'check';
  const canMove = (phase === 'task' || phase === 'fix') && atTask;
  const mistake = plan.steps[trap.mistake];

  let head: string;
  if (phase === 'intro') head = forMe ? 'Die Falle wird gestellt …' : 'Pass gut auf …';
  else if (phase === 'task') head = forMe ? `${moveLabel(mistake.san, trap.mistake)} war ein Fehler. Bestrafe ihn!` : 'Du bist am Zug. Fall nicht herein!';
  else if (phase === 'check') head = 'Stockfish prüft deinen Zug …';
  else if (phase === 'fix') head = 'Spiele den grün markierten Zug';
  else if (phase === 'alt') head = 'Auch stark!';
  else if (phase === 'outro') head = demo ? 'So wäre es gekommen …' : kind === 'trap' ? 'Hineingefallen! So bestraft dich dein Gegner …' : 'Genau! So geht es weiter …';
  else head = ok ? (forMe ? 'Falle zugeschnappt!' : 'Falle abgewehrt!') : 'Diesmal nicht';

  return (
    <>
      <header className="page-head">
        <div>
          <p className="crumb">
            {onClose ? (
              <button className="link" onClick={onClose}>
                Fallen
              </button>
            ) : (
              'Fallen'
            )}
          </p>
          <h1>
            <Prose text={trap.name} />
          </h1>
        </div>
        <div className="with-help">
          <span className="tag">{forMe ? 'Deine Falle' : 'Gegnerfalle'}</span>
          <ModeHelp id="fallen" />
        </div>
      </header>
      <div className="study traprun" data-phase={phase} data-ok={ok === null ? '' : String(ok)} data-at={at} data-task={plan.task}>
        <div className="study-board">
          <div className="board-wrap">
            <Board
              key={run}
              epd={test?.epd ?? cur}
              side={side}
              last={test ? { epd: cur, uci: test.uci } : at ? { epd: epdAfter(path, at - 1), uci: path[at - 1].uci } : null}
              arrows={arrows}
              nonce={nonce}
              onMove={canMove ? (u) => void onMove(u) : undefined}
            />
          </div>
          {phase === 'done' ? (
            <StepNav at={at} max={path.length} go={go} />
          ) : (
            <div className="nav steps">
              <button disabled>← Zug zurück</button>
              <button disabled>Zug vor →</button>
            </div>
          )}
        </div>
        <div className="study-info task" aria-live="polite">
          <TrapCard trap={trap} got={got} collected={before} keyMove={moveLabel(plan.want.san, plan.task)} />
          <MoveLine sans={path.slice(0, phase === 'done' ? path.length : at).map((s) => s.san)} at={at} go={go} />
          <h2>{head}</h2>
          {msg && <p className={`note ${msg.tone}`}>{msg.text}</p>}
          {phase === 'task' && (
            <>
              <button onClick={showSolution}>Lösung zeigen</button>
              <p className="muted small">Die Lösung zählt als nicht gefunden.</p>
            </>
          )}
          {phase === 'done' && (
            <>
              <p className="note trap-text">
                <Prose text={trap.text} />
              </p>
              <p className="muted collect-note">{ok ? (before ? 'Diese Falle ist schon in deiner Sammlung.' : 'Neu in deiner Sammlung!') : 'Die Karte bleibt noch zu. Versuch es gleich noch einmal.'}</p>
              <div className="row">
                <button className={ok ? '' : 'primary big'} autoFocus={!ok} onClick={retry}>
                  Noch einmal
                </button>
                {!forMe && ok && !demo && <button onClick={showTrap}>Was wäre passiert?</button>}
                {onNext && (
                  <button className={ok ? 'primary big' : ''} autoFocus={!!ok} onClick={onNext}>
                    Nächste Falle
                  </button>
                )}
                {onClose && <button onClick={onClose}>Zurück</button>}
              </div>
            </>
          )}
        </div>
      </div>
    </>
  );
}

/** Sammelkarte: zu, bis die Falle gelöst ist, dann dreht sie sich um */
function TrapCard({ trap, got, collected, keyMove }: { trap: PackTrap; got: boolean; collected: boolean; keyMove: string }) {
  return (
    <div className={`trap-card ${got ? 'collected' : 'locked'}`} role="img" aria-label={got ? `Falle ${plain(trap.name)} gesammelt` : `Falle ${plain(trap.name)}, noch nicht gesammelt`}>
      <div className="trap-card-inner">
        <div className="trap-card-face trap-card-back" aria-hidden={got}>
          <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true">
            <path d="M7 10V7a5 5 0 0 1 10 0v3" fill="none" stroke="currentColor" strokeWidth="2" />
            <rect x="5" y="10" width="14" height="10" rx="2" fill="currentColor" />
          </svg>
          <span className="small">{got ? 'Gesammelt' : collected ? 'Schon gesammelt' : 'Noch nicht gesammelt'}</span>
        </div>
        <div className="trap-card-face trap-card-front" aria-hidden={!got}>
          <span className="small">{trap.side === 'for' ? 'Deine Falle' : 'Gegnerfalle'}</span>
          <strong>
            <Prose text={trap.name} />
          </strong>
          <span className="mv">{keyMove}</span>
        </div>
      </div>
    </div>
  );
}
