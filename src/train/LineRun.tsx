import { useEffect, useMemo, useRef, useState } from 'react';
import { START, after, fig, moveLabel, walk } from '../lib/chess';
import { EQUAL, dwell, judge } from '../lib/options';
import { cardFor, cardIdFor, isDue, review } from '../lib/srs';
import { useStore } from '../lib/store';
import type { Card, Course } from '../lib/types';
import { Board, type Arrow } from '../ui/Board';
import { Prose } from '../ui/bits';
import { OptionList, optionArrows, useOptions } from '../ui/options';
import { href } from '../ui/router';
import { ModeHelp } from '../ui/ModeInfo';
import { PlanList, usePlan } from '../ui/Replies';
import { useMsgCue } from '../ui/sound';
import { MoveLine, OptionsToggle, StepNav } from './Steps';

interface Props {
  course: Course;
  index: number;
  learn: boolean;
  onTest: () => void;
  onNext?: () => void;
  onClose: () => void;
}

/** Spielt eine Kursvariante durch: erst mit Pfeilen, dann ohne Hilfe. */
export function LineRun({ course, index, learn, onTest, onNext, onClose }: Props) {
  const line = course.lines[index];
  const steps = useMemo(() => walk(line.sans), [line]);
  const cards = useStore((s) => s.cards);
  const save = useStore((s) => s.saveCards);
  const [i, setI] = useState(0);
  /** bis hierhin gespielt; liegt i davor, ist es ein Rückblick */
  const [max, setMax] = useState(0);
  const [nonce, setNonce] = useState(0);
  const [miss, setMiss] = useState<Set<number>>(new Set());
  const [msg, setMsg] = useState<{ tone: string; text: string } | null>(null);
  useMsgCue(msg);
  /** Zug, den Stockfish gerade prüft; er steht schon auf dem Brett */
  const [checking, setChecking] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const token = useRef(0);
  const saved = useRef(false);
  const me = course.color === 'white' ? 0 : 1;
  const myTurn = i < steps.length && i % 2 === me;
  const cur = i ? steps[i - 1].epd : START;
  const end = i >= steps.length;
  const live = i === max;

  /** Nur ansehen */
  const go = (n: number) => {
    token.current++;
    setChecking(null);
    setMsg(null);
    setHover(null);
    setNonce((x) => x + 1);
    setI(n);
  };
  /** Weiterspielen; nach einem Rückblick geht es von der gezeigten Stellung aus weiter. */
  const play = (n: number) => {
    setMsg(null);
    setHover(null);
    // Ohne Hilfe heißt: Die Liste muss man bei jedem Zug neu aufklappen
    if (!learn) setOpen(false);
    setI(n);
    setMax(n);
  };

  useEffect(() => {
    if (end || myTurn || !live) return;
    const t = setTimeout(() => play(i + 1), i === 0 ? 700 : 450);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i, myTurn, end, live]);

  // Wer bei der Abfrage nachsieht, wusste den Zug nicht
  const seen = open && !learn && live && myTurn && !saved.current;
  useEffect(() => {
    if (seen) setMiss((m) => new Set(m).add(i));
  }, [seen, i]);

  useEffect(() => {
    if (!end || learn || saved.current) return;
    saved.current = true;
    const rows: Card[] = [];
    for (let p = me; p < steps.length; p += 2) {
      const epd = p ? steps[p - 1].epd : START;
      const id = cardIdFor(cards, course.color, epd, steps[p].uci);
      const ok = !miss.has(p);
      const old = cardFor(cards, course.color, epd, steps[p].uci);
      if (old) {
        if (old.source === 'kurs' && (isDue(old) || !ok)) rows.push(review(old, ok));
        continue;
      }
      const fresh: Card = {
        id,
        color: course.color,
        epd,
        line: line.sans.slice(0, p),
        source: 'kurs',
        course: course.id,
        opening: course.name,
        best: steps[p].uci,
        bestSan: steps[p].san,
        box: 0,
        due: 0,
        reps: 0,
        lapses: 0,
        added: Date.now(),
        note: p + 1 === steps.length ? line.note : undefined,
      };
      rows.push(review(fresh, ok));
    }
    if (rows.length) void save(rows);
    // Nur einmal am Ende der Variante speichern
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [end]);

  const help = learn || miss.has(i);
  const main: Arrow | undefined = myTurn && help ? { uci: steps[i].uci, kind: learn ? 'hint' : 'best' } : undefined;
  // Was dieser Kurs in der gezeigten Stellung vorsieht
  const tags = useMemo(() => {
    const t = new Map<string, string>();
    for (const l of course.lines) {
      const w = walk(l.sans);
      const k = [START, ...w.map((x) => x.epd)].indexOf(cur);
      if (k >= 0 && w[k]) t.set(w[k].uci, 'Kurs');
    }
    return t;
  }, [course, cur]);
  const opt = useOptions(cur, course.color, open && (myTurn || !live || end), [...tags.keys()]);
  const test = checking ? after(cur, checking) : null;
  const v = usePlan(end ? line : null, cur);
  const arrows = checking ? [] : v.key ? v.arrows : open ? optionArrows(opt, hover, main) : main ? [main] : v.arrows;
  // Beim Lernen steht der Grund neben dem Zug: zum letzten Zug des Gegners und zu dem, den du gleich spielst
  const why = (line.notes ?? []).filter((n) => (live ? learn && !end && (n.ply === i - 1 || (myTurn && n.ply === i)) : n.ply === i - 1));

  const onMove = async (u: string) => {
    const want = steps[i];
    if (u === want.uci) return play(i + 1);
    const id = ++token.current;
    const san = fig(after(cur, u)?.san ?? '');
    const aber = help ? `aber ${fig(want.san)}.` : 'aber einen anderen Zug. Findest du ihn?';
    const t0 = performance.now();
    setChecking(u);
    try {
      const v = await judge(cur, u, 15);
      await dwell(t0);
      if (token.current !== id) return;
      if (tags.has(u)) setMsg({ tone: '', text: `${san} gehört zu einer anderen Variante dieses Kurses. Hier spielst du ${aber}` });
      else if (v.loss < EQUAL) setMsg({ tone: '', text: `${san} ist auch gut. In dieser Variante spielst du ${aber}` });
      else {
        // Im Rückblick oder nach dem Ende ist es nur noch Ausprobieren
        if (!learn && live && !saved.current) setMiss((m) => new Set(m).add(i));
        setMsg({ tone: 'bad', text: `${san} kostet ${Math.round(v.loss)} Prozentpunkte Gewinnchance. Richtig ist ${fig(want.san)}.` });
      }
    } catch (e) {
      if (token.current !== id) return;
      setMsg({ tone: 'bad', text: (e as Error).message });
    }
    setChecking(null);
    setNonce((n) => n + 1);
  };
  return (
    <>
      <header className="page-head">
        <div>
          <p className="crumb">
            <button className="link" onClick={onClose}>
              {course.name}
            </button>
          </p>
          <h1>
            <Prose text={line.name} />
          </h1>
        </div>
        <div className="with-help">
          <span className="tag">{learn ? 'Lernen' : 'Abfrage'}</span>
          <ModeHelp id={learn ? 'lernen' : 'abfragen'} />
        </div>
      </header>
      <div className="study">
        <div className="study-board">
          <div className="board-wrap">
            <Board epd={v.board?.epd ?? test?.epd ?? cur} quiet={!!v.board} side={course.color} last={v.board ? v.board.last : test ? { epd: cur, uci: test.uci } : i ? { epd: i > 1 ? steps[i - 2].epd : START, uci: steps[i - 1].uci } : null} arrows={arrows} nonce={nonce} onMove={myTurn && !checking ? (u) => void onMove(u) : undefined} />
          </div>
          <StepNav at={i} max={max} go={go}>
            <OptionsToggle open={open} set={setOpen} />
          </StepNav>
        </div>
        <div className="study-info task" aria-live="polite">
          <MoveLine sans={line.sans.slice(0, max)} at={i} go={go} />
          {!end && (
            <>
              <h2>{checking ? 'Stockfish prüft deinen Zug …' : !myTurn ? (live ? 'Dein Gegner zieht …' : 'Rückblick') : help ? `Spiele ${moveLabel(steps[i].san, i)}` : 'Was spielst du hier?'}</h2>
              {msg && <p className={`note ${msg.tone}`}>{msg.text}</p>}
              {!checking &&
                why.map((n) => (
                  <p key={n.ply} className="line-why">
                    <b className="mv">{moveLabel(line.sans[n.ply], n.ply)}</b> <Prose text={n.text} />
                  </p>
                ))}
              {!live && !checking && !msg && <p className="muted">{myTurn ? 'Spiel ab hier noch einmal oder geh mit „Zug vor“ wieder nach vorn.' : 'Mit „Zug vor“ geht es wieder nach vorn.'}</p>}
              {live && myTurn && !learn && !help && <p className="muted small">Zugmöglichkeiten zählen als nicht gewusst.</p>}
              <progress value={i} max={steps.length} aria-label="Fortschritt in der Variante" />
            </>
          )}
          {end && (
            <>
              <h2>{learn ? 'Variante gesehen' : miss.size ? `${miss.size} ${miss.size === 1 ? 'Zug ist' : 'Züge sind'} noch unsicher` : 'Fehlerfrei'}</h2>
              {!v.plan && line.note && (
                <p className="note good">
                  <Prose text={line.note} />
                </p>
              )}
              <p className="muted">{learn ? 'Jetzt spielst du sie ohne Pfeile. Danach kommt sie in deine Wiederholung.' : 'Die Stellungen dieser Variante sind jetzt in deiner Wiederholung.'}</p>
              <div className="row">
                {learn && (
                  <button className="primary big" autoFocus onClick={onTest}>
                    Ohne Hilfe spielen
                  </button>
                )}
                {!learn && miss.size > 0 && (
                  <button
                    className="primary big"
                    autoFocus
                    onClick={() => {
                      setMiss(new Set());
                      saved.current = false;
                      play(0);
                    }}
                  >
                    Noch einmal
                  </button>
                )}
                {!learn && onNext && (
                  <button className={miss.size ? '' : 'primary big'} autoFocus={!miss.size} onClick={onNext}>
                    Nächste Variante
                  </button>
                )}
                <button onClick={onClose}>Zur Übersicht</button>
              </div>
              <PlanList v={v} />
            </>
          )}
          {open && (myTurn || !live || end) && <OptionList opt={opt} tags={tags} onHover={setHover} play={myTurn && !checking ? (o) => void onMove(o.uci) : undefined} />}
          <p className="links">
            <a href={href('baum', course.color, line.sans.slice(0, i).join('_') || 'start')}>Im Zugbaum ansehen</a>
          </p>
        </div>
      </div>
    </>
  );
}
