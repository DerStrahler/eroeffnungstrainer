import { useEffect, useId, useMemo, useState } from 'react';
import { LIMITS } from '../lib/analysis';
import { evalText, fig, turnOf } from '../lib/chess';
import { EQUAL, lossClass, mergeOptions, type Option } from '../lib/options';
import { de, openingAt } from '../lib/openings';
import { masters, type Masters } from '../lib/sources';
import { LINES_DEPTH, getEval, getLines, knownLines, useStore } from '../lib/store';
import type { Color, Line } from '../lib/types';
import type { Arrow } from './Board';
import { num, pct } from './bits';
import { useData } from './data';
import { go } from './router';

export interface Options {
  rows: Option[];
  /** die eigene Seite ist am Zug */
  mine: boolean;
  loading: boolean;
  error: string;
}

interface Found {
  epd: string;
  lines?: Line[];
  book?: Masters | null;
  error?: string;
  v: number;
}

/** Mehrere Züge zu einer Stellung: Stockfish, eigene Partien und Meisterpartien. */
export function useOptions(epd: string, color: Color, on: boolean, must: string[] = []): Options {
  const { trees } = useData();
  const evals = useStore((s) => s.evals);
  const [found, setFound] = useState<Found>({ epd, v: 0 });
  useEffect(() => {
    if (!on) return;
    let live = true;
    const put = (p: Partial<Found>) => live && setFound((f) => ({ ...(f.epd === epd ? f : { epd, v: 0 }), ...p }));
    // Kurz warten, damit schnelles Durchklicken keine unnötigen Berechnungen auslöst
    const t = setTimeout(
      () => {
        getLines(epd).then(
          (lines) => put({ lines }),
          (e: Error) => put({ error: e.message }),
        );
        masters(epd).then(
          (book) => put({ book }),
          () => put({ book: null }),
        );
      },
      knownLines(epd) ? 0 : 150,
    );
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [epd, on]);

  const mine = turnOf(epd) === color;
  const cur = found.epd === epd ? found : null;
  const mustKey = must.join();
  const rows = useMemo(
    () => (on && cur?.lines ? mergeOptions(epd, mine, { lines: cur.lines, evals, node: trees[color].get(epd), book: cur.book, must }) : []),
    // cur ändert sich auch, wenn nachgerechnete Bewertungen dazukommen
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [on, cur, epd, mine, evals, trees, color, mustKey],
  );

  // Züge außerhalb der fünf besten einzeln nachrechnen
  const missing = rows.flatMap((r) => (r.ev ? [] : [r.child])).join('|');
  useEffect(() => {
    if (!missing) return;
    let live = true;
    void Promise.allSettled(missing.split('|').map((c) => getEval(c, LINES_DEPTH - 1))).then(() => live && setFound((f) => ({ ...f, v: f.v + 1 })));
    return () => {
      live = false;
    };
  }, [missing]);

  return { rows, mine, loading: on && !cur?.lines && !cur?.error, error: cur?.error ?? '' };
}

/** Pfeile zu den guten Zügen; zeigt der Mauszeiger auf eine Zeile, nur zu dieser. */
export function optionArrows({ rows, mine }: Options, hover: string | null, main?: Arrow): Arrow[] {
  const h = hover && rows.find((r) => r.uci === hover);
  if (h) return [{ uci: h.uci, kind: !mine ? 'hint' : (h.loss ?? 0) >= LIMITS.inaccuracy ? 'bad' : 'best' }];
  if (!mine) return rows.slice(0, 3).map((r) => ({ uci: r.uci, kind: 'hint' as const }));
  const good = rows.filter((r) => r.loss !== null && r.loss < EQUAL && r.uci !== main?.uci).slice(0, main ? 2 : 3);
  return [...good.map((r, i): Arrow => ({ uci: r.uci, kind: !main && i === 0 ? 'best' : 'alt' })), ...(main ? [main] : [])];
}

interface ListProps {
  opt: Options;
  /** fehlt = nur ansehen */
  play?: (o: Option) => void;
  onHover?: (uci: string | null) => void;
  tags?: Map<string, string>;
  /** was ein Klick bewirkt */
  hint?: string;
}

export function OptionList({ opt, play, onHover, tags, hint = 'Klick einen Zug an, um ihn zu spielen.' }: ListProps) {
  const { rows, mine, loading, error } = opt;
  const hasOwn = rows.some((r) => r.own > 0);
  const hasBook = rows.some((r) => r.book !== null);
  return (
    <div className="options" aria-live="off">
      <p className="muted">
        {mine ? 'Deine Möglichkeiten, der beste Zug steht oben.' : 'Das kann dein Gegner spielen, häufige Züge stehen oben.'}
        {play && ` ${hint}`}
      </p>
      {error && <p className="note bad">{error}</p>}
      {loading && <p className="muted">Stockfish sucht die besten Züge …</p>}
      {!loading && !error && !rows.length && <p>In dieser Stellung gibt es keinen Zug mehr.</p>}
      {rows.length > 0 && (
        <table className={`moves opts${play ? '' : ' still'}`} onMouseLeave={() => onHover?.(null)}>
          <thead>
            <tr>
              <th>Zug</th>
              <th className="r ev">Bewertung</th>
              <th className="r" title="So viel Gewinnchance kostet der Zug gegenüber dem besten">
                Verlust
              </th>
              {hasOwn && <th className="r">Deine Partien</th>}
              {hasBook && <th className="r">Meister</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const name = openingAt(r.child);
              const tag = tags?.get(r.uci);
              return (
                <tr key={r.uci} onClick={play && (() => play(r))} onMouseEnter={() => onHover?.(r.uci)}>
                  <td>
                    {play ? <button className="mvb">{fig(r.san)}</button> : <b className="mv">{fig(r.san)}</b>}
                    {tag && <span className="tag">{tag}</span>}
                    {name && <small>{de(name.name)}</small>}
                  </td>
                  <td className="r ev">{r.ev ? evalText(r.ev) : '…'}</td>
                  <td className={`r ${lossClass(r.loss)}`}>{r.loss === null ? '…' : r.loss < 0.5 ? '0 %' : `−${pct(r.loss)}`}</td>
                  {hasOwn && <td className="r">{r.own ? `${num(r.own)}×` : '–'}</td>}
                  {hasBook && <td className="r">{r.book ? (r.book < 1 ? '< 1 %' : pct(r.book)) : '–'}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

/** Aufklappbare Zugliste für Seiten ohne bedienbares Brett; ein Klick führt in den Zugbaum. */
export function MoreOptions({ epd, color, line, tags }: { epd: string; color: Color; line: string[]; tags?: Map<string, string> }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="more">
      <button aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        {open ? 'Zugmöglichkeiten ausblenden' : 'Zugmöglichkeiten zeigen'}
      </button>
      <div id={id}>{open && <MoreList epd={epd} color={color} line={line} tags={tags} />}</div>
    </div>
  );
}

function MoreList({ epd, color, line, tags }: { epd: string; color: Color; line: string[]; tags?: Map<string, string> }) {
  const opt = useOptions(epd, color, true, tags ? [...tags.keys()] : []);
  return <OptionList opt={opt} tags={tags} hint="Ein Klick öffnet den Zug im Zugbaum." play={(o) => go('baum', color, [...line, o.san].join('_'))} />;
}
