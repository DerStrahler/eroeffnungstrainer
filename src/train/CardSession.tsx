import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { gamesOf } from '../lib/analysis';
import { START, after, fig, lineText, moveLabel, pvToSan, walk } from '../lib/chess';
import { de, nameOf } from '../lib/openings';
import { EQUAL, dwell, judge } from '../lib/options';
import { inWords, review } from '../lib/srs';
import { getEval, useStore } from '../lib/store';
import type { Card } from '../lib/types';
import { Board, type Arrow } from '../ui/Board';
import { Prose, TC, colorName } from '../ui/bits';
import { OptionList, optionArrows, useOptions } from '../ui/options';
import { play } from '../ui/sound';
import { href } from '../ui/router';
import { ModeHelp, type ModeId } from '../ui/ModeInfo';
import { PlanList, usePlan } from '../ui/Replies';
import { lineEndingAt } from '../lib/repertoire';
import { MoveLine, OptionsToggle, StepNav } from './Steps';

const dateText = (t: number): string => new Date(t).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });

type Phase =
  | { k: 'ask'; hint?: string }
  | { k: 'check'; uci: string }
  | { k: 'wrong'; san: string; text: string; refute: string[] }
  | { k: 'right'; uci: string; text: string };

function Ask({ card, onDone, next }: { card: Card; onDone: (ok: boolean) => void; next: string }) {
  const steps = useMemo(() => walk(card.line), [card]);
  const ply = steps.length;
  // Den letzten Gegnerzug sichtbar ausführen
  const [intro, setIntro] = useState(ply > 0);
  const [at, setAt] = useState(Math.max(0, ply - 1));
  const [phase, setPhase] = useState<Phase>({ k: 'ask' });
  const [failed, setFailed] = useState(false);
  // Ab hier steht das Ergebnis fest; weitere Züge sind nur noch Ausprobieren
  const [solved, setSolved] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [pv, setPv] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const token = useRef(0);
  useEffect(() => {
    if (phase.k === 'right') play('right');
    else if (phase.k === 'wrong' && phase.san) play('wrong');
  }, [phase]);
  const allGames = useStore((s) => s.games);
  // Woher die Fehlerkarte kommt: deine Partien mit diesem Zug, die neueste zuerst
  const origin = useMemo(() => (card.source === 'fehler' ? gamesOf(card, allGames) : []), [card, allGames]);

  useEffect(() => {
    if (!intro) return;
    const t = setTimeout(() => {
      setIntro(false);
      setAt(ply);
    }, 600);
    return () => clearTimeout(t);
  }, [intro, ply]);

  useEffect(() => {
    let live = true;
    const child = after(card.epd, card.best)?.epd;
    if (child)
      getEval(child, 16).then(
        (e) => live && setPv([card.bestSan, ...pvToSan(child, e.pv, 5)]),
        () => undefined,
      );
    return () => {
      live = false;
    };
  }, [card]);

  // Bis zur Aufgabe, nach der Lösung auch darüber hinaus
  const path = useMemo(() => {
    if (phase.k !== 'right') return steps;
    const own = after(card.epd, phase.uci);
    const tail = phase.uci === card.best && pv.length > 1 ? walk(pv, card.epd) : own ? [own] : [];
    return [...steps, ...tail];
  }, [phase, pv, steps, card]);
  const epdAt = (i: number) => (i ? path[i - 1].epd : START);

  const task = at === ply && !intro;
  const seen = open && task && !solved;
  useEffect(() => {
    if (seen) setFailed(true);
  }, [seen]);

  const go = (i: number) => {
    token.current++;
    setIntro(false);
    setHover(null);
    if (phase.k === 'check') setPhase({ k: 'ask' });
    setNonce((n) => n + 1);
    setAt(i);
  };
  const right = (uci: string, text: string) => {
    setPhase({ k: 'right', uci, text });
    setSolved(true);
    setHover(null);
    setAt(ply + 1);
  };

  const onMove = async (uci: string) => {
    const st = after(card.epd, uci);
    if (!st) return;
    if (uci === card.best) return right(uci, failed && !solved ? 'Genau, das ist der richtige Zug.' : 'Richtig.');
    const id = ++token.current;
    const t0 = performance.now();
    setPhase({ k: 'check', uci });
    try {
      const v = await judge(card.epd, uci, 16);
      if (token.current !== id) return;
      const usual = uci === card.wrongUci;
      if (v.loss < EQUAL && !usual) {
        if (card.source === 'fehler') return right(uci, `${fig(st.san)} ist genauso gut. Stockfish bevorzugt ${fig(card.bestSan)}.`);
        if (solved) return right(uci, `${fig(st.san)} ist auch gut. Im Kurs spielst du hier ${fig(card.bestSan)}.`);
        await dwell(t0);
        if (token.current !== id) return;
        setNonce((n) => n + 1);
        setPhase({ k: 'ask', hint: `${fig(st.san)} ist auch gut. Im Kurs spielst du hier einen anderen Zug. Findest du ihn?` });
        return;
      }
      await dwell(t0);
      if (token.current !== id) return;
      if (!solved) setFailed(true);
      setNonce((n) => n + 1);
      setPhase({
        k: 'wrong',
        san: st.san,
        text: usual && card.wrongCount ? `${fig(st.san)} ist der Zug, den du in deinen Partien spielst. Er kostet dich ${Math.round(card.loss ?? v.loss)} Prozentpunkte Gewinnchance.` : `${fig(st.san)} kostet ${Math.round(v.loss)} Prozentpunkte Gewinnchance.`,
        refute: v.reply,
      });
    } catch (e) {
      if (token.current !== id) return;
      setNonce((n) => n + 1);
      setPhase({ k: 'ask', hint: (e as Error).message });
    }
  };

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!solved || e.key !== 'Enter' || e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement) return;
      e.preventDefault();
      onDone(!failed);
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  });

  const cur = epdAt(at);
  const checking = phase.k === 'check' && task;
  const shown = checking ? (after(card.epd, phase.uci)?.epd ?? cur) : cur;
  const last = checking ? { epd: card.epd, uci: phase.uci } : at ? { epd: epdAt(at - 1), uci: path[at - 1].uci } : null;
  const tags = useMemo(() => {
    const t = new Map([[card.best, card.source === 'kurs' ? 'Kurs' : 'Lösung']]);
    if (card.wrongUci) t.set(card.wrongUci, 'Dein Zug');
    return t;
  }, [card]);
  const opt = useOptions(cur, card.color, open && !intro, at === ply ? [...tags.keys()] : []);
  const main: Arrow | undefined = task && (phase.k === 'wrong' || open) ? { uci: card.best, kind: 'best' } : undefined;
  const arrows = checking ? [] : open ? optionArrows(opt, hover, main) : main ? [main] : [];
  const name = nameOf([START, ...path.slice(0, intro ? ply : at).map((s) => s.epd)]);
  const solutionShown = solved && at > ply;
  // Endet hier eine Variante, zeigt das Brett, wie es je nach Gegnerzug weitergeht
  const packs = useStore((s) => s.packs);
  const solvedEpd = solutionShown && phase.k === 'right' ? path[ply]?.epd : undefined;
  const ending = useMemo(() => (solvedEpd ? lineEndingAt(packs.values(), solvedEpd, card.course?.replace('pack|', '')) : undefined), [packs, solvedEpd, card]);
  const v = usePlan(ending, shown);
  const planText = ending?.plan ?? card.note;
  return (
    <div className="study">
      <div className="study-board">
        <div className="board-wrap">
          <Board epd={v.board?.epd ?? shown} side={card.color} last={v.board ? v.board.last : last} arrows={v.key ? v.arrows : arrows.length ? arrows : v.arrows} quiet={!!v.board} onMove={task && !checking ? (u) => void onMove(u) : undefined} nonce={nonce} />
        </div>
        <StepNav at={at} max={path.length} go={go}>
          <OptionsToggle open={open} set={setOpen} />
        </StepNav>
      </div>
      <div className="study-info task" aria-live="polite">
        <p className="muted">{name ? de(name.name) : at || !ply ? de(card.opening) : 'Grundstellung'}</p>
        <MoveLine sans={path.map((s) => s.san)} at={at} go={go} />
        {!task && !intro && !solutionShown && (
          <>
            <h2>Rückblick</h2>
            <p className="muted">So kam es zu der Stellung. Mit „Zug vor“ geht es zurück zur Aufgabe.</p>
          </>
        )}
        {(task || intro) && phase.k === 'ask' && !solved && (
          <>
            <h2>Finde den besten Zug für {colorName(card.color)}</h2>
            {phase.hint ? (
              <p className="note">{phase.hint}</p>
            ) : (
              card.source === 'fehler' && card.wrongCount && (
                <p className="muted">
                  Hier hast du {card.wrongCount}-mal einen schwachen Zug gespielt
                  {origin[0] ? <>, zuletzt am {dateText(origin[0].t)} gegen {origin[0].oppName} ({TC[origin[0].tc]})</> : null}.
                </p>
              )
            )}
            {!open && (
              <>
                <button
                  onClick={() => {
                    setFailed(true);
                    setPhase({ k: 'wrong', san: '', text: `Der beste Zug ist ${fig(card.bestSan)}. Spiele ihn auf dem Brett.`, refute: [] });
                  }}
                >
                  Lösung zeigen
                </button>
                <p className="muted small">Lösung und Zugmöglichkeiten zählen als nicht gewusst.</p>
              </>
            )}
          </>
        )}
        {checking && <h2>Stockfish prüft deinen Zug …</h2>}
        {task && phase.k === 'wrong' && (
          <>
            <h2>{phase.san ? 'Nicht ganz' : 'Lösung'}</h2>
            <p className={phase.san ? 'note bad' : 'note'}>{phase.text}</p>
            {phase.refute.length > 0 && (
              <p>
                Darauf folgt <span className="mv">{lineText(phase.refute, ply + 1)}</span>.
              </p>
            )}
            {phase.san && !solved && <p>Spiele jetzt den grün markierten Zug.</p>}
          </>
        )}
        {task && solved && (phase.k === 'right' || phase.k === 'ask') && (
          <>
            <h2>Probier einen anderen Zug</h2>
            <p className="muted">Dein Ergebnis steht schon fest und ändert sich dadurch nicht.</p>
          </>
        )}
        {solutionShown && phase.k === 'right' && (
          <>
            <h2>{failed ? 'Gemerkt' : 'Gut gefunden'}</h2>
            <p className="note good">{phase.text}</p>
            {!v.plan && planText && (
              <p>
                <Prose text={planText} />
              </p>
            )}
            {pv.length > 1 && (
              <p>
                So kann es weitergehen: <span className="mv">{lineText(pv, ply)}</span>
              </p>
            )}
          </>
        )}
        {solved && (
          <button className="primary big" onClick={() => onDone(!failed)} autoFocus>
            {next}
          </button>
        )}
        <PlanList v={v} />
        {open && !intro && <OptionList opt={opt} tags={at === ply ? tags : undefined} onHover={setHover} play={task && !checking ? (o) => void onMove(o.uci) : undefined} />}
        <p className="links">
          <a href={href('baum', card.color, card.line.join('_') || 'start')}>Im Zugbaum ansehen</a>
          {solved && origin[0]?.url && (
            <>
              {' · '}
              <a href={origin[0].url} target="_blank" rel="noopener noreferrer">
                Partie vom {dateText(origin[0].t)} auf chess.com
              </a>
            </>
          )}
        </p>
      </div>
    </div>
  );
}

