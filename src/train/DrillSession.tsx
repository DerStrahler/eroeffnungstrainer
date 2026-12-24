import { useEffect, useMemo, useRef, useState } from 'react';
import { LIMITS } from '../lib/analysis';
import { START, after, evalText, fig, lineText, turnOf, winProb } from '../lib/chess';
import { replies } from '../lib/course';
import { de, gameGroup } from '../lib/openings';
import { dwell, judge } from '../lib/options';
import { cardId, review } from '../lib/srs';
import { getEval, useStore } from '../lib/store';
import { buildTree, sampleMove, sortedMoves } from '../lib/tree';
import type { Card, Color } from '../lib/types';
import { Board, type Arrow } from '../ui/Board';
import { EvalBar, colorName, pct, useEval } from '../ui/bits';
import { useData } from '../ui/data';
import { OptionList, optionArrows, useOptions } from '../ui/options';
import { href } from '../ui/router';
import { ModeHelp } from '../ui/ModeInfo';
import { useMsgCue } from '../ui/sound';
import { MoveLine, OptionsToggle, StepNav } from './Steps';

const MY_MOVES = 8;
const DEPTH = 15;

interface Played {
  san: string;
  uci: string;
  epd: string;
  /** nur bei eigenen, geprüften Zügen */
  note?: 'good' | 'ok' | 'bad';
  /** die Zugmöglichkeiten waren dabei sichtbar */
  help?: boolean;
}

