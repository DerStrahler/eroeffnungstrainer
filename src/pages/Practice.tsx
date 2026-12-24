import { useMemo, useState } from 'react';
import type { Mistake } from '../lib/analysis';
import { START, lineText, walk } from '../lib/chess';
import { de } from '../lib/openings';
import { cardFor, cardId, dueCards, isDue } from '../lib/srs';
import { useStore } from '../lib/store';
import type { Card, Color, Course } from '../lib/types';
import { Prose, colorName } from '../ui/bits';
import { useData } from '../ui/data';
import { href } from '../ui/router';
import { CardSession } from '../train/CardSession';
import { DrillSession } from '../train/DrillSession';
import { LineRun } from '../train/LineRun';
import { bestSan } from './Overview';

const NEW_PER_SESSION = 10;

/** Macht aus Fehlern Übungskarten; je Stellung zählt der teuerste Fehler. */
export function mistakeCards(ms: Mistake[]): Card[] {
  const out = new Map<string, Card>();
  for (const m of ms) {
    const id = cardId(m.color, m.epd);
    if (out.has(id) || !m.before.best) continue;
    out.set(id, {
      id,
      color: m.color,
      epd: m.epd,
      line: m.line,
      source: 'fehler',
      opening: m.group,
      best: m.before.best,
      bestSan: bestSan(m),
      wrongUci: m.uci,
      wrongSan: m.san,
      wrongCount: m.n,
      loss: m.loss,
      box: 0,
      due: 0,
      reps: 0,
      lapses: 0,
      added: Date.now(),
    });
  }
  return [...out.values()];
}

function MistakeSession({ color, group }: { color?: Color; group?: string }) {
  const { reports } = useData();
  const cards = useStore((s) => s.cards);
  // Auswahl einmal zu Beginn festlegen, sonst verschiebt sie sich beim Üben
  const [queue] = useState(() => {
    const all = [...reports.white.mistakes, ...reports.black.mistakes].sort((a, b) => b.weight - a.weight);
    if (group && color) {
      const list = mistakeCards(all.filter((m) => m.color === color && m.group === group)).map((c) => cards.get(c.id) ?? c);
      return [...list].sort((a, b) => Number(isDue(b)) - Number(isDue(a))).slice(0, 12);
    }
    const fresh = mistakeCards(all).filter((c) => !cards.has(c.id));
    return [...dueCards(cards.values()).slice(0, 30), ...fresh.slice(0, NEW_PER_SESSION)];
  });
  if (group && color) return <CardSession queue={queue} title={`Fehler: ${de(group)}`} back={{ to: href('eroeffnung', color, group), name: de(group) }} />;
  return <CardSession queue={queue} title="Deine Übungen" />;
}

/** Gibt es zu jedem eigenen Zug einer Kursvariante eine Karte (mit genau diesem Zug)? */
export function lineKnown(c: Course, sans: string[], cards: Map<string, Card>): boolean {
  const me = c.color === 'white' ? 0 : 1;
  const steps = walk(sans);
  const epds = [START, ...steps.map((s) => s.epd)];
  return steps.every((s, i) => i % 2 !== me || !!cardFor(cards, c.color, epds[i], s.uci));
}

/** Ein eigener Kurs aus alpha 1.0; neue Kurse sind Eröffnungen im Repertoire */
function CoursePage({ id }: { id: string }) {
  const own = useStore((s) => s.courses);
  const cards = useStore((s) => s.cards);
  const remove = useStore((s) => s.removeCourse);
  const course = own.get(id);
  const [run, setRun] = useState<{ i: number; learn: boolean } | null>(null);
  const known = useMemo(() => course?.lines.map((l) => lineKnown(course, l.sans, cards)) ?? [], [course, cards]);
  if (!course)
    return (
      <p className="empty">
        Diesen Kurs gibt es nicht. <a href={href('lexikon')}>Zum Lexikon</a>
      </p>
    );
  const next = known.indexOf(false);
  if (run)
    return (
      <LineRun
        key={`${run.i}-${run.learn}`}
        course={course}
        index={run.i}
        learn={run.learn}
        onTest={() => setRun({ i: run.i, learn: false })}
        onNext={next >= 0 && next !== run.i ? () => setRun({ i: next, learn: true }) : undefined}
        onClose={() => setRun(null)}
      />
    );
  return (
    <>
      <header className="page-head">
        <div>
          <p className="crumb">
            <a href={href('lexikon')}>Lexikon</a>
          </p>
          <h1>
            {course.name} <small>für {colorName(course.color)}</small>
          </h1>
          <p className="muted">
            {known.filter(Boolean).length} von {course.lines.length} Varianten gelernt
          </p>
        </div>
        <button className="primary big" onClick={() => setRun(next >= 0 ? { i: next, learn: true } : { i: Math.floor(Math.random() * course.lines.length), learn: false })}>
          {next === 0 ? 'Erste Variante lernen' : next > 0 ? 'Nächste Variante lernen' : 'Zufällige Variante abfragen'}
        </button>
      </header>
      <ol className="courselines">
        {course.lines.map((l, i) => (
          <li key={i}>
            <div>
              <b>
                <Prose text={l.name} />
              </b>{' '}
              {known[i] && <span className="tag ok">Gelernt</span>}
              <p className="mv">{lineText(l.sans)}</p>
              {l.note && (
                <p className="muted">
                  <Prose text={l.note} />
                </p>
              )}
            </div>
            <div className="row">
              <button onClick={() => setRun({ i, learn: true })}>Lernen</button>
              <button onClick={() => setRun({ i, learn: false })}>Abfragen</button>
            </div>
          </li>
        ))}
      </ol>
      {course.origin === 'auto' && (
        <button
          className="link"
          onClick={() => {
            if (confirm(`Kurs „${course.name}“ mit deinem Lernstand löschen?`)) {
              void remove(course.id);
              location.hash = href('lexikon');
            }
          }}
        >
          Kurs löschen
        </button>
      )}
    </>
  );
}

/** Die eigenen Kurse aus alpha 1.0, falls es noch welche gibt */
export function OwnCourses() {
  const own = useStore((s) => s.courses);
  const cards = useStore((s) => s.cards);
  if (!own.size) return null;
  return (
    <section>
      <h2>Deine eigenen Kurse</h2>
      <ul className="tilesgrid">
        {[...own.values()].map((c) => {
          const n = c.lines.filter((l) => lineKnown(c, l.sans, cards)).length;
          return (
            <li key={c.id}>
              <a href={href('ueben', 'kurs', c.id)}>
                <b>{c.name}</b>
                <span className="muted">
                  für {colorName(c.color)}, {n ? `${n} von ${c.lines.length} Varianten gelernt` : `${c.lines.length} Varianten`}
                </span>
                {n > 0 && <progress value={n} max={c.lines.length} aria-label="Fortschritt" />}
              </a>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Einzelne Übungen ohne eigene Übersicht: Sie starten auf den Seiten Analyse und Lexikon */
export function Practice({ parts }: { parts: string[] }) {
  const [kind, a, b] = parts;
  const color = a === 'white' || a === 'black' ? a : undefined;
  if (kind === 'varianten' && color && b) return <DrillSession color={color} group={b} />;
  if (kind === 'kurs' && a) return <CoursePage id={a} />;
  return <MistakeSession color={color} group={b} />;
}
