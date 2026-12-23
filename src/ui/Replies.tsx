// Wie es nach einer Variante weitergeht: links die Züge des Gegners, rechts deine Antwort, jede Antwort in ihrer Farbe.
// Dieselben Farben tragen die Pfeile auf dem Brett. Zeigen oder Antippen einer Zeile zeigt nur diese Pfeile.
import { useEffect, useMemo, useState } from 'react';
import { fig } from '../lib/chess';
import { linePlan, type LinePlan, type PlanLine, type ReplyGroup } from '../lib/replies';
import type { Arrow } from './Board';
import { Prose } from './bits';
import { Help } from './Help';

const SETUP = 'setup';
const KINDS = ['r0', 'r1', 'r2', 'r3'] as const;

function groupArrows(groups: ReplyGroup[]): Arrow[] {
  const theirs = new Map<string, Arrow>();
  const mine = new Map<string, Arrow>();
  for (const g of groups) {
    const base = { kind: KINDS[g.tone], label: String(g.tone + 1) };
    for (const m of g.on) theirs.set(m.uci, { ...base, uci: m.uci, epd: m.epd, thin: true });
    for (const m of g.play) mine.set(g.tone + m.uci, { ...base, uci: m.uci, epd: m.epd });
  }
  return [...theirs.values(), ...mine.values()];
}

const setupArrows = (p: LinePlan): Arrow[] =>
  p.setup.flatMap((alts, i) => alts.flatMap(({ move }) => (move ? [{ kind: 'setup' as const, uci: move.uci, epd: move.epd, label: String(i + 1) }] : [])));

export interface PlanView {
  plan: LinePlan | null;
  /** gewählte Zeile */
  key: string | null;
  hover: (key: string | null) => void;
  pin: (key: string) => void;
  /** Pfeile für das Brett; leer, wenn das Brett eine andere Stellung zeigt */
  arrows: Arrow[];
  /** andere Stellung, die das Brett für die gewählte Zeile zeigen soll */
  board: { epd: string; last: { epd: string; uci: string } | null } | null;
}

/** cur = Stellung, die das Brett gerade zeigt; on = false blendet alles aus */
export function usePlan(line: PlanLine | null | undefined, cur: string, on = true): PlanView {
  const plan = useMemo(() => (line && on ? linePlan(line) : null), [line, on]);
  const [over, hover] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  useEffect(() => {
    hover(null);
    setPinned(null);
  }, [plan]);
  // Wer zu einer anderen Stellung blättert, will diese sehen
  useEffect(() => setPinned(null), [cur]);
  const key = over ?? pinned;
  return useMemo(() => {
    const base = { plan, key, hover, pin: (k: string) => setPinned((p) => (p === k ? null : k)) };
    if (!plan) return { ...base, arrows: [], board: null };
    const g = [...plan.now, ...plan.other].find((x) => x.key === key);
    const target = g ?? plan;
    if (!key && plan.epd !== cur) return { ...base, arrows: [], board: null };
    const arrows = g ? groupArrows([g]) : key === SETUP || !plan.now.length ? setupArrows(plan) : groupArrows(plan.now);
    return { ...base, arrows, board: target.epd === cur ? null : { epd: target.epd, last: target.last } };
  }, [plan, key, cur]);
}

const Moves = ({ sans, sep }: { sans: string[]; sep: string }) => (
  <>
    {sans.map((s, i) => (
      <span key={s}>
        {i > 0 && sep}
        <span className="mv">{fig(s)}</span>
      </span>
    ))}
  </>
);

/** Bedienung einer Zeile: Zeigen und Tastatur zeigen kurz, Klick oder Antippen hält fest */
const rowProps = (v: PlanView, key: string) => ({
  type: 'button' as const,
  'aria-pressed': v.key === key,
  onPointerEnter: (e: React.PointerEvent) => e.pointerType === 'mouse' && v.hover(key),
  onPointerLeave: (e: React.PointerEvent) => e.pointerType === 'mouse' && v.hover(null),
  onFocus: (e: React.FocusEvent) => e.currentTarget.matches(':focus-visible') && v.hover(key),
  onBlur: () => v.hover(null),
  onClick: () => v.pin(key),
});

