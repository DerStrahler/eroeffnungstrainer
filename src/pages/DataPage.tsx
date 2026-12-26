import { useState } from 'react';
import { backupName, makeBackup, readBackup, restoreBackup } from '../lib/backup';
import { useStore } from '../lib/store';
import type { Settings } from '../lib/types';
import { AnalysisStatus, Seg, date, num } from '../ui/bits';
import { ImportForm, MissingMonths } from './Overview';
import { play } from '../ui/sound';
import { BOARD_DEFAULT, BOARD_MAX, BOARD_MIN } from '../ui/BoardSize';
import { EchoOptions } from '../ui/EchoOptions';
import { LookPicker } from '../ui/LookPicker';

export function DataPage() {
  const s = useStore((x) => x.settings);
  const set = useStore((x) => x.set);
  const games = useStore((x) => x.games);
  const evals = useStore((x) => x.evals.size);
  const wipe = useStore((x) => x.wipe);
  const last = useStore((x) => x.lastImport);
  const stop = useStore((x) => x.stopAnalysis);
  const maxCores = Math.max(1, (navigator.hardwareConcurrency || 4) - 1);
  const change = (p: Partial<Settings>) => {
    stop();
    set(p);
  };
  return (
    <>
      <header className="page-head">
        <h1>Daten und Einstellungen</h1>
      </header>
      <section>
        <h2>Partien von chess.com</h2>
        <ImportForm compact />
        <MissingMonths />
        {last && (
          <p className="note good">
            {last.added ? `${num(last.added)} neue Partien geladen.` : 'Keine neuen Partien gefunden.'}{' '}
            {last.skipped ? `${num(last.skipped)} Partien ohne normale Grundstellung oder ohne Züge wurden ausgelassen.` : ''}
          </p>
        )}
        {games.length > 0 && (
          <p className="muted">
            {num(games.length)} Partien gespeichert, von {date(games.at(-1)!.t)} bis {date(games[0].t)}. {num(evals)} geprüfte Stellungen.
          </p>
        )}
        <AnalysisStatus />
      </section>
      <section>
        <h2>Partie-Echo</h2>
        <p className="muted">Das Partie-Echo auf der Startseite vergleicht deine neuen Partien mit deinem Repertoire. Die Auswahl gilt nur dort, die Seite Analyse hat ihre eigene.</p>
        <EchoOptions />
        <p className="small muted">Ein Gegnerzug, der erst einmal vorkam, kommt beim Lernen zuletzt dran. Kommt er öfter vor, rückt er nach vorn. Entfernen kannst du jeden Ast auf der Seite der Eröffnung.</p>
      </section>
      <section>
        <h2>Analyse</h2>
        <div className="field">
          <span>Genauigkeit von Stockfish</span>
          <Seg
            label="Genauigkeit"
            value={String(s.depth)}
            onChange={(v) => change({ depth: Number(v) })}
            options={[
              ['12', 'Schnell'],
              ['14', 'Normal'],
              ['17', 'Gründlich'],
            ]}
          />
          <small>Auffällige Züge werden immer noch einmal vier Stufen tiefer geprüft.</small>
        </div>
        <div className="field">
          <span>So weit reicht die Eröffnung</span>
          <Seg
            label="Zuganzahl"
            value={String(s.maxMove)}
            onChange={(v) => change({ maxMove: Number(v) })}
            options={[
              ['8', '8 Züge'],
              ['10', '10 Züge'],
              ['12', '12 Züge'],
              ['15', '15 Züge'],
            ]}
          />
        </div>
        <div className="field">
          <label htmlFor="workers">Parallele Berechnungen: {s.workers}</label>
          <input id="workers" type="range" min={1} max={maxCores} value={s.workers} onChange={(e) => change({ workers: Number(e.target.value) })} />
          <small>Mehr geht schneller, belastet aber den Prozessor stärker.</small>
        </div>
      </section>
      <section>
        <h2>Darstellung und Ton</h2>
        <div className="field">
          <span>Farbschema</span>
          <Seg
            label="Farbschema"
            value={s.theme}
            onChange={(theme) => set({ theme })}
            options={[
              ['light', 'Hell'],
              ['dark', 'Dunkel'],
              ['auto', 'Wie das System'],
            ]}
          />
        </div>
        <div className="field">
          <span>Töne</span>
          <Seg
            label="Töne"
            value={s.sound ? 'an' : 'aus'}
            onChange={(v) => {
              set({ sound: v === 'an' });
              if (v === 'an') play('move');
            }}
            options={[
              ['an', 'An'],
              ['aus', 'Aus'],
            ]}
          />
          <small>Ein kurzer Klack bei jedem Zug, beim Schlagen etwas heller; beim Üben ein leiser Ton für richtig und für falsch.</small>
        </div>
        {s.sound && (
          <div className="field">
            <label htmlFor="volume">Lautstärke: {s.volume} %</label>
            <input id="volume" type="range" min={5} max={100} step={5} value={s.volume} onChange={(e) => set({ volume: Number(e.target.value) })} onPointerUp={() => play('capture')} onKeyUp={() => play('capture')} />
            <div className="row" role="group" aria-label="Töne anhören">
              <span className="muted">Anhören:</span>
              {(
                [
                  ['move', 'Zug'],
                  ['capture', 'Schlagen'],
                  ['right', 'Richtig'],
                  ['wrong', 'Falsch'],
                ] as const
              ).map(([cue, name]) => (
                <button key={cue} onClick={() => play(cue)}>
                  {name}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="field">
          <label htmlFor="board-size">Brettgröße: {s.boardSize === BOARD_DEFAULT ? 'Standard' : `${s.boardSize} Pixel`}</label>
          <div className="row">
            <input id="board-size" type="range" min={BOARD_MIN} max={BOARD_MAX} step={20} value={s.boardSize} onChange={(e) => set({ boardSize: Number(e.target.value) })} />
            {s.boardSize !== BOARD_DEFAULT && (
              <button className="ghost" onClick={() => set({ boardSize: BOARD_DEFAULT })}>
                Standard
              </button>
            )}
          </div>
          <small>Gilt für alle großen Bretter. Du kannst auch direkt am Brett die Ecke unten rechts ziehen. Ist das Fenster zu schmal, wird das Brett so groß wie möglich.</small>
        </div>
        <LookPicker />
      </section>
      <section>
        <h2>Woher das Wissen kommt</h2>
        <ul className="bullets">
          <li>Namen der Varianten: freie Liste von Lichess (CC0), fest eingebaut.</li>
          <li>Meisterpartien: Eröffnungsdatenbank von Lichess. Zugbewertungen: chessdb.cn.</li>
          <li>Ausführliche Erklärungen: Wikibooks „Chess Opening Theory“ (CC BY-SA 4.0).</li>
          <li>
            Figuren: freie Sätze „Cburnett“ von Colin M. L. Burnett und „Merida“ von Armando Hernandez Marroquin (GPL). <a href="./figuren-lizenzen.txt">Lizenzen</a>
          </li>
          <li>Deutsche Texte und Kurse: für diese App geschrieben, die Züge jeder Variante mit Stockfish geprüft.</li>
        </ul>
        <p className="muted">An diese Dienste geht nur die jeweilige Stellung oder Zugfolge, nie dein Benutzername. Partien, Auswertung und Lernstand bleiben in diesem Browser.</p>
      </section>
      <Backup />
      <section>
        <h2>Alles löschen</h2>
        <p className="muted">Entfernt Partien, Auswertungen, Kurse und Lernstand aus diesem Browser. Auf chess.com ändert sich nichts.</p>
        <button
          className="danger"
          onClick={() => {
            if (confirm('Wirklich alle Daten dieser App löschen? Auch dein Lernstand geht verloren.')) void wipe();
          }}
        >
          Alle Daten löschen
        </button>
      </section>
    </>
  );
}

/** Lernstand als Datei sichern und laden */
function Backup() {
  const settings = useStore((x) => x.settings);
  const set = useStore((x) => x.set);
  const stop = useStore((x) => x.stopAnalysis);
  const cards = useStore((x) => x.cards.size);
  const [evals, setEvals] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null);
  const save = async () => {
    const b = await makeBackup(settings, evals);
    const url = URL.createObjectURL(new Blob([JSON.stringify(b)], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: backupName(b) });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setMsg({ tone: 'good', text: `Gesichert: ${num(b.cards.length)} ${b.cards.length === 1 ? 'Stellung' : 'Stellungen'}${b.evals ? `, ${num(b.evals.length)} Bewertungen` : ''}. Die Datei liegt in deinen Downloads.` });
  };
  const load = async (file: File) => {
    setMsg(null);
    try {
      const b = readBackup(await file.text());
      const when = new Date(b.exported).toLocaleString('de-DE', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
      if (!confirm(`Lernstand vom ${when} laden (${num(b.cards.length)} ${b.cards.length === 1 ? 'Stellung' : 'Stellungen'})? Der Lernstand in diesem Browser wird dadurch ersetzt.`)) return;
      stop();
      await restoreBackup(b);
      const maxCores = Math.max(1, (navigator.hardwareConcurrency || 4) - 1);
      set({ ...b.settings, paused: b.settings.paused ?? [], workers: Math.min(maxCores, Math.max(1, b.settings.workers || 1)) });
      location.reload();
    } catch (e) {
      setMsg({ tone: 'bad', text: (e as Error).message });
    }
  };
  return (
    <section>
      <h2>Lernstand sichern</h2>
      <p className="muted">
        Speichert Lernstand, Repertoire, eigene Eröffnungen und Einstellungen in einer Datei. Damit nimmst du deinen Stand auf ein anderes Gerät oder in einen anderen Browser mit. Die Partien
        lädt die App danach wieder von chess.com.
      </p>
      <label className="check">
        <input type="checkbox" checked={evals} onChange={(e) => setEvals(e.target.checked)} /> Auch die Stockfish-Analyse mitnehmen (größere Datei, spart viel Rechenzeit)
      </label>
      <div className="row">
        <button className="primary" onClick={() => void save()} disabled={!cards && !settings.repertoire.length}>
          Lernstand sichern
        </button>
        <label className="button file-button">
          Lernstand laden
          <input
            type="file"
            accept="application/json,.json"
            className="sr"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void load(f);
            }}
          />
        </label>
      </div>
      {msg && <p className={`note ${msg.tone}`}>{msg.text}</p>}
    </section>
  );
}