/** onFinish: statt zurück geht es damit weiter (Tagesrunde, Eröffnungsseite); back: Seite, von der die Übung kommt */
/** intro: Übung für den Hinweis beim ersten Mal; fehlt er, gilt „Fehler üben“, wenn alle Karten aus deinen Partien stammen */
export function CardSession({ queue: initial, title, onFinish, finishLabel = 'Fertig', crumb, intro, back = { to: href('analyse'), name: 'Analyse' } }: { queue: Card[]; title: string; onFinish?: () => void; finishLabel?: string; crumb?: ReactNode; intro?: ModeId; back?: { to: string; name: string } }) {
  const mode: ModeId = intro ?? (initial.length && initial.every((c) => c.source === 'fehler') ? 'fehler' : 'wiederholen');
  const [queue, setQueue] = useState(initial);
  const [i, setI] = useState(0);
  const [log, setLog] = useState<{ card: Card; ok: boolean }[]>([]);
  const save = useStore((s) => s.saveCards);
  const head = (
    <header className="page-head">
      <div>
        <p className="crumb">{crumb ?? <a href={back.to}>{back.name}</a>}</p>
        <div className="with-help">
          <h1>{title}</h1>
          <ModeHelp id={mode} />
        </div>
      </div>
      {i < queue.length && (
        <div className="count">
          <span>
            {i + 1} von {queue.length}
          </span>
          <progress value={i} max={queue.length} aria-label="Fortschritt" />
        </div>
      )}
    </header>
  );
  if (!initial.length)
    return (
      <>
        {head}
        <p className="empty">
          Im Moment gibt es hier nichts zu üben.{' '}
          {onFinish ? (
            <button className="link" onClick={onFinish}>
              {finishLabel}
            </button>
          ) : (
            <a href={back.to}>Zurück: {back.name}</a>
          )}
        </p>
      </>
    );
  if (i >= queue.length) {
    const first = new Map<string, { card: Card; ok: boolean }>();
    for (const l of log) if (!first.has(l.card.id)) first.set(l.card.id, l);
    const good = [...first.values()].filter((l) => l.ok).length;
    return (
      <>
        {head}
        <div className="done">
          <h2>{good === first.size ? 'Alles auf Anhieb richtig!' : 'Übung geschafft'}</h2>
          <div className="stat-row">
            <div className="stat good">
              <b>{good}</b>
              <span>auf Anhieb richtig</span>
            </div>
            <div className="stat">
              <b>{first.size - good}</b>
              <span>{first.size - good === 1 ? 'kommt bald wieder' : 'kommen bald wieder'}</span>
            </div>
            <div className="stat">
              <b>{first.size}</b>
              <span>{first.size === 1 ? 'Stellung geübt' : 'Stellungen geübt'}</span>
            </div>
          </div>
          <ul className="lines">
            {[...first.values()].map(({ card, ok }) => (
              <li key={card.id}>
                <span>
                  <span className={`tag ${ok ? 'ok' : 'mistake'}`}>{ok ? 'Richtig' : 'Falsch'}</span> <span className="mv">{moveLabel(card.bestSan, card.line.length)}</span>
                </span>
                <span className="muted">
                  {de(card.opening)}, wieder {inWords(card.due - Date.now())}
                </span>
              </li>
            ))}
          </ul>
          {onFinish ? (
            <button className="primary big" onClick={onFinish}>
              {finishLabel}
            </button>
          ) : (
            <a className="button primary big" href={back.to}>
              Fertig
            </a>
          )}
        </div>
      </>
    );
  }
  const card = queue[i];
  return (
    <>
      {head}
      <Ask
        key={`${card.id}-${i}`}
        card={card}
        next={i + 1 < queue.length ? 'Weiter' : 'Auswertung'}
        onDone={(ok) => {
          const repeat = log.some((l) => l.card.id === card.id);
          // Der zweite Versuch in derselben Runde zählt nicht für den Abstand
          const c = repeat ? card : review(card, ok);
          if (!repeat) void save([c]);
          setLog([...log, { card: c, ok }]);
          if (!ok) setQueue([...queue, c]);
          setI(i + 1);
        }}
      />
    </>
  );
}