function Row({ g, v }: { g: ReplyGroup; v: PlanView }) {
  const before = g.instead || g.after?.length;
  return (
    <li>
      <button className={`reply tone-${g.tone}${v.key && v.key !== g.key ? ' dim' : ''}`} {...rowProps(v, g.key)}>
        <span className="reply-no" aria-hidden="true">
          {g.tone + 1}
        </span>
        <span className="reply-moves">
          <span>
            {before && (
              <span className="muted">
                {g.instead && (
                  <>
                    statt <span className="mv">{fig(g.instead)}</span>
                  </>
                )}
                {g.after?.length ? (
                  <>
                    nach <Moves sans={g.after} sep=" " />
                  </>
                ) : null}
                {': '}
              </span>
            )}
            <span className="sr">Gegen </span>
            <Moves sans={g.on.map((m) => m.san)} sep=", " />
          </span>
          <span className="reply-to" aria-hidden="true">
            →
          </span>
          <span className="sr"> spielst du </span>
          <b className="reply-own">
            <Moves sans={g.play.map((m) => m.san)} sep=" oder " />
          </b>
        </span>
        {g.why && (
          <span className="reply-why">
            <Prose text={g.why} />
          </span>
        )}
      </button>
    </li>
  );
}

/** Antworten, weiterer Aufbau und Merksatz zu einer Variante. Die Pfeile kommen über usePlan auf das Brett. */
export function PlanList({ v }: { v: PlanView }) {
  const p = v.plan;
  if (!p) return null;
  return (
    <div className="replies">
      <div className="with-help">
        <h3>So geht es weiter</h3>
        <Help about="farbige Pfeile">
          <p>
            Jede Farbe ist eine Antwort von dir. Die <b>dünnen Pfeile</b> sind Züge deines Gegners, der <b>dicke Pfeil</b> in derselben Farbe ist deine Antwort darauf.
          </p>
          <p>Zeige auf eine Zeile oder tippe sie an: Dann bleiben nur ihre Pfeile stehen.</p>
          <p>
            Dein <b>Aufbau</b> gilt, solange dein Gegner nichts angreift oder schlägt.
          </p>
        </Help>
      </div>
      {p.now.length > 0 && (
        <>
          <p className="reply-head" aria-hidden="true">
            Dein Gegner spielt → du antwortest
          </p>
          <ul>
            {p.now.map((g) => (
              <Row key={g.key} g={g} v={v} />
            ))}
          </ul>
        </>
      )}
      {p.setup.length > 0 && (
        <button className={`reply tone-setup${v.key && v.key !== SETUP ? ' dim' : ''}`} {...rowProps(v, SETUP)}>
          <span className="reply-moves">
            <span className="muted">{p.now.length ? 'Danach dein Aufbau:' : 'Dein weiterer Aufbau:'}</span>
            {p.setup.map((alts, i) => (
              <span key={i} className="reply-step">
                <span className="reply-no">{i + 1}</span>
                <Moves sans={alts.map((a) => a.san)} sep=" oder " />
              </span>
            ))}
          </span>
        </button>
      )}
      {p.other.length > 0 && (
        <>
          <p className="reply-head">Weicht dein Gegner {p.other.every((g) => g.after) ? 'später' : 'früher'} ab</p>
          <ul>
            {p.other.map((g) => (
              <Row key={g.key} g={g} v={v} />
            ))}
          </ul>
        </>
      )}
      {p.remember && (
        <p className="reply-remember">
          <b>Merke:</b> <Prose text={p.remember} />
        </p>
      )}
    </div>
  );
}
