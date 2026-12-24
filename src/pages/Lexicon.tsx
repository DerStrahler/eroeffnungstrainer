import { useMemo, useState } from 'react';
import { GUIDES, guideFor } from '../lib/guides';
import { buildCourse, courseError } from '../lib/course';
import { autoPackId, coursePack } from '../lib/repertoire';
import { START, lineText, walk } from '../lib/chess';
import { allOpenings, de, defaultSide, families, family, gameGroup, variationsOf } from '../lib/openings';
import { getEval, getLines, guidePackId, useStore } from '../lib/store';
import type { Color, Opening } from '../lib/types';
import { Board } from '../ui/Board';
import { Progress, Seg, num } from '../ui/bits';
import { GuideText } from '../ui/GuideText';
import { useData } from '../ui/data';
import { MoreOptions } from '../ui/options';
import { go, href } from '../ui/router';
import { OwnCourses } from './Practice';
import { WikiPanel } from './Tree';

export function Lexicon() {
  const [q, setQ] = useState('');
  const { games } = useData();
  const fams = useMemo(() => families(), []);
  const mine = useMemo(() => {
    const c = new Map<string, number>();
    for (const g of games) c.set(gameGroup(g), (c.get(gameGroup(g)) ?? 0) + 1);
    return c;
  }, [games]);
  const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const query = norm(q.trim());
  const words = query.split(/\s+/).filter(Boolean);
  const hits = useMemo(
    () => (query ? allOpenings().filter((o) => {
      const t = norm(`${o.eco} ${o.name} ${de(o.name)} ${o.sans.join(' ')}`);
      return words.every((w) => t.includes(w));
    }).sort((a, b) => a.sans.length - b.sans.length) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [query],
  );
  const guided = [...GUIDES].sort((a, b) => Math.max(0, ...b.families.map((f) => mine.get(f) ?? 0)) - Math.max(0, ...a.families.map((f) => mine.get(f) ?? 0)));
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Eröffnungslexikon</h1>
          <p className="muted">
            {num(allOpenings().length)} benannte Varianten in {fams.length} Eröffnungen
          </p>
        </div>
      </header>
      <input className="search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, ECO-Code oder Züge, z. B. Najdorf, B12 oder e4 c6 d4" aria-label="Eröffnung suchen" />
      {query ? (
        <>
          <p className="muted">{hits.length ? `${num(hits.length)} Treffer` : 'Nichts gefunden. Probiere den englischen Namen oder den ECO-Code.'}</p>
          <ul className="lines">
            {hits.slice(0, 60).map((o) => (
              <li key={o.epd + o.name}>
                <a href={href('lexikon', family(o.name), o.epd)}>{de(o.name)}</a>
                <span className="mv">
                  {o.eco} · {lineText(o.sans)}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <OwnCourses />
          <section>
            <h2>Mit deutscher Erklärung und Kurs</h2>
            <ul className="tilesgrid">
              {guided.map((g) => {
                const n = Math.max(0, ...g.families.map((f) => mine.get(f) ?? 0));
                return (
                  <li key={g.id}>
                    <a href={g.families.length ? href('lexikon', g.families[0]) : href('repertoire', guidePackId(g.id))}>
                      <b>{g.title}</b>
                      <span className="mv">{lineText(g.root.split(' '))}</span>
                      <span className="muted">
                        {g.side === 'white' ? 'für Weiß' : 'für Schwarz'}, {g.lines.length} Varianten{n ? `, ${num(n)} eigene Partien` : ''}
                      </span>
                    </a>
                  </li>
                );
              })}
            </ul>
          </section>
          <section>
            <h2>Alle Eröffnungen</h2>
            <ul className="lines">
              {fams.map((f) => (
                <li key={f.name}>
                  <a href={href('lexikon', f.name)}>{de(f.name)}</a>
                  <span className="mv">
                    {f.eco} · {lineText(f.root.sans)} <span className="muted">({f.count})</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </>
  );
}

function CourseBuilder({ o }: { o: Opening }) {
  const [side, setSide] = useState<Color>(defaultSide(o));
  const [p, setP] = useState<{ v: number; max: number } | null>(null);
  const [err, setErr] = useState('');
  const [ctl, setCtl] = useState<AbortController | null>(null);
  const { trees } = useData();
  const savePack = useStore((s) => s.savePack);
  const packs = useStore((s) => s.packs);
  const repertoire = useStore((s) => s.settings.repertoire);
  const setRep = useStore((s) => s.setRepertoire);
  const have = packs.get(autoPackId(side, de(o.name)));
  // Gibt es die Eröffnung schon ausgearbeitet oder als Grundkurs?
  const better = [...packs.values()].find((p) => p.origin !== 'automatisch' && p.side === side && family(p.nameEn) === family(o.name));
  const build = async () => {
    const c = new AbortController();
    setCtl(c);
    setErr('');
    setP({ v: 0, max: 1 });
    try {
      const course = await buildCourse(o, side, de(o.name), {
        own: trees[side],
        bestMove: async (e) => (await getEval(e, 16)).best, lines: getLines,
        onProgress: (v, max) => setP({ v, max }),
        signal: c.signal,
      });
      const pack = coursePack(course, o.name);
      await savePack(pack);
      setRep([...repertoire, pack.id]);
      go('repertoire', pack.id);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setErr(courseError(e));
    } finally {
      setP(null);
      setCtl(null);
    }
  };
  return (
    <div className="builder">
      <h3>Als Eröffnung lernen</h3>
      <p className="muted">Die App stellt aus Meisterpartien, Zugbewertungen und den Zügen deiner eigenen Gegner bis zu acht Varianten zusammen und nimmt sie in dein Repertoire auf.</p>
      {better && (
        <p>
          Dazu gibt es schon {better.origin === 'kuratiert' ? 'ein ausgearbeitetes Paket' : 'einen Grundkurs'}: <a href={href('repertoire', better.id)}>{better.name}</a>
        </p>
      )}
      {err && (
        <p className="note bad" role="alert">
          {err}
        </p>
      )}
      {p ? (
        <div className="status">
          <Progress value={p.v} max={p.max} label={`Varianten werden gesucht, ${Math.round((100 * p.v) / p.max)} %`} />
          <button onClick={() => ctl?.abort()}>Abbrechen</button>
        </div>
      ) : (
        <div className="row">
          <Seg label="Seite" value={side} onChange={(s) => (setSide(s), setErr(''))} options={[['white', 'Für Weiß'], ['black', 'Für Schwarz']]} />
          {have ? (
            <a className="button primary" href={href('repertoire', have.id)}>
              Eröffnung öffnen
            </a>
          ) : (
            <button className="primary" onClick={() => void build()}>
              {err ? 'Nochmal versuchen' : 'Varianten zusammenstellen'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function LexiconEntry({ fam, epd }: { fam: string; epd?: string }) {
  const vars = useMemo(() => variationsOf(fam), [fam]);
  const root = families().find((f) => f.name === fam)?.root;
  const o = (epd && vars.find((v) => v.epd === epd)) || root;
  const guide = guideFor(fam);
  const [all, setAll] = useState(false);
  if (!o) return <p className="empty">Diese Eröffnung gibt es im Lexikon nicht. <a href={href('lexikon')}>Zur Übersicht</a></p>;
  const steps = walk(o.sans);
  const side = defaultSide(o);
  // Untervarianten der gewählten Stellung zuerst
  const prefix = o.sans.join(' ');
  const sub = vars.filter((v) => v !== o && v.sans.join(' ').startsWith(prefix));
  const shown = (sub.length ? sub : vars.filter((v) => v !== o)).slice(0, all ? undefined : 14);
  const total = (sub.length ? sub : vars.filter((v) => v !== o)).length;
  return (
    <>
      <header className="page-head">
        <div>
          <p className="crumb">
            <a href={href('lexikon')}>Lexikon</a>
            {o !== root && (
              <>
                {' / '}
                <a href={href('lexikon', fam)}>{de(fam)}</a>
              </>
            )}
          </p>
          <h1>{de(o.name)}</h1>
          <p className="muted mv">
            {o.eco} · {lineText(o.sans)}
          </p>
        </div>
      </header>
      <div className="study">
        <div className="study-board">
          <div className="board-wrap">
            <Board still epd={o.epd} side={side} last={steps.length ? { epd: steps.length > 1 ? steps[steps.length - 2].epd : START, uci: steps[steps.length - 1].uci } : null} />
          </div>
          <div className="actions">
            <a className="button" href={href('baum', side, o.sans.join('_'))}>
              Im Zugbaum erkunden
            </a>
            {guide && (
              <a className="button primary" href={href('repertoire', guidePackId(guide.id))}>
                Kurs „{guide.title}“
              </a>
            )}
          </div>
          <MoreOptions key={`z${o.epd}`} epd={o.epd} color={side} line={o.sans} />
          <CourseBuilder key={o.epd} o={o} />
        </div>
        <div className="study-info">
          <h2>{sub.length ? 'Untervarianten' : 'Weitere Varianten'}</h2>
          <ul className="lines">
            {shown.map((v) => (
              <li key={v.epd + v.name}>
                <a href={href('lexikon', fam, v.epd)}>{de(v.name)}</a>
                <span className="mv">{lineText(v.sans)}</span>
              </li>
            ))}
          </ul>
          {total > shown.length && (
            <button className="link" onClick={() => setAll(true)}>
              Alle {total} zeigen
            </button>
          )}
        </div>
      </div>
      {guide && o === root && <GuideText guide={guide} focus={guide.side} />}
      <section>
        <h2>Erklärung aus Wikibooks</h2>
        <WikiPanel key={o.epd} sans={o.sans} />
      </section>
    </>
  );
}
