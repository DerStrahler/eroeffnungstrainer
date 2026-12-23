import { useEffect, useMemo, useRef, useState } from 'react';
import { after, fig, lineText } from '../lib/chess';
import { THEME, checkMove, epdOfFen, type Puzzle, type PuzzleSet } from '../lib/puzzles';
import { useStore } from '../lib/store';
import { Board, type Arrow } from '../ui/Board';
import { colorName } from '../ui/bits';
import { play } from '../ui/sound';
import { ModeHelp } from '../ui/ModeInfo';

type Phase = 'intro' | 'mine' | 'reply' | 'solved' | 'shown';

const OPP_DELAY = 550;
const REPLY_DELAY = 450;

/** Erster Halbzug der Rätselstellung, für die Zugnummern */
function plyOf(fen: string): number {
  const [, turn, , , , full] = fen.split(' ');
  return (Number(full) - 1) * 2 + (turn === 'b' ? 1 : 0);
}

const motifs = (p: Puzzle) => p.themes.map((t) => THEME[t]).filter((t, i, a) => t && a.indexOf(t) === i && !['Vorteil', 'Entscheidender Vorteil', 'Ausgleich'].includes(t));

function One({ p, set, onDone, last }: { p: Puzzle; set: PuzzleSet; onDone: (solved: boolean) => void; last: boolean }) {
  const save = useStore((s) => s.savePuzzle);
  // Stellungen nach jedem Zug der Lösung
  const solution = useMemo(() => {
    const out: { epd: string; uci: string; san: string }[] = [];
    let epd = epdOfFen(p.fen);
    for (const m of p.moves) {
      const st = after(epd, m);
      if (!st) break;
      out.push(st);
      epd = st.epd;
    }
    return out;
  }, [p]);
  // Ein anderes Matt als hinterlegt zählt auch; es ersetzt dann den letzten Zug der Lösung
  const [alt, setAlt] = useState<{ epd: string; uci: string; san: string } | null>(null);
  const path = alt ? [...solution.slice(0, -1), alt] : solution;
  const [k, setK] = useState(0);
  const [phase, setPhase] = useState<Phase>('intro');
  const [failed, setFailed] = useState(false);
  const [wrong, setWrong] = useState<string | null>(null);
  const [tip, setTip] = useState(false);
  const [nonce, setNonce] = useState(0);
  const saved = useRef(false);
  const finish = (ok: boolean) => {
    if (saved.current) return;
    saved.current = true;
    void save(p.id, p.rating, ok);
  };

  // Gegnerzug zu Beginn und nach jedem richtigen eigenen Zug
  useEffect(() => {
    if (phase !== 'intro' && phase !== 'reply') return;
    const t = setTimeout(
      () => {
        setK((x) => x + 1);
        setPhase('mine');
      },
      phase === 'intro' ? OPP_DELAY : REPLY_DELAY,
    );
    return () => clearTimeout(t);
  }, [phase]);

  const onMove = (uci: string) => {
    if (checkMove(p.fen, p.moves, k, uci)) {
      setWrong(null);
      if (k + 1 >= p.moves.length) {
        // Ein anderes Matt als hinterlegt: auf dem Brett zeigen, was gespielt wurde
        if (uci !== p.moves[k]) setAlt(after(k ? path[k - 1].epd : epdOfFen(p.fen), uci));
        setK(k + 1);
        setPhase('solved');
        play('right');
        finish(!failed);
        return;
      }
      setK(k + 1);
      setPhase('reply');
      return;
    }
    const st = after(k ? path[k - 1].epd : epdOfFen(p.fen), uci);
    setWrong(st ? fig(st.san) : null);
    play('wrong');
    setFailed(true);
    setNonce((n) => n + 1);
  };

  const showSolution = () => {
    setFailed(true);
    finish(false);
    setWrong(null);
    setK(path.length);
    setPhase('shown');
  };

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((phase === 'solved' || phase === 'shown') && e.key === 'Enter' && !(e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement)) {
        e.preventDefault();
        onDone(phase === 'solved' && !failed);
      }
    };
    addEventListener('keydown', h);
    return () => removeEventListener('keydown', h);
  });

  const epd = k ? path[k - 1].epd : epdOfFen(p.fen);
  const lastMove = k ? { epd: k > 1 ? path[k - 2].epd : epdOfFen(p.fen), uci: path[k - 1].uci } : null;
  const done = phase === 'solved' || phase === 'shown';
  const arrows: Arrow[] = tip && phase === 'mine' && failed ? [{ uci: p.moves[k], kind: 'hint' }] : [];
  const m = motifs(p);
  return (
    <div className="study puzzle">
      <div className="study-board">
        <div className="board-wrap">
          <Board epd={epd} side={p.side} last={lastMove} arrows={arrows} onMove={phase === 'mine' ? onMove : undefined} nonce={nonce} />
        </div>
      </div>
      <div className="study-info task" aria-live="polite">
        <p className="muted">Schwierigkeit {p.rating}</p>
        {k > 0 && <p className="mv">{lineText(path.slice(0, k).map((s) => s.san), plyOf(p.fen))}</p>}
        {!done && (
          <>
            <h2>{phase === 'intro' ? 'Schau, was der Gegner spielt …' : `${colorName(p.side)} am Zug: Finde den besten Zug`}</h2>
            {wrong && (
              <p className="note bad">
                {wrong} ist es nicht. {tip ? 'Der Pfeil zeigt dir den Zug.' : 'Versuch es noch einmal.'}
              </p>
            )}
            {phase === 'mine' && !wrong && k > 1 && <p className="note good">Gut, weiter so.</p>}
            {tip && m.length > 0 && <p className="note">Motiv: {m.join(', ')}</p>}
            <div className="row">
              {!tip && phase === 'mine' && (
                <button onClick={() => setTip(true)}>Tipp</button>
              )}
              <button onClick={showSolution}>Lösung zeigen</button>
            </div>
            <p className="muted small">{failed ? 'Dieses Rätsel kommt später noch einmal.' : 'Ein falscher Zug oder die Lösung bringt das Rätsel später noch einmal.'}</p>
          </>
        )}
        {done && (
          <>
            <h2>{phase === 'solved' ? (failed ? 'Geschafft' : 'Gelöst!') : 'Die Lösung'}</h2>
            {m.length > 0 && <p>Motiv: {m.join(', ')}</p>}
            <p className="muted small">
              {failed ? 'Das Rätsel kommt in ein paar Minuten noch einmal, dann in wachsenden Abständen.' : 'Beim ersten Versuch gelöst, es kommt nicht wieder.'}
            </p>
            <div className="row">
              <button className="primary big" autoFocus onClick={() => onDone(phase === 'solved' && !failed)}>
                {last ? 'Auswertung' : 'Nächstes Rätsel'}
              </button>
              <a className="button ghost" href={p.game} target="_blank" rel="noreferrer">
                Partie ansehen
              </a>
            </div>
          </>
        )}
        <p className="muted small">
          {set.credit} (
          <a href={set.puzzleUrl.replace('{id}', p.id)} target="_blank" rel="noreferrer">
            Rätsel {p.id}
          </a>
          , {set.license === 'CC0-1.0' ? 'gemeinfrei' : set.license})
        </p>
      </div>
    </div>
  );
}