/** Spielt gegen die Züge, die einem in dieser Eröffnung wirklich begegnen. */
export function DrillSession({ color, group }: { color: Color; group: string }) {
  const { games, trees } = useData();
  const save = useStore((s) => s.saveCards);
  const cards = useStore((s) => s.cards);
  // Nur beim Start bestimmen, damit laufende Analysen die Übung nicht zurücksetzen
  const { tree, start } = useMemo(() => {
    const own = games.filter((g) => g.color === color && gameGroup(g) === group);
    const t = buildTree(own, color, 30);
    const s: Played[] = [];
    let epd = START;
    // Züge, die praktisch immer gleich sind, werden vorgespielt
    for (let i = 0; i < 6; i++) {
      const node = t.get(epd);
      const m = sortedMoves(node)[0];
      if (!node || !m || m.n / node.n < 0.85) break;
      s.push({ san: m.san, uci: m.uci, epd: m.child });
      epd = m.child;
    }
    return { tree: t, start: s };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [color, group]);

  const [moves, setMoves] = useState<Played[]>(start);
  /** gezeigte Stellung: nach so vielen Halbzügen; kleiner als moves.length = Rückblick */
  const [at, setAt] = useState(start.length);
  const [phase, setPhase] = useState<'play' | 'check' | 'done'>('play');
  const [msg, setMsg] = useState<{ tone: string; text: string } | null>(null);
  useMsgCue(msg);
  /** eigener Zug, den Stockfish gerade prüft; er steht schon auf dem Brett */
  const [trying, setTrying] = useState<string | null>(null);
  /** besserer Zug, nachdem der eigene durchgefallen ist */
  const [fix, setFix] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const [round, setRound] = useState(0);
  const [source, setSource] = useState('');
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const token = useRef(0);
  /** Zeitpunkt des eigenen Zugs: Der Gegner antwortet danach im gleichen Takt, egal wie lange die Prüfung dauert */
  const movedAt = useRef(0);
  /** Stellungen, in denen in dieser Runde schon ein Fehler fiel; Zurückgehen löscht ihn nicht */
  const slips = useRef(new Set<string>());

  const live = at === moves.length;
  const cur = at ? moves[at - 1].epd : START;
  const mine = turnOf(cur) === color;
  const mineMoves = moves.filter((m) => m.note);
  const count = mineMoves.length;
  const ev = useEval(cur, DEPTH, phase === 'done' && live);
  const opt = useOptions(cur, color, open && (mine || !live || phase === 'done'));

  const reset = () => {
    token.current++;
    slips.current.clear();
    setMoves(start);
    setAt(start.length);
    setPhase('play');
    setMsg(null);
    setFix(null);
    setSource('');
    setNonce((n) => n + 1);
    setRound(round + 1);
  };

  /** Nur ansehen; gespielt wird erst wieder mit einem Zug. */
  const go = (i: number) => {
    token.current++;
    if (phase === 'check') setPhase('play');
    setFix(null);
    setMsg(null);
    setHover(null);
    setNonce((n) => n + 1);
    setAt(i);
  };
  /** Zug ab der gezeigten Stellung; spätere Züge fallen weg. */
  const add = (m: Played) => {
    setMoves([...moves.slice(0, at), m]);
    setAt(at + 1);
    setFix(null);
    setHover(null);
    setPhase('play');
  };

  // Gegnerzug
  useEffect(() => {
    if (mine || !live || phase !== 'play') return;
    const id = ++token.current;
    const t = setTimeout(async () => {
      const node = tree.get(cur);
      const own = sampleMove(node, Math.random, 1);
      let uci = own?.uci;
      let from = node && own ? (node.n === 1 ? 'So ging es in einer deiner Partien weiter' : `Dieser Zug kam in ${own.n} von ${node.n} deiner Partien`) : '';
      if (!uci) {
        const r = await replies(cur, trees[color], 3).catch(() => []);
        uci = r[Math.floor(Math.random() * r.length)]?.uci;
        from = 'Ab hier kommen die Gegnerzüge aus Meisterpartien';
      }
      if (!uci) {
        uci = (await getEval(cur, 12).catch(() => null))?.best;
        from = 'Ab hier antwortet Stockfish';
      }
      if (token.current !== id) return;
      const st = uci ? after(cur, uci) : null;
      if (!st) {
        setPhase('done');
        return;
      }
      setSource(from);
      setMoves((m) => [...m, st]);
      setAt((i) => i + 1);
    }, Math.min(500, Math.max(150, movedAt.current + 600 - performance.now())));
    return () => clearTimeout(t);
  }, [cur, mine, live, phase, round, tree, trees, color]);

  // Die Stellung schon bewerten, während man überlegt; dann ist der eigene Zug schneller geprüft
  useEffect(() => {
    if (mine && live && phase === 'play') getEval(cur, DEPTH).catch(() => undefined);
  }, [cur, mine, live, phase]);

  useEffect(() => {
    if (phase === 'play' && count >= MY_MOVES) setPhase('done');
  }, [phase, count]);

  const onMove = async (uci: string) => {
    const st = after(cur, uci);
    if (!st) return;
    if (!mine) {
      // Im Rückblick darf man auch dem Gegner einen anderen Zug geben
      token.current++;
      setMsg(null);
      setSource('Diesen Gegnerzug hast du ausgesucht');
      add(st);
      return;
    }
    const id = ++token.current;
    const help = open && opt.rows.length > 0;
    const t0 = (movedAt.current = performance.now());
    setTrying(uci);
    setPhase('check');
    try {
      const v = await judge(cur, uci, DEPTH);
      if (token.current !== id) return;
      const bestSan = v.best ? after(cur, v.best)!.san : '';
      if (v.loss < LIMITS.inaccuracy || !v.best) {
        const good = v.loss < 2 || !v.best;
        setMsg({ tone: good ? 'good' : '', text: good ? `${fig(st.san)} ist gut.` : `${fig(st.san)} geht. Etwas genauer war ${fig(bestSan)}.` });
        add({ ...st, note: slips.current.has(cur) ? 'bad' : good ? 'good' : 'ok', help });
        return;
      }
      await dwell(t0);
      if (token.current !== id) return;
      slips.current.add(cur);
      setFix(v.best);
      setNonce((n) => n + 1);
      setMsg({ tone: 'bad', text: `${fig(st.san)} kostet ${Math.round(v.loss)} Prozentpunkte Gewinnchance${v.reply.length ? `, wegen ${lineText(v.reply.slice(0, 3), at + 1)}` : ''}. Besser ist ${fig(bestSan)}.` });
      setPhase('play');
      const cid = cardId(color, cur);
      if (!cards.has(cid)) {
        const c: Card = {
          id: cid,
          color,
          epd: cur,
          line: moves.slice(0, at).map((m) => m.san),
          source: 'fehler',
          opening: group,
          best: v.best,
          bestSan,
          wrongUci: uci,
          wrongSan: st.san,
          loss: v.loss,
          box: 0,
          due: 0,
          reps: 0,
          lapses: 0,
          added: Date.now(),
        };
        void save([review(c, false)]);
      }
    } catch (e) {
      if (token.current !== id) return;
      setNonce((n) => n + 1);
      setMsg({ tone: 'bad', text: (e as Error).message });
      setPhase('play');
    }
  };

  const test = phase === 'check' && trying ? after(cur, trying) : null;
  const main: Arrow | undefined = fix ? { uci: fix, kind: 'best' } : undefined;
  const arrows = phase === 'check' ? [] : open ? optionArrows(opt, hover, main) : main ? [main] : [];
  const bad = mineMoves.filter((m) => m.note === 'bad').length;
  const helped = mineMoves.filter((m) => m.help).length;
  const over = phase === 'done' && live;
  // Beim laufenden Gegnerzug ist das Brett gesperrt, im Rückblick nicht
  const canMove = phase !== 'check' && !over && (mine || !live);
  return (
    <>
      <header className="page-head">
        <div>
          <p className="crumb">
            <a href={href('analyse')}>Analyse</a> / <a href={href('eroeffnung', color, group)}>{de(group)}</a>
          </p>
          <h1>
            {de(group)} <small>mit {colorName(color)}</small>
          </h1>
        </div>
        <div className="with-help">
          <div className="count">
            <span>
              Zug {Math.min(count + 1, MY_MOVES)} von {MY_MOVES}
            </span>
            <progress value={count} max={MY_MOVES} aria-label="Fortschritt" />
          </div>
          <ModeHelp id="gegnerzuege" />
        </div>
      </header>
      <div className="study">
        <div className="study-board">
          <div className="board-wrap">
            {over && <EvalBar ev={ev} side={color} />}
            <Board epd={test?.epd ?? cur} side={color} last={test ? { epd: cur, uci: test.uci } : at ? { epd: at > 1 ? moves[at - 2].epd : START, uci: moves[at - 1].uci } : null} arrows={arrows} nonce={nonce} onMove={canMove ? (u) => void onMove(u) : undefined} />
          </div>
          <StepNav at={at} max={moves.length} go={go}>
            <OptionsToggle open={open} set={setOpen} />
          </StepNav>
        </div>
        <div className="study-info task" aria-live="polite">
          <MoveLine sans={moves.map((m) => m.san)} at={at} go={go} tone={(i) => (moves[i].note ? `n-${moves[i].note}` : '')} />
          {over ? (
            <>
              <h2>{bad ? `${bad} von ${count} Zügen ${bad === 1 ? 'war' : 'waren'} ungenau` : 'Keine Fehler in dieser Variante'}</h2>
              <p>
                {ev ? `Stockfish bewertet die Stellung mit ${evalText(ev)}, deine Gewinnchance liegt bei ${pct(winProb(ev, color))}.` : 'Stockfish bewertet die Stellung …'}
                {bad > 0 && ' Die Fehler kommen in deine Wiederholung.'}
                {helped > 0 && ` Bei ${helped} ${helped === 1 ? 'Zug' : 'Zügen'} waren die Zugmöglichkeiten sichtbar.`}
              </p>
              <div className="row">
                <button className="primary big" onClick={reset} autoFocus>
                  Noch eine Variante
                </button>
                <a className="button" href={href('baum', color, moves.map((m) => m.san).join('_'))}>
                  Im Zugbaum ansehen
                </a>
              </div>
            </>
          ) : (
            <>
              <h2>{phase === 'check' ? 'Stockfish prüft deinen Zug …' : fix ? 'Besser geht es so' : !live ? 'Rückblick' : mine ? 'Du bist am Zug' : 'Dein Gegner zieht …'}</h2>
              {msg && <p className={`note ${msg.tone}`}>{msg.text}</p>}
              {!live && !fix && phase !== 'check' && (
                <p className="muted">{mine ? 'Spiel hier einen anderen Zug oder geh mit „Zug vor“ wieder nach vorn.' : 'Gib deinem Gegner auf dem Brett oder in den Zugmöglichkeiten einen anderen Zug, oder geh mit „Zug vor“ wieder nach vorn.'}</p>
              )}
              {live && mine && !fix && phase === 'play' && source && <p className="muted">{source}.</p>}
              <button onClick={reset}>Neu beginnen</button>
            </>
          )}
          {open && (mine || !live || over) && <OptionList opt={opt} onHover={setHover} play={canMove ? (o) => void onMove(o.uci) : undefined} />}
        </div>
      </div>
    </>
  );
}
