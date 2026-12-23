import { useCallback, useEffect, useMemo, useState } from 'react';
import { lossOf } from '../lib/analysis';
import { START, after, evalText, fig, lineText, moveLabel, pvToSan, turnOf, walk } from '../lib/chess';
import { de, nameOf, openingAt } from '../lib/openings';
import { masters, wiki, type Masters, type WikiPage } from '../lib/sources';
import { lineEndingAt, notesAt } from '../lib/repertoire';
import { scoreOf, sortedMoves } from '../lib/tree';
import { useStore } from '../lib/store';
import type { Color } from '../lib/types';
import { Board, type Arrow } from '../ui/Board';
import { EvalBar, Legend, Prose, ResultBar, Seg, num, pct, useEval } from '../ui/bits';
import { useData } from '../ui/data';
import { PlanList, usePlan, type PlanView } from '../ui/Replies';
import { OptionList, optionArrows, useOptions } from '../ui/options';
import { href, replace } from '../ui/router';

type Loaded<T> = { state: 'loading' } | { state: 'ok'; data: T } | { state: 'error'; text: string };

function useAsync<T>(load: () => Promise<T>, key: string, delay = 250): Loaded<T> {
  const [r, setR] = useState<{ key: string; v: Loaded<T> }>({ key: '', v: { state: 'loading' } });
  useEffect(() => {
    let live = true;
    // Kurz warten, damit schnelles Durchklicken keine unnötigen Anfragen auslöst
    const t = setTimeout(() => {
      load().then(
        (data) => live && setR({ key, v: { state: 'ok', data } }),
        (e: Error) => live && setR({ key, v: { state: 'error', text: e.message } }),
      );
    }, delay);
    return () => {
      live = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return r.key === key ? r.v : { state: 'loading' };
}

function OwnMoves({ epd, color, play }: { epd: string; color: Color; play: (san: string) => void }) {
  const { trees } = useData();
  const evals = useStore((s) => s.evals);
  const hasGames = useStore((s) => s.games.length > 0);
  const node = trees[color].get(epd);
  const ms = sortedMoves(node);
  const mine = turnOf(epd) === color;
  if (!hasGames) return <p className="muted">Lade unter <a href={href('analyse')}>Analyse</a> deine Partien, um hier deine eigenen Züge zu sehen.</p>;
  if (!node) return <p className="muted">Diese Stellung kam in deinen Partien nicht vor (Auswahl und Zugzahl lassen sich unter „Analyse“ und „Daten“ ändern). Andere Züge findest du unter „Alle Züge“.</p>;
  return (
    <>
      <p className="muted">
        {num(node.n)} Partien. {mine ? 'Du bist am Zug.' : 'Dein Gegner ist am Zug.'}
      </p>
      <table className="moves">
        <thead>
          <tr>
            <th>Zug</th>
            <th className="r">Partien</th>
            <th>Ergebnisse</th>
            <th className="r">Punkte</th>
            {mine && <th className="r">Verlust</th>}
          </tr>
        </thead>
        <tbody>
          {ms.slice(0, 10).map((m) => {
            const loss = mine ? lossOf(epd, m.uci, m.child, color, evals) : null;
            return (
              <tr key={m.uci} onClick={() => play(m.san)}>
                <td>
                  <button className="mvb">{fig(m.san)}</button>
                </td>
                <td className="r">{num(m.n)}</td>
                <td>
                  <ResultBar w={m.w} d={m.d} l={m.l} />
                </td>
                <td className="r">{pct(scoreOf(m))}</td>
                {mine && <td className={`r ${loss !== null && loss >= 10 ? 'lossbad' : loss !== null && loss >= 5 ? 'losswarn' : ''}`}>{loss === null ? '–' : loss < 0.5 ? '0 %' : `−${pct(loss)}`}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
      <Legend />
    </>
  );
}

/** Meisterzüge mit der eigenen Stockfish-Bewertung (chessdb.cn liefert für Eröffnungen inzwischen fast nur 0 und 1) */
function BookMoves({ epd, color, play }: { epd: string; color: Color; play: (san: string) => void }) {
  const m = useAsync<Masters>(() => masters(epd), `m${epd}`);
  const book = m.state === 'ok' ? m.data : null;
  const must = book ? book.moves.flatMap((x) => after(epd, x.uci)?.uci ?? []) : [];
  const opt = useOptions(epd, color, m.state !== 'loading', must);
  const ev = new Map(opt.rows.map((r) => [r.uci, r.ev]));
  const rows =
    book && book.n > 0
      ? book.moves
      : opt.rows.slice(0, 5).map((r) => ({ uci: r.uci, san: r.san, n: 0, w: 0, d: 0, b: 0, avg: 0 }));
  return (
    <>
      {m.state === 'loading' && <p className="muted">Meisterpartien werden geladen …</p>}
      {m.state === 'error' && <p className="note warn">{m.text} Die besten Züge laut Stockfish werden trotzdem gezeigt.</p>}
      {book && <p className="muted">{book.n ? `${num(book.n)} Meisterpartien in dieser Stellung. Bewertung: Stockfish auf deinem Gerät.` : 'Keine Meisterpartien in dieser Stellung. Gezeigt werden die besten Züge laut Stockfish.'}</p>}
      {opt.error && <p className="note warn">{opt.error}</p>}
      {rows.length > 0 && (
        <table className="moves">
          <thead>
            <tr>
              <th>Zug</th>
              <th className="r">Partien</th>
              <th>Ergebnisse</th>
              <th className="r">Bewertung</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((x) => {
              const name = openingAt(after(epd, x.uci)?.epd ?? '');
              const v = ev.get(after(epd, x.uci)?.uci ?? x.uci);
              return (
                <tr key={x.uci} onClick={() => play(x.san)} title={name ? de(name.name) : undefined}>
                  <td>
                    <button className="mvb">{fig(x.san)}</button>
                  </td>
                  <td className="r">{book?.n ? pct((100 * x.n) / book.n) : '–'}</td>
                  <td>
                    <ResultBar w={x.w} d={x.d} l={x.b} names={['Weiß gewinnt', 'Remis', 'Schwarz gewinnt']} book />
                  </td>
                  <td className="r">{v ? evalText(v) : opt.loading || v === null ? '…' : '–'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {book && book.n > 0 && <Legend names={['Weiß gewinnt', 'Remis', 'Schwarz gewinnt']} book />}
      {book && book.top.length > 0 && (
        <>
          <h3>Bekannte Partien</h3>
          <ul className="plain">
            {book.top.map((g) => (
              <li key={g.id}>
                <a href={`https://lichess.org/${g.id}`} target="_blank" rel="noreferrer">
                  {g.white} – {g.black} ↗
                </a>{' '}
                <span className="muted">
                  {g.year}, {g.winner === 'white' ? '1:0' : g.winner === 'black' ? '0:1' : 'Remis'}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

/** Erklärung: zuerst die deutschen Kurstexte zur Stellung, Wikibooks (englisch) als Zusatz */
function Explain({ sans, epd, plan }: { sans: string[]; epd: string; plan: PlanView }) {
  const packs = useStore((s) => s.packs);
  const notes = useMemo(() => notesAt(packs.values(), epd), [packs, epd]);
  // Wikibooks erst laden, wenn der Text aufgeklappt ist (ohne deutschen Text gleich offen)
  const [more, setMore] = useState<boolean | null>(null);
  const open = more ?? !(notes.length || plan.plan);
  if (!sans.length) return <WikiPanel sans={sans} />;
  return (
    <>
      {notes.length > 0 ? (
        <div className="pos-notes">
          {notes.map((n) => (
            <div key={n.text}>
              <p>
                <Prose text={n.text} />
              </p>
              <p className="small muted">
                Aus dem Kurs {n.pack}, <Prose text={n.line} />
              </p>
            </div>
          ))}
        </div>
      ) : (
        !plan.plan && <p className="muted">Zu dieser Stellung gibt es in deinen Kursen keinen deutschen Text.</p>
      )}
      <PlanList v={plan} />
      <details className="wiki-more" open={open}>
        {/* nur der Klick zählt als Wunsch; das automatische Öffnen ohne deutschen Text bleibt nicht hängen */}
        <summary
          onClick={(e) => {
            e.preventDefault();
            setMore(!open);
          }}
        >
          Ausführlicher Text aus Wikibooks (englisch)
        </summary>
        {open && <WikiPanel sans={sans} />}
      </details>
    </>
  );
}

export function WikiPanel({ sans }: { sans: string[] }) {
  const w = useAsync<WikiPage | null>(() => wiki(sans), `w${sans.join(' ')}`, 400);
  if (!sans.length) return <p className="muted">Spiele einen Zug, um die passende Erklärung zu sehen.</p>;
  if (w.state === 'loading') return <p className="muted">Erklärung wird geladen …</p>;
  if (w.state === 'error') return <p className="note warn">{w.text}</p>;
  if (!w.data) return <p className="muted">Zu dieser Zugfolge gibt es bei Wikibooks noch keinen Text.</p>;
  const { text, plies, url } = w.data;
  return (
    <div className="wiki" lang="en">
      {plies < sans.length && (
        <p className="note" lang="de">
          Erklärung zur Stellung nach {lineText(sans.slice(0, plies))}. Für spätere Züge gibt es keinen eigenen Text.
        </p>
      )}
      {text.split('\n').map((t, i) => {
        const h = /^(=+)\s*(.+?)\s*=+$/.exec(t.trim());
        if (h) return <h3 key={i}>{h[2]}</h3>;
        return t.trim() ? <p key={i}>{t}</p> : null;
      })}
      <p className="muted" lang="de">
        Quelle: <a href={url} target="_blank" rel="noreferrer">Wikibooks, „Chess Opening Theory“ ↗</a> (englisch, Lizenz CC BY-SA 4.0)
      </p>
    </div>
  );
}

type Tab = 'own' | 'all' | 'book' | 'wiki';

export function TreePage({ color, line0 }: { color: Color; line0: string[] }) {
  const [line, setLine] = useState(line0);
  const [idx, setIdx] = useState(line0.length);
  const hasGames = useStore((s) => s.games.length > 0);
  const [tab, setTab] = useState<Tab>(hasGames ? 'own' : 'book');
  const steps = useMemo(() => walk(line), [line]);
  const cur = idx ? (steps[idx - 1]?.epd ?? START) : START;
  const prev = idx > 1 ? steps[idx - 2].epd : START;
  const ev = useEval(cur, 18);
  const key0 = line0.join('_');

  // Adresse von außen geändert (Link, Zurück-Taste)
  useEffect(() => {
    if (key0 !== line.slice(0, idx).join('_')) {
      setLine(line0);
      setIdx(line0.length);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key0]);

  const at = useCallback(
    (i: number, l = line) => {
      const n = Math.max(0, Math.min(l.length, i));
      setIdx(n);
      replace('baum', color, l.slice(0, n).join('_') || 'start');
    },
    [line, color],
  );
  const play = useCallback(
    (san: string) => {
      if (line[idx] === san) return at(idx + 1);
      const l = [...line.slice(0, idx), san];
      setLine(l);
      at(idx + 1, l);
    },
    [line, idx, at],
  );
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === 'ArrowLeft') at(idx - 1);
      else if (e.key === 'ArrowRight') at(idx + 1);
      else return;
      e.preventDefault();
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [at, idx]);

  const name = nameOf([START, ...steps.slice(0, idx).map((s) => s.epd)]);
  const best = ev?.best;
  const [hover, setHover] = useState<string | null>(null);
  const opt = useOptions(cur, color, tab === 'all');
  const packs = useStore((s) => s.packs);
  const v = usePlan(useMemo(() => (tab === 'wiki' ? lineEndingAt(packs.values(), cur) : undefined), [tab, packs, cur]), cur);
  const arrows: Arrow[] = v.arrows.length ? v.arrows : opt.rows.length ? optionArrows(opt, hover) : best ? [{ uci: best, kind: 'best' }] : [];
  const pv = ev ? pvToSan(cur, ev.pv, 6) : [];
  return (
    <>
      <header className="page-head">
        <div>
          <h1>{name ? de(name.name) : 'Zugbaum'}</h1>
          <p className="muted">{name ? `${name.eco} · ${name.name}` : 'Ziehe Figuren oder klicke auf einen Zug.'}</p>
        </div>
        <Seg label="Sicht" value={color} onChange={(c) => replace('baum', c, line.slice(0, idx).join('_') || 'start')} options={[['white', 'Als Weiß'], ['black', 'Als Schwarz']]} />
      </header>
      <div className="study">
        <div className="study-board">
          <div className="board-wrap">
            <EvalBar ev={ev} side={color} />
            <Board
              epd={v.board?.epd ?? cur}
              side={color}
              last={v.board ? v.board.last : idx ? { epd: prev, uci: steps[idx - 1].uci } : null}
              arrows={arrows}
              quiet={!!v.board}
              onMove={
                v.board
                  ? undefined
                  : (u) => {
                      const st = after(cur, u);
                      if (st) play(st.san);
                    }
              }
            />
          </div>
          <div className="nav">
            <button onClick={() => at(0)} disabled={!idx}>
              Anfang
            </button>
            <button onClick={() => at(idx - 1)} disabled={!idx} aria-label="Zug zurück">
              ←
            </button>
            <button onClick={() => at(idx + 1)} disabled={idx >= line.length} aria-label="Zug vor">
              →
            </button>
            <span className="engine mv">
              {ev ? (
                <>
                  <b>{evalText(ev)}</b> {lineText(pv, idx)}
                </>
              ) : (
                <span className="muted">Stockfish rechnet …</span>
              )}
            </span>
          </div>
          <ol className="movelist mv">
            {line.map((s, i) => (
              <li key={i}>
                <button aria-current={i === idx - 1} className={i >= idx ? 'future' : ''} onClick={() => at(i + 1)}>
                  {i % 2 === 0 ? moveLabel(s, i) : fig(s)}
                </button>
              </li>
            ))}
          </ol>
        </div>
        <div className="study-info">
          <Seg
            label="Quelle"
            value={tab}
            onChange={setTab}
            options={[
              ['own', 'Deine Partien'],
              ['all', 'Alle Züge'],
              ['book', 'Meister'],
              ['wiki', 'Erklärung'],
            ]}
          />
          <div className="panel">
            {tab === 'own' && <OwnMoves epd={cur} color={color} play={play} />}
            {tab === 'all' && <OptionList opt={opt} onHover={setHover} play={(o) => play(o.san)} />}
            {tab === 'book' && <BookMoves epd={cur} color={color} play={play} />}
            {tab === 'wiki' && <Explain sans={line.slice(0, idx)} epd={cur} plan={v} />}
          </div>
        </div>
      </div>
    </>
  );
}