export function PuzzleRun({ set, queue, title, onFinish, finishLabel = 'Fertig' }: { set: PuzzleSet; queue: Puzzle[]; title: string; onFinish: () => void; finishLabel?: string }) {
  const elo = useStore((s) => s.progress.puzElo);
  const [start] = useState(elo);
  const [i, setI] = useState(0);
  const [ok, setOk] = useState(0);
  if (!queue.length)
    return (
      <p className="empty">
        Gerade gibt es hier keine Rätsel.{' '}
        <button className="link" onClick={onFinish}>
          {finishLabel}
        </button>
      </p>
    );
  if (i >= queue.length) {
    const diff = elo - start;
    return (
      <section className="daily done-round">
        <h1>
          {ok} von {queue.length} Rätseln gelöst
        </h1>
        <p>
          Dein Rätselwert: <b>{elo}</b> {diff !== 0 && <span className={diff > 0 ? 'good' : 'muted'}>({diff > 0 ? `+${diff}` : diff})</span>}
        </p>
        <p className="muted">Alle Rätsel stammen aus echten Partien mit dieser Eröffnung. So lernst du die typischen Motive, die in deinen Stellungen vorkommen.</p>
        <button className="primary big" autoFocus onClick={onFinish}>
          {finishLabel}
        </button>
      </section>
    );
  }
  return (
    <>
      <div className="with-help">
        <p className="crumb">
          {title} · Rätsel {i + 1} von {queue.length} · Rätselwert {elo}
        </p>
        <ModeHelp id="raetsel" />
      </div>
      <One
        key={queue[i].id + i}
        p={queue[i]}
        set={set}
        last={i === queue.length - 1}
        onDone={(solved) => {
          if (solved) setOk((x) => x + 1);
          setI((x) => x + 1);
        }}
      />
    </>
  );
}
