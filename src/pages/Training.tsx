import { useEffect, useMemo, useState } from 'react';
import type { Mistake } from '../lib/analysis';
import { START, lineText, walk } from '../lib/chess';
import { GUIDE_COURSES } from '../lib/guides';
import { de, family, gameGroup } from '../lib/openings';
import type { Pack } from '../lib/pack';
import { packSummary, treeModel } from '../lib/repertoire';
import { MedalCounts } from '../ui/medal';
import { STEPS, cardFor, cardId, dueCards, isDue } from '../lib/srs';
import { useStore } from '../lib/store';
import type { Card, Color, Course } from '../lib/types';
import { AnalysisStatus, Prose, colorName, num } from '../ui/bits';
import { useData } from '../ui/data';
import { href } from '../ui/router';
import { ModeHelp, ModeList } from '../ui/ModeInfo';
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
  return <CardSession queue={queue} title={group ? `Fehler: ${de(group)}` : 'Deine Übungen'} />;
}

/** Gibt es zu jedem eigenen Zug einer Kursvariante eine Karte (mit genau diesem Zug)? */
export function lineKnown(c: Course, sans: string[], cards: Map<string, Card>): boolean {
  const me = c.color === 'white' ? 0 : 1;
  const steps = walk(sans);
  const epds = [START, ...steps.map((s) => s.epd)];
  return steps.every((s, i) => i % 2 !== me || !!cardFor(cards, c.color, epds[i], s.uci));
}

function CoursePage({ id }: { id: string }) {
  const own = useStore((s) => s.courses);
  const cards = useStore((s) => s.cards);
  const remove = useStore((s) => s.removeCourse);
  const course = GUIDE_COURSES.find((c) => c.id === id) ?? own.get(id);
  const [run, setRun] = useState<{ i: number; learn: boolean } | null>(null);
  const known = useMemo(() => course?.lines.map((l) => lineKnown(course, l.sans, cards)) ?? [], [course, cards]);
  if (!course)
    return (
      <p className="empty">
        Diesen Kurs gibt es nicht. <a href={href('training')}>Zum Training</a>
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
            <a href={href('training')}>Training</a>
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
              location.hash = href('training');
            }
          }}
        >
          Kurs löschen
        </button>
      )}
    </>
  );
}

function CourseTile({ c, cards }: { c: Course; cards: Map<string, Card> }) {
  const n = c.lines.filter((l) => lineKnown(c, l.sans, cards)).length;
  return (
    <li>
      <a href={href('training', 'kurs', c.id)}>
        <b>{c.name}</b>
        <span className="muted">
          für {colorName(c.color)}, {n ? `${n} von ${c.lines.length} Varianten gelernt` : `${c.lines.length} Varianten`}
        </span>
        {n > 0 && <progress value={n} max={c.lines.length} aria-label="Fortschritt" />}
      </a>
    </li>
  );
}

const ORIGIN: Record<Pack['origin'], string> = { kuratiert: 'ausgearbeitet', basis: 'Grundkurs', automatisch: 'selbst erstellt' };

function PackTile({ p, cards, played, mine }: { p: Pack; cards: Map<string, Card>; played: number; mine: boolean }) {
  const sum = packSummary(treeModel(p, cards));
  const grown = sum.total - sum.knospe;
  return (
    <li>
      <a href={href('repertoire', p.id)}>
        <b>{p.name}</b>
        <span className="muted">
          mit {colorName(p.side)}, {ORIGIN[p.origin]}
          {mine ? ', in deinem Repertoire' : played ? `, ${num(played)} deiner Partien` : ''}
        </span>
        <span className="muted small">{grown ? `${grown} von ${sum.total} Varianten begonnen` : `${sum.total} Varianten`}</span>
        {grown > 0 && <MedalCounts c={sum} />}
      </a>
    </li>
  );
}

