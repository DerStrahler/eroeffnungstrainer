import { useEffect, useMemo, useRef, useState } from 'react';
import { after, fig, lineText, moveLabel, type Step } from '../lib/chess';
import { dwell, judge } from '../lib/options';
import type { Pack } from '../lib/pack';
import {
  FINE,
  bossLines,
  currentLine,
  decide,
  epdAfter,
  expected,
  isMyPly,
  pickBoss,
  repertoireUntil,
  walkLines,
  type ClubStats,
  type Expected,
  type SparringMiss,
  type SparringResult,
} from '../lib/sparring';
import { getEval } from '../lib/store';
import { Board, type Arrow } from '../ui/Board';
import { Prose, colorName } from '../ui/bits';
import { useMsgCue } from '../ui/sound';
import { ModeHelp } from '../ui/ModeInfo';
import { PlanList, usePlan } from '../ui/Replies';
import { MoveLine, StepNav } from './Steps';
import './modes.css';

const DEPTH = 15;

interface Props {
  pack: Pack;
  /** Vereinsstatistik je Stellung (EPD); fehlt sie, zählt die Priorität der Varianten */
  club?: ClubStats;
  /** erste Partie gegen einen Boss (gefährliche Nebenvariante) */
  boss?: boolean;
  /** erste Partie in genau dieser Variante (id); danach wählt der Gegner wieder frei */
  line?: string;
  onResult?: (r: SparringResult) => void;
  onClose?: () => void;
  /** Zufallsquelle, für Tests austauschbar */
  random?: () => number;
}

type Phase = 'play' | 'check' | 'fix' | 'done';

interface Game {
  n: number;
  boss: boolean;
  /** Variante, der der Gegner folgt; null = er wählt Zug für Zug */
  target: string | null;
}

/**
 * Du spielst deine Seite des Pakets gegen einen Vereinsgegner, der nur Züge aus dem Paket kennt.
 * Bei einem anderen Paket beginnt alles von vorn; boss und line gelten nur für die erste Partie.
 */
export function Sparring(props: Props) {
  return <SparringGame key={`${props.pack.id}|${props.pack.side}`} {...props} />;
}

