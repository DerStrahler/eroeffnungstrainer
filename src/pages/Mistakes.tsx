import { useState } from 'react';
import { LIMITS, type Mistake, type Slow, type Unsure } from '../lib/analysis';
import { evalText, fig, lineText, moveLabel, pvToSan } from '../lib/chess';
import { de } from '../lib/openings';
import { sortedMoves } from '../lib/tree';
import type { Color } from '../lib/types';
import { Board } from '../ui/Board';
import { AnalysisStatus, FilterBar, Seg, colorName, date, pct } from '../ui/bits';
import { useData } from '../ui/data';
import { MoreOptions } from '../ui/options';
import { go, href } from '../ui/router';
import { bestSan } from './Overview';

const SEV = { inaccuracy: 'Ungenauigkeit', mistake: 'Fehler', blunder: 'Grober Fehler' } as const;
type Tab = 'fehler' | 'uneinheitlich' | 'zeit';

export function MistakeRow({ m }: { m: Mistake }) {
  const { byId } = useData();
  const best = m.before.best;
  const refute = pvToSan(m.child, m.afterEv.pv, 5);
  const good = pvToSan(m.epd, m.before.pv, 5);
  const games = m.games.map((id) => byId.get(id)).filter((g) => g !== undefined).sort((a, b) => b.t - a.t);
  return (
    <article className="mrow">
      <Board epd={m.epd} side={m.color} still coords={false} arrows={[{ uci: m.uci, kind: 'bad' }, ...(best ? [{ uci: best, kind: 'best' as const }] : [])]} label={`Stellung nach ${lineText(m.line)}`} />
      <div>
        <p className="line mv">{m.line.length ? lineText(m.line) : 'Grundstellung'}</p>
        <h3>
          {moveLabel(m.san, m.ply)} <span className={`tag ${m.severity}`}>{SEV[m.severity]}</span>
        </h3>
        <p>
          {m.n === m.total ? `Du spielst das hier immer (${m.n}-mal)` : `Du spielst das in ${m.n} von ${m.total} Partien`}, zuletzt am {date(m.last)}. Jedes Mal sinkt deine Gewinnchance um <b>{Math.round(m.loss)} Prozentpunkte</b>, die Bewertung geht von{' '}
          {evalText(m.before)} auf {evalText(m.afterEv)}.
        </p>
        <dl>
          <dt className="g">Besser</dt>
          <dd className="mv">{good.length ? lineText(good, m.ply) : bestSan(m)}</dd>
          {refute.length > 0 && (
            <>
              <dt className="b">Darauf folgt</dt>
              <dd className="mv">{lineText(refute, m.ply + 1)}</dd>
            </>
          )}
        </dl>
        <p className="links">
          <a href={href('baum', m.color, m.line.join('_') || 'start')}>Im Zugbaum ansehen</a>
          {games.slice(0, 2).map((g) => (
            <a key={g.id} href={g.url} target="_blank" rel="noreferrer">
              Partie vom {date(g.t)} ↗
            </a>
          ))}
        </p>
        <MoreOptions epd={m.epd} color={m.color} line={m.line} tags={new Map([[m.uci, 'Dein Zug']])} />
      </div>
    </article>
  );
}

function UnsureRow({ u }: { u: Unsure }) {
  const { trees } = useData();
  const ms = sortedMoves(trees[u.color].get(u.epd)).slice(0, 5);
  return (
    <article className="mrow">
      <Board epd={u.epd} side={u.color} still coords={false} arrows={ms.slice(0, 4).map((m) => ({ uci: m.uci, kind: 'hint' as const }))} label={`Stellung nach ${lineText(u.line)}`} />
      <div>
        <p className="line mv">{lineText(u.line)}</p>
        <h3>{u.different} verschiedene Antworten</h3>
        <p>
          In {u.n} Partien: <span className="mv">{ms.map((m) => `${fig(m.san)} (${m.n}×)`).join(', ')}</span>
          {u.different > ms.length ? ' und weitere' : ''}. Im Schnitt kostet dich das {u.avgLoss.toFixed(1).replace('.', ',')} Prozentpunkte Gewinnchance. Ein fester Zug hilft hier.
        </p>
        <p className="links">
          <a href={href('baum', u.color, u.line.join('_') || 'start')}>Im Zugbaum ansehen</a>
        </p>
        <MoreOptions epd={u.epd} color={u.color} line={u.line} />
      </div>
    </article>
  );
}

