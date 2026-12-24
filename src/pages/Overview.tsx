import { useState } from 'react';
import { verdict, type Mistake, type OpeningSummary } from '../lib/analysis';
import { after, lineText, moveLabel } from '../lib/chess';
import { de } from '../lib/openings';
import { dueCards } from '../lib/srs';
import { useStore } from '../lib/store';
import type { Color } from '../lib/types';
import { Board } from '../ui/Board';
import { AnalysisStatus, FilterBar, Legend, Progress, ResultBar, Seg, colorName, num, pct } from '../ui/bits';
import { ModeHelp } from '../ui/ModeInfo';
import { useData } from '../ui/data';
import { go, href } from '../ui/router';

export function ImportForm({ compact = false }: { compact?: boolean }) {
  const user = useStore((s) => s.settings.user);
  const importing = useStore((s) => s.importing);
  const error = useStore((s) => s.importError);
  const run = useStore((s) => s.runImport);
  const [name, setName] = useState(user);
  return (
    <form
      className={compact ? 'import compact' : 'import'}
      onSubmit={(e) => {
        e.preventDefault();
        void run(name);
      }}
    >
      <label htmlFor="cc-user">Benutzername auf chess.com</label>
      <div className="row">
        <input id="cc-user" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" spellCheck={false} placeholder="dein Name dort" required disabled={importing !== null} />
        <button className="primary" disabled={importing !== null}>
          {user && name.toLowerCase() === user.toLowerCase() ? 'Neue Partien laden' : 'Partien laden'}
        </button>
      </div>
      {importing && (
        <Progress
          value={importing.done}
          max={importing.total}
          label={importing.total ? `Monat ${importing.done} von ${importing.total}, ${num(importing.games)} neue Partien` : 'Suche deine Partien …'}
        />
      )}
      {error && (
        <p className="note bad" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

/** Hinweis nach dem Laden, wenn chess.com für einzelne Monate nicht geantwortet hat */
export function MissingMonths() {
  const n = useStore((s) => s.lastImport?.missing ?? 0);
  const user = useStore((s) => s.settings.user);
  const run = useStore((s) => s.runImport);
  if (!n) return null;
  return (
    <div className="note warn">
      <p>
        chess.com hat für {n === 1 ? 'einen Monat' : `${n} Monate`} nicht geantwortet. {n === 1 ? 'Er fehlt' : 'Sie fehlen'} noch in der Auswertung.
      </p>
      <button onClick={() => void run(user)}>Fehlende Monate laden</button>
    </div>
  );
}

function Welcome() {
  return (
    <div className="welcome">
      <h1>Lerne die Eröffnungen, die du wirklich spielst</h1>
      <p className="lead">Die App liest deine öffentlichen Partien von chess.com, sucht wiederkehrende Fehler in der Eröffnung und macht daraus Übungen. Ein Passwort brauchst du nicht.</p>
      <ImportForm />
      <p className="muted">
        Ohne Konto: <a href={href('lexikon')}>Eröffnungen nachschlagen</a> oder <a href={href('start')}>gleich eine Eröffnung lernen</a>.
      </p>
    </div>
  );
}

export function MistakeCard({ m }: { m: Mistake }) {
  const best = m.before.best;
  return (
    <a className="mcard" href={href('fehler', m.color, m.group)} title="Zu den Fehlern dieser Eröffnung">
      <Board epd={m.epd} side={m.color} still coords={false} arrows={[{ uci: m.uci, kind: 'bad' }, ...(best ? [{ uci: best, kind: 'best' as const }] : [])]} label={`Stellung nach ${lineText(m.line)}`} />
      <span className="mcard-t">
        <b>{moveLabel(m.san, m.ply)}</b> statt {best ? moveLabel(bestSan(m), m.ply) : '…'}
      </span>
      <span className="muted">
        {m.n}-mal gespielt, kostet je {Math.round(m.loss)} Prozentpunkte Gewinnchance
      </span>
      <span className="muted">{de(m.group)}</span>
    </a>
  );
}

export const bestSan = (m: Mistake): string => (m.before.best ? (after(m.epd, m.before.best)?.san ?? '') : '');

function OpeningTable({ rows, color }: { rows: OpeningSummary[]; color: Color }) {
  const [all, setAll] = useState(false);
  const main = rows.filter((r) => r.n >= 3);
  const shown = all ? rows : main.slice(0, 8);
  if (!rows.length) return <p className="muted">Keine Partien mit {colorName(color)} in dieser Auswahl.</p>;
  return (
    <>
      <div className="scroll">
        <table className="openings">
          <thead>
            <tr>
              <th>Eröffnung</th>
              <th className="r">Partien</th>
              <th>Ergebnisse</th>
              <th className="r">Punkte</th>
              <th className="r" title="Durchschnittliche Gewinnchance nach 10 Zügen laut Stockfish. 50 % heißt ausgeglichen.">
                Nach 10 Zügen
              </th>
              <th>Einordnung</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((o) => {
              const v = verdict(o);
              return (
                <tr key={o.key} onClick={() => go('eroeffnung', o.color, o.group)}>
                  <td>
                    <a href={href('eroeffnung', o.color, o.group)}>{de(o.group)}</a>
                    {/* auf schmalen Bildschirmen steht die Einordnung hier statt in der eigenen Spalte */}
                    <span className={`verdict ${v.tone} narrow-only`}>{v.text}</span>
                  </td>
                  <td className="r">{num(o.n)}</td>
                  <td>
                    <ResultBar w={o.w} d={o.d} l={o.l} />
                  </td>
                  <td className="r">{pct(o.score)}</td>
                  <td className="r">{o.afterWp === null ? '–' : pct(o.afterWp)}</td>
                  <td>
                    <span className={`verdict ${v.tone}`}>{v.text}</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.length > shown.length || all ? (
        <button className="link" onClick={() => setAll(!all)}>
          {all ? 'Nur häufige zeigen' : `Alle ${rows.length} Eröffnungen zeigen`}
        </button>
      ) : null}
    </>
  );
}

export function Overview() {
  const total = useStore((s) => s.games.length);
  const user = useStore((s) => s.settings.user);
  const cards = useStore((s) => s.cards);
  const importing = useStore((s) => s.importing);
  const { games, reports } = useData();
  const [color, setColor] = useState<Color>('white');
  if (!total) return <Welcome />;

  const top = [...reports.white.mistakes, ...reports.black.mistakes].sort((a, b) => b.weight - a.weight);
  const due = dueCards(cards.values()).length;
  const fresh = top.filter((m) => !cards.has(`${m.color}|${m.epd}`)).length;
  const r = reports[color];
  return (
    <>
      <header className="page-head">
        <div>
          <h1>{user}</h1>
          <p className="muted">
            {num(games.length)} von {num(total)} Partien in der Auswahl
          </p>
        </div>
        <FilterBar />
      </header>
      {importing && <Progress value={importing.done} max={importing.total} label={`Monat ${importing.done} von ${importing.total}, ${num(importing.games)} neue Partien`} />}
      <MissingMonths />
      <AnalysisStatus />

      <section>
        <div className="sec-head">
          <h2>Was dich am meisten kostet</h2>
          {due + fresh > 0 && (
            <div className="with-help">
              <a className="button primary" href={href('ueben', 'fehler')}>
                {due ? `${due} fällige ${due === 1 ? 'Übung' : 'Übungen'} starten` : 'Diese Fehler üben'}
              </a>
              <ModeHelp id={['wiederholen', 'fehler']} />
            </div>
          )}
        </div>
        {top.length ? (
          <>
            <div className="mcards">
              {top.slice(0, 4).map((m) => (
                <MistakeCard key={m.id} m={m} />
              ))}
            </div>
            <p className="muted">
              Sortiert nach Häufigkeit mal Verlust an Gewinnchance. <a href={href('fehler')}>Alle {num(top.length)} wiederkehrenden Fehler</a>
            </p>
          </>
        ) : (
          <p className="muted">{r.done < r.needed ? 'Erscheint hier, sobald Stockfish deine Stellungen geprüft hat.' : 'Keine wiederkehrenden Fehler in dieser Auswahl. Wähle einen längeren Zeitraum, um mehr zu finden.'}</p>
        )}
      </section>

      <section>
        <div className="sec-head">
          <h2>Deine Eröffnungen</h2>
          <Seg
            label="Farbe"
            value={color}
            onChange={setColor}
            options={[
              ['white', `Weiß (${num(reports.white.openings.reduce((a, o) => a + o.n, 0))})`],
              ['black', `Schwarz (${num(reports.black.openings.reduce((a, o) => a + o.n, 0))})`],
            ]}
          />
        </div>
        <Legend />
        <OpeningTable key={color} rows={r.openings} color={color} />
      </section>
    </>
  );
}