function SparringGame({ pack, club, boss = false, line, onResult, onClose, random = Math.random }: Props) {
  const walks = useMemo(() => walkLines(pack), [pack]);
  const bosses = useMemo(() => bossLines(walks), [walks]);
  const side = pack.side;
  const rnd = useRef(random);
  rnd.current = random;
  const report = useRef(onResult);
  report.current = onResult;
  // Als Ref, damit ein neues Objekt bei jedem Neuzeichnen den Gegnerzug nicht immer wieder verschiebt
  const stats = useRef(club);
  stats.current = club;

  const start = (n: number, wantBoss: boolean, forced?: string): Game => {
    if (forced && walks.some((w) => w.line.id === forced)) return { n, boss: wantBoss, target: forced };
    const b = wantBoss ? pickBoss(walks, rnd.current) : null;
    return { n, boss: Boolean(b), target: b?.line.id ?? null };
  };
  const [game, setGame] = useState<Game>(() => start(0, boss, line));
  const [moves, setMoves] = useState<Step[]>([]);
  /** gezeigte Stellung: nach so vielen Halbzügen; kleiner als moves.length = Rückblick */
  const [at, setAt] = useState(0);
  const [phase, setPhase] = useState<Phase>('play');
  /** eigener Zug, der gerade geprüft wird; er steht schon auf dem Brett */
  const [trying, setTrying] = useState<string | null>(null);
  /** Repertoirezug, den du nach einem Fehler nachspielst */
  const [fix, setFix] = useState<Expected | null>(null);
  const [msg, setMsg] = useState<{ tone: string; text: string } | null>(null);
  useMsgCue(msg);
  /** Idee deines letzten Zugs, falls das Paket eine hat */
  const [idea, setIdea] = useState<string[]>([]);
  const [misses, setMisses] = useState<SparringMiss[]>([]);
  const [end, setEnd] = useState<{ lineId: string | null; finished: boolean } | null>(null);
  const [nonce, setNonce] = useState(0);
  const token = useRef(0);
  /** Zeitpunkt deines Zugs: Der Gegner antwortet im gleichen Takt */
  const movedAt = useRef(0);
  const reported = useRef(false);

  const played = useMemo(() => moves.map((m) => m.uci), [moves]);
  const live = at === moves.length;
  const cur = epdAfter(moves, at);
  const myTurn = isMyPly(side, moves.length);
  const over = phase === 'done';
  const target = game.target ? walks.find((w) => w.line.id === game.target) : undefined;

  // Gegnerzug oder Ende der Variante
  useEffect(() => {
    if (phase !== 'play' || !live || myTurn) return;
    const d = decide(walks, played, { club: stats.current, target: game.target }, rnd.current);
    const delay = d.kind === 'end' ? 350 : moves.length === 0 ? 700 : Math.min(800, Math.max(250, movedAt.current + 650 - performance.now()));
    const t = setTimeout(() => {
      if (d.kind === 'end') {
        setEnd({ lineId: d.lineId ?? currentLine(walks, played, game.target), finished: true });
        setPhase('done');
        setIdea([]);
        return;
      }
      setMoves((m) => [...m, d.step]);
      setAt((i) => i + 1);
    }, delay);
    return () => clearTimeout(t);
  }, [phase, live, myTurn, played, walks, game, moves.length]);

  // Die Stellung schon bewerten, während du überlegst; ein Fehlzug ist dann schneller geprüft
  useEffect(() => {
    if (phase === 'play' && live && myTurn) getEval(cur, DEPTH).catch(() => undefined);
  }, [phase, live, myTurn, cur]);

  useEffect(() => {
    if (phase !== 'done' || !end || reported.current) return;
    reported.current = true;
    report.current?.({ lineId: end.lineId ?? '', boss: game.boss, misses, finished: end.finished, plies: moves.length });
  }, [phase, end, game, misses, moves.length]);

  const newGame = (wantBoss: boolean) => {
    token.current++;
    reported.current = false;
    setGame(start(game.n + 1, wantBoss));
    setMoves([]);
    setAt(0);
    setPhase('play');
    setTrying(null);
    setFix(null);
    setMsg(null);
    setIdea([]);
    setMisses([]);
    setEnd(null);
  };

  const giveUp = () => {
    token.current++;
    setTrying(null);
    setFix(null);
    setMsg(null);
    setIdea([]);
    setNonce((n) => n + 1);
    setAt(moves.length);
    setEnd({ lineId: currentLine(walks, played, game.target), finished: false });
    setPhase('done');
  };

  /** Nur ansehen */
  const go = (n: number) => {
    if (n < 0 || n > moves.length) return;
    token.current++;
    if (phase === 'check' && fix) {
      setPhase('fix');
      setMsg({ tone: 'bad', text: `Das ist nicht dein Repertoirezug. Hier spielst du ${fig(fix.step.san)}.` });
    }
    setTrying(null);
    setNonce((x) => x + 1);
    setAt(n);
  };

  const onMove = async (u: string) => {
    const st = after(cur, u);
    const want = expected(walks, played, game.target);
    if (!st || !want) return;
    if (u === want.step.uci) {
      token.current++;
      movedAt.current = performance.now();
      setMoves([...moves, want.step]);
      setAt(at + 1);
      setPhase('play');
      setFix(null);
      setMsg(null);
      setIdea(phase === 'fix' ? [] : want.notes);
      return;
    }
    const id = ++token.current;
    const t0 = performance.now();
    setTrying(u);
    setPhase('check');
    if (phase === 'fix') {
      // Der Fehler ist schon gezählt: nur kurz stehen lassen und zurück
      await dwell(t0);
      if (token.current !== id) return;
      setTrying(null);
      setPhase('fix');
      setNonce((n) => n + 1);
      setMsg({ tone: 'bad', text: `Spiele ${fig(want.step.san)}, den grün markierten Zug.` });
      return;
    }
    const miss: SparringMiss = { epd: cur, expected: want.step.uci, played: u, expectedSan: want.step.san, playedSan: st.san, line: moves.map((m) => m.san), ply: moves.length };
    setMisses((m) => [...m, miss]);
    setFix(want);
    setIdea([]);
    setMsg(null);
    const san = fig(st.san);
    const rep = fig(want.step.san);
    let next: { tone: string; text: string };
    try {
      const v = await judge(cur, u, DEPTH);
      await dwell(t0);
      if (token.current !== id) return;
      setMisses((m) => m.map((x) => (x === miss ? { ...x, loss: v.loss } : x)));
      next =
        v.loss < FINE
          ? { tone: 'warn', text: `${san} ist laut Stockfish auch in Ordnung. Dein Repertoirezug ist aber ${rep}.` }
          : { tone: 'bad', text: `${san} kostet ${Math.round(v.loss)} Prozentpunkte Gewinnchance. Dein Repertoirezug ist ${rep}.` };
    } catch {
      await dwell(t0);
      if (token.current !== id) return;
      next = { tone: 'bad', text: `${san} ist nicht dein Repertoirezug. Hier spielst du ${rep}.` };
    }
    setMsg(next);
    setTrying(null);
    setPhase('fix');
    setNonce((n) => n + 1);
  };

  const test = trying ? after(cur, trying) : null;
  const arrows: Arrow[] = phase === 'fix' && live && fix ? [{ uci: fix.step.uci, kind: 'best' }] : [];
  const canMove = live && myTurn && (phase === 'play' || phase === 'fix');
  const missPlies = new Set(misses.map((m) => m.ply));
  const ended = end?.lineId ? walks.find((w) => w.line.id === end.lineId) : undefined;
  const v = usePlan(over && end?.finished ? ended?.line : null, cur);
  const until = repertoireUntil(side, moves.length, misses);
  const rest = !end?.finished && ended ? ended.steps.slice(moves.length).map((s) => s.san) : [];
  const bossName = target && game.boss ? target.line.name : null;

  let head: string;
  if (over) {
    if (!end?.finished) head = 'Aufgegeben';
    else if (game.boss) head = misses.length ? 'Der Boss hat dich erwischt' : 'Boss besiegt!';
    else head = misses.length ? `${misses.length} Fehler in dieser Partie` : 'Fehlerfrei durch die Variante';
  } else if (phase === 'check') head = 'Stockfish prüft deinen Zug …';
  else if (!live) head = 'Rückblick';
  else if (phase === 'fix') head = 'Spiele den grün markierten Zug';
  else head = myTurn ? 'Du bist am Zug' : 'Dein Gegner zieht …';

  return (
    <>
      <header className="page-head">
        <div>
          <p className="crumb">{onClose ? <button className="link" onClick={onClose}>{pack.name}</button> : pack.name}</p>
          <div className="with-help">
            <h1>
              {game.boss ? 'Boss-Kampf' : 'Sparring'} <small>mit {colorName(side)}</small>
            </h1>
            <ModeHelp id="sparring" />
          </div>
        </div>
        {!over && (
          <div className="count">
            <span>
              {misses.length ? `${misses.length} Fehler` : 'Noch fehlerfrei'}
            </span>
          </div>
        )}
      </header>
      <div className="study sparring" data-phase={phase} data-sans={moves.map((m) => m.san).join(' ')} data-turn={myTurn ? 'me' : 'opp'} data-live={live ? '1' : '0'} data-boss={bossName ?? ''}>
        <div className="study-board">
          <div className="board-wrap">
            <Board
              key={game.n}
              epd={v.board?.epd ?? test?.epd ?? cur}
              side={side}
              last={v.board ? v.board.last : test ? { epd: cur, uci: test.uci } : at ? { epd: epdAfter(moves, at - 1), uci: moves[at - 1].uci } : null}
              arrows={over ? v.arrows : arrows}
              quiet={!!v.board}
              nonce={nonce}
              onMove={canMove ? (u) => void onMove(u) : undefined}
            />
          </div>
          <StepNav at={at} max={moves.length} go={go} />
        </div>
        <div className="study-info task" aria-live="polite">
          {bossName && (
            <div className="boss-banner">
              <span className="muted small">Dein Boss</span>
              <strong>
                <Prose text={bossName} />
              </strong>
              {!over && <span className="small">Er steuert in eine gefährliche Nebenvariante. Bleib in deinem Repertoire!</span>}
            </div>
          )}
          <MoveLine sans={moves.map((m) => m.san)} at={at} go={go} tone={(i) => (missPlies.has(i) ? 'n-bad' : '')} />
          <h2>{head}</h2>
          {!over && (
            <>
              {msg && <p className={`note ${msg.tone}`}>{msg.text}</p>}
              {phase === 'fix' &&
                live &&
                fix?.notes.map((t) => (
                  <p key={t} className="note">
                    <Prose text={t} />
                  </p>
                ))}
              {phase === 'play' && live && idea.length > 0 && (
                <p className="muted idea">
                  Idee: <Prose text={idea[0]} />
                </p>
              )}
              {!live && <p className="muted">Mit „Zug vor“ geht es zurück zur Partie.</p>}
              {!game.target && !moves.length && <p className="muted">Dein Gegner spielt nur Züge aus deinem Repertoire. Halte dich an deine Varianten.</p>}
              <button onClick={giveUp}>Aufgeben</button>
            </>
          )}
          {over && (
            <>
              {ended && (
                <p className="muted">
                  Variante: <Prose text={ended.line.name} />
                </p>
              )}
              {end?.finished && ended && !v.plan && (
                <p className="note good">
                  <Prose text={ended.line.plan} />
                </p>
              )}
              <p>
                {until === null
                  ? misses.length
                    ? 'Schon bei deinem ersten Zug bist du vom Repertoire abgewichen.'
                    : 'Du hast noch keinen eigenen Zug gespielt.'
                  : misses.length
                    ? `Bis Zug ${until} bist du im Repertoire geblieben.`
                    : `Du hast alle Züge bis Zug ${until} aus dem Repertoire gespielt.`}
              </p>
              {misses.length > 0 && (
                <ul className="lines misses">
                  {misses.map((m) => (
                    <li key={m.ply}>
                      <span>
                        <span className="mv">{moveLabel(m.playedSan, m.ply)}</span> statt <span className="mv">{fig(m.expectedSan)}</span>
                      </span>
                      <span className="muted">{m.loss === undefined ? 'nicht dein Zug' : m.loss < FINE ? 'laut Stockfish auch in Ordnung' : `kostet ${Math.round(m.loss)} Prozentpunkte`}</span>
                    </li>
                  ))}
                </ul>
              )}
              {rest.length > 0 && (
                <p>
                  So geht die Variante weiter: <span className="mv">{lineText(rest, moves.length)}</span>
                </p>
              )}
              <p className="muted small">Mit „Zug zurück“ siehst du dir die Partie noch einmal an.</p>
              <div className="row">
                <button className="primary big" autoFocus onClick={() => newGame(game.boss)}>
                  Noch eine Partie
                </button>
                {bosses.length > 0 && <button onClick={() => newGame(!game.boss)}>{game.boss ? 'Normale Partie' : 'Gegen einen Boss'}</button>}
                {onClose && <button onClick={onClose}>Zurück</button>}
              </div>
              <PlanList v={v} />
            </>
          )}
        </div>
      </div>
    </>
  );
}
