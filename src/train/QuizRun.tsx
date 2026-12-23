import { useEffect, useMemo, useState } from 'react';
import { START, lineText, walk } from '../lib/chess';
import type { Pack } from '../lib/pack';
import type { QuizQuestion } from '../lib/quiz';
import { plain } from '../lib/repertoire';
import { useStore } from '../lib/store';
import { Prose } from '../ui/bits';
import { Board } from '../ui/Board';
import { play } from '../ui/sound';
import { ModeHelp } from '../ui/ModeInfo';
import { PlanList, usePlan } from '../ui/Replies';

const KEYS = ['1', '2', '3', '4'];

function Question({ q, pack, last, onDone }: { q: QuizQuestion; pack: Pack; last: boolean; onDone: (ok: boolean) => void }) {
  const [pick, setPick] = useState<number | null>(null);
  const steps = useMemo(() => walk(q.sans), [q]);
  const epd = steps.at(-1)?.epd ?? START;
  const lastMove = steps.length ? { epd: steps.at(-2)?.epd ?? START, uci: steps.at(-1)!.uci } : null;
  const answered = pick !== null;
  const right = answered && q.options[pick].ok;
  const v = usePlan(answered ? q.line : null, epd);
  useEffect(() => {
    if (pick !== null) play(q.options[pick].ok ? 'right' : 'wrong');
  }, [pick, q]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.target instanceof HTMLInputElement) return;
      const i = KEYS.indexOf(e.key);
      if (!answered && i >= 0 && i < q.options.length) {
        e.preventDefault();
        setPick(i);
      } else if (answered && e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        onDone(right);
      }
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [answered, right, q, onDone]);
  return (
    <div className="study quiz">
      <div className="study-board">
        <div className="board-wrap">
          <Board epd={v.board?.epd ?? epd} side={pack.side} last={v.board ? v.board.last : lastMove} arrows={v.arrows} still label="Stellung der Quizfrage" />
        </div>
      </div>
      <div className="study-info task" aria-live="polite">
        {q.kind === 'plan' && <p className="muted">{plain(q.line.name)}</p>}
        {(q.kind === 'plan' || answered) && <p className="mv">{lineText(q.sans)}</p>}
        <h2>{q.prompt}</h2>
        <div className="quiz-options" role="group" aria-label="Antworten">
          {q.options.map((o, i) => {
            const state = !answered ? '' : o.ok ? ' right' : i === pick ? ' wrong' : ' dim';
            return (
              <button key={o.line} className={`quiz-option${state}`} disabled={answered} aria-pressed={i === pick} onClick={() => setPick(i)}>
                <kbd aria-hidden="true">{i + 1}</kbd>
                <span>
                  <Prose text={o.text} />
                </span>
              </button>
            );
          })}
        </div>
        {answered && (
          <>
            <p className={`note ${right ? 'good' : 'bad'}`}>{right ? 'Richtig!' : 'Nicht ganz. Die richtige Antwort ist grün markiert.'}</p>
            {q.kind === 'name' && !v.plan && q.line.plan && (
              <p>
                <b>{plain(q.line.name)}:</b> <Prose text={q.line.plan} />
              </p>
            )}
            <button className="primary big" autoFocus onClick={() => onDone(right)}>
              {last ? 'Auswertung' : 'Nächste Frage'}
            </button>
            <PlanList v={v} />
          </>
        )}
        {!answered && <p className="muted small">Tipp: Antworten auch mit den Tasten 1 bis {q.options.length}.</p>}
      </div>
    </div>
  );
}

export function QuizRun({ pack, questions, onAgain, onFinish, finishLabel = 'Fertig' }: { pack: Pack; questions: QuizQuestion[]; onAgain?: () => void; onFinish: () => void; finishLabel?: string }) {
  const logActivity = useStore((s) => s.logActivity);
  const [i, setI] = useState(0);
  const [ok, setOk] = useState(0);
  if (!questions.length)
    return (
      <p className="empty">
        Für ein Quiz hat diese Eröffnung noch zu wenige Varianten.{' '}
        <button className="link" onClick={onFinish}>
          {finishLabel}
        </button>
      </p>
    );
  if (i >= questions.length)
    return (
      <section className="daily done-round">
        <h1>
          {ok} von {questions.length} richtig
        </h1>
        <p className="muted">
          {ok === questions.length
            ? 'Du erkennst die Varianten und kennst ihre Pläne. Genau das hilft, wenn der Gegner abweicht.'
            : 'Wer Stellungen und Pläne erkennt, findet sich auch zurecht, wenn der Gegner vom Buch abweicht. Eine zweite Runde lohnt sich.'}
        </p>
        <div className="row">
          {onAgain && (
            <button className="primary big" autoFocus onClick={onAgain}>
              Noch eine Runde
            </button>
          )}
          <button className={onAgain ? 'big' : 'primary big'} autoFocus={!onAgain} onClick={onFinish}>
            {finishLabel}
          </button>
        </div>
      </section>
    );
  return (
    <>
      <div className="with-help">
        <p className="crumb">
          {pack.name} · Varianten-Quiz · Frage {i + 1} von {questions.length}
        </p>
        <ModeHelp id="quiz" />
      </div>
      <Question
        key={questions[i].kind + questions[i].line.id + i}
        q={questions[i]}
        pack={pack}
        last={i === questions.length - 1}
        onDone={(right) => {
          void logActivity(1);
          if (right) setOk((x) => x + 1);
          setI((x) => x + 1);
        }}
      />
    </>
  );
}