function Hub() {
  const packs = useStore((s) => s.packs);
  const repertoire = useStore((s) => s.settings.repertoire);
  const { reports, games } = useData();
  const cards = useStore((s) => s.cards);
  const own = useStore((s) => s.courses);
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 30_000);
    return () => clearInterval(t);
  }, []);
  const due = dueCards(cards.values()).length;
  const fresh = mistakeCards([...reports.white.mistakes, ...reports.black.mistakes]).filter((c) => !cards.has(c.id)).length;
  const solid = [...cards.values()].filter((c) => c.box >= 4).length;
  // Alle Eröffnungen; gibt es zu einer Familie ein ausgearbeitetes Paket, fällt der Grundkurs weg
  const openings = useMemo(() => {
    const played = new Map<string, number>();
    for (const g of games) {
      const k = `${g.color}|${family(gameGroup(g))}`;
      played.set(k, (played.get(k) ?? 0) + 1);
    }
    const all = [...packs.values()];
    const key = (p: Pack) => `${p.side}|${family(p.nameEn)}`;
    const curated = new Set(all.filter((p) => p.origin === 'kuratiert').map(key));
    const mine = new Set(repertoire);
    return all
      .filter((p) => mine.has(p.id) || p.origin !== 'basis' || !curated.has(key(p)))
      .map((p) => ({ p, played: played.get(key(p)) ?? 0, mine: mine.has(p.id) }))
      .sort((a, b) => Number(b.mine) - Number(a.mine) || b.played - a.played || a.p.name.localeCompare(b.p.name, 'de'));
  }, [games, packs, repertoire]);
  const drills = [...reports.white.openings, ...reports.black.openings]
    .filter((o) => o.n >= 5 && o.group !== 'Sonstige')
    .sort((a, b) => b.n - a.n)
    .slice(0, 8);
  const nextDue = [...cards.values()].filter((c) => !isDue(c)).sort((a, b) => a.due - b.due)[0];
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Training</h1>
          <p className="muted">{cards.size ? `${num(cards.size)} ${cards.size === 1 ? 'Stellung' : 'Stellungen'} in Wiederholung, ${num(solid)} davon gefestigt` : 'Noch keine Stellungen geübt'}</p>
        </div>
      </header>
      <AnalysisStatus />
      <section className="hero">
        <div>
          <div className="with-help">
            <h2>{due ? `${num(due)} ${due === 1 ? 'Stellung ist' : 'Stellungen sind'} fällig` : fresh ? 'Deine Fehler üben' : 'Nichts fällig'}</h2>
            <ModeHelp id={['wiederholen', 'fehler']} />
          </div>
          <p>
            {due || fresh
              ? `Du siehst eine Stellung und suchst den besten Zug.${fresh ? ` ${num(fresh)} Fehler aus deinen Partien hast du noch nicht geübt, je Runde kommen bis zu ${NEW_PER_SESSION} dazu.` : ''}`
              : nextDue
                ? `Die nächste Wiederholung kommt am ${new Date(nextDue.due).toLocaleString('de-DE', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}.`
                : 'Lade deine Partien oder beginne unten einen Kurs.'}
          </p>
        </div>
        {(due > 0 || fresh > 0) && (
          <a className="button primary big" href={href('training', 'fehler')}>
            Üben
          </a>
        )}
      </section>
      {drills.length > 0 && (
        <section>
          <div className="with-help">
            <h2>Gegen deine häufigsten Gegnerzüge spielen</h2>
            <ModeHelp id="gegnerzuege" />
          </div>
          <ul className="tilesgrid">
            {drills.map((o) => (
              <li key={o.key}>
                <a href={href('training', 'varianten', o.color, o.group)}>
                  <b>{de(o.group)}</b>
                  <span className="muted">
                    mit {colorName(o.color)}, {num(o.n)} Partien
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
      {own.size > 0 && (
        <section>
          <h2>Deine eigenen Kurse</h2>
          <ul className="tilesgrid">
            {[...own.values()].map((c) => (
              <CourseTile key={c.id} c={c} cards={cards} />
            ))}
          </ul>
        </section>
      )}
      <section>
        <h2>Alle Eröffnungen</h2>
        <p className="muted">
          Jede Eröffnung hat eine eigene Seite mit Baum, Varianten, Fallen und Rätseln. Was hier fehlt, kannst du im <a href={href('lexikon')}>Lexikon</a> als Eröffnung anlegen.
        </p>
        <ul className="tilesgrid">
          {openings.map(({ p, played, mine }) => (
            <PackTile key={p.id} p={p} cards={cards} played={played} mine={mine} />
          ))}
        </ul>
      </section>
      <section>
        <h2>Welche Übung wofür?</h2>
        <ModeList />
      </section>
      <p className="muted">
        Abstände der Wiederholung: {STEPS.slice(1).map((s) => Math.round(s / 86400e3)).join(', ')} Tage. Bei einem Fehler geht es zwei Stufen zurück.
      </p>
    </>
  );
}

export function Training({ parts }: { parts: string[] }) {
  const [kind, a, b] = parts;
  const color = a === 'white' || a === 'black' ? a : undefined;
  const key = parts.join('/');
  if (kind === 'fehler') return <MistakeSession key={key} color={color} group={b} />;
  if (kind === 'varianten' && color && b) return <DrillSession key={key} color={color} group={b} />;
  if (kind === 'kurs' && a) return <CoursePage key={a} id={a} />;
  return <Hub />;
}