function SlowRow({ s }: { s: Slow }) {
  return (
    <article className="mrow">
      <Board epd={s.epd} side={s.color} still coords={false} label={`Stellung nach ${lineText(s.line)}`} />
      <div>
        <p className="line mv">{lineText(s.line)}</p>
        <h3>{pct(100 * s.share, 1)} deiner Bedenkzeit für einen Zug</h3>
        <p>
          In {s.n} Partien hast du hier im Schnitt {s.secs.toFixed(0)} Sekunden nachgedacht. Das spricht dafür, dass du die Stellung nicht sicher kennst.
        </p>
        <p className="links">
          <a href={href('baum', s.color, s.line.join('_') || 'start')}>Im Zugbaum ansehen</a>
        </p>
        <MoreOptions epd={s.epd} color={s.color} line={s.line} />
      </div>
    </article>
  );
}

export function Mistakes({ color: c0, group: g0 }: { color?: string; group?: string }) {
  const { reports } = useData();
  const color: 'all' | Color = c0 === 'white' || c0 === 'black' ? c0 : 'all';
  const group = g0 ?? '';
  const [tab, setTab] = useState<Tab>('fehler');
  const [count, setCount] = useState(12);
  const pick = <T extends { color: Color; group: string }>(k: (r: (typeof reports)['white']) => T[]): T[] =>
    (color === 'all' ? [...k(reports.white), ...k(reports.black)] : k(reports[color])).filter((x) => !group || x.group === group);
  const mistakes = pick((r) => r.mistakes).sort((a, b) => b.weight - a.weight);
  const unsure = pick((r) => r.unsure).sort((a, b) => b.n * b.avgLoss - a.n * a.avgLoss);
  const slow = pick((r) => r.slow).sort((a, b) => b.n * b.share - a.n * a.share);
  const groups = (color === 'all' ? [...reports.white.openings, ...reports.black.openings] : reports[color].openings).filter((o) => o.mistakes > 0 || o.group === group);
  const list = tab === 'fehler' ? mistakes : tab === 'uneinheitlich' ? unsure : slow;
  return (
    <>
      <header className="page-head">
        <h1>Deine Fehler in der Eröffnung</h1>
        <FilterBar />
      </header>
      <AnalysisStatus />
      <div className="toolbar">
        <Seg
          label="Art"
          value={tab}
          onChange={(t) => (setTab(t), setCount(12))}
          options={[
            ['fehler', `Wiederholte Fehler (${mistakes.length})`],
            ['uneinheitlich', `Kein fester Plan (${unsure.length})`],
            ['zeit', `Viel Bedenkzeit (${slow.length})`],
          ]}
        />
        <select
          aria-label="Eröffnung"
          value={color === 'all' ? 'all' : `${color}|${group}`}
          onChange={(e) => {
            const [c, g] = e.target.value.split('|');
            if (c === 'all') go('fehler');
            else if (g) go('fehler', c, g);
            else go('fehler', c);
          }}
        >
          <option value="all">Alle Eröffnungen</option>
          {(['white', 'black'] as const).map((c) => (
            <optgroup key={c} label={`Mit ${colorName(c)}`}>
              <option value={`${c}|`}>Alle mit {colorName(c)}</option>
              {(color === 'all' ? reports[c].openings.filter((o) => o.mistakes > 0) : c === color ? groups : reports[c].openings.filter((o) => o.mistakes > 0)).map((o) => (
                <option key={o.key} value={o.key}>
                  {de(o.group)}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        {tab === 'fehler' && mistakes.length > 0 && (
          <a className="button primary" href={group && color !== 'all' ? href('training', 'fehler', color, group) : href('training', 'fehler')}>
            Diese Fehler üben
          </a>
        )}
      </div>
      <p className="muted">
        {tab === 'fehler' && `Züge, die du mindestens zweimal gespielt hast und die mindestens ${LIMITS.inaccuracy} Prozentpunkte Gewinnchance kosten. Rot: dein Zug. Grün: der beste Zug.`}
        {tab === 'uneinheitlich' && 'Stellungen, die oft vorkommen und in denen du immer wieder etwas anderes spielst.'}
        {tab === 'zeit' && 'Stellungen, in denen du deutlich länger nachdenkst als sonst in der Eröffnung.'}
      </p>
      {!list.length && <p className="empty">In dieser Auswahl gibt es hier nichts.</p>}
      <div className="mrows">
        {tab === 'fehler' && mistakes.slice(0, count).map((m) => <MistakeRow key={m.id} m={m} />)}
        {tab === 'uneinheitlich' && unsure.slice(0, count).map((u) => <UnsureRow key={u.id} u={u} />)}
        {tab === 'zeit' && slow.slice(0, count).map((s) => <SlowRow key={s.id} s={s} />)}
      </div>
      {list.length > count && <button onClick={() => setCount(count + 12)}>Weitere zeigen ({list.length - count})</button>}
    </>
  );
}
