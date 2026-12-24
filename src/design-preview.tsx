/*
 * Vorschau aller Bausteine der Gestaltung, nur im Entwicklungsserver: /design.html
 * Gehört nicht zur App und wird von `vite build` nicht gebaut (dort zählt nur index.html).
 * Adresse ?theme=dark|light|auto wählt das Farbschema, ?toast=1 zeigt die Aufstiegsmeldung unten.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/nunito';
import '@fontsource-variable/fraunces/soft.css';
import '@lichess-org/chessground/assets/chessground.base.css';
import '@lichess-org/chessground/assets/chessground.cburnett.css';
import './styles.css';
import { START, walk } from './lib/chess';
import { Board } from './ui/Board';

type Theme = 'light' | 'dark' | 'auto';
const params = new URLSearchParams(location.search);

function applyTheme(t: Theme) {
  if (t === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
}

const TOKENS = [
  ['Flächen', ['--bg', '--surface', '--sunken', '--line', '--line-strong', '--ink', '--muted']],
  ['Akzent und Rückmeldung', ['--accent', '--accent-soft', '--accent-ink', '--good', '--good-soft', '--warn', '--warn-soft', '--bad', '--bad-soft']],
  ['Garten', ['--bark', '--leaf', '--leaf-deep', '--leaf-soft', '--bloom', '--glow', '--wilt', '--sky', '--frost', '--frost-soft']],
  ['Medaillen und Brett', ['--gold', '--silver', '--bronze', '--sq-light', '--sq-dark', '--board-frame', '--win', '--draw', '--loss']],
] as const;

// Text auf Fläche, Mindestwert nach WCAG AA
const PAIRS: [string, string, number][] = [
  ['--ink', '--bg', 4.5],
  ['--ink', '--surface', 4.5],
  ['--ink', '--sunken', 4.5],
  ['--muted', '--bg', 4.5],
  ['--muted', '--surface', 4.5],
  ['--muted', '--sunken', 4.5],
  ['--accent', '--bg', 4.5],
  ['--accent', '--surface', 4.5],
  ['--accent', '--accent-soft', 4.5],
  ['--accent-ink', '--accent', 4.5],
  ['--accent-ink', '--accent-top', 4.5],
  ['--ink', '--accent-soft', 4.5],
  ['--good', '--bg', 4.5],
  ['--good', '--good-soft', 4.5],
  ['--warn', '--warn-soft', 4.5],
  ['--bad', '--bad-soft', 4.5],
  ['--bad', '--surface', 4.5],
  ['--ink', '--frost-soft', 4.5],
  ['--line-strong', '--surface', 3],
  ['--accent', '--bg', 3],
];

function rgbOf(v: string): [number, number, number] | null {
  const h = v.trim().replace('#', '');
  if (!/^[0-9a-f]{3}([0-9a-f]{3})?$/i.test(h)) return null;
  const f = h.length === 3 ? [...h].map((c) => c + c).join('') : h;
  return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16) / 255) as [number, number, number];
}
function luminance([r, g, b]: [number, number, number]): number {
  const l = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * l(r) + 0.7152 * l(g) + 0.0722 * l(b);
}
export function contrast(a: string, b: string): number | null {
  const x = rgbOf(a);
  const y = rgbOf(b);
  if (!x || !y) return null;
  const [p, q] = [luminance(x), luminance(y)].sort((m, n) => n - m);
  return (p + 0.05) / (q + 0.05);
}
const cssVar = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function Block({ id, title, children, note }: { id: string; title: string; children: ReactNode; note?: ReactNode }) {
  return (
    <section id={id} className="dp-block">
      <h2>{title}</h2>
      {note && <p className="muted">{note}</p>}
      {children}
    </section>
  );
}

function Swatches({ theme }: { theme: Theme }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => tick((x) => x + 1), 30);
    return () => clearTimeout(t);
  }, [theme]);
  return (
    <div className="dp-swatch-groups">
      {TOKENS.map(([group, names]) => (
        <div key={group}>
          <h3>{group}</h3>
          <ul className="dp-swatches">
            {names.map((n) => (
              <li key={n}>
                <span className="dp-chip" style={{ background: `var(${n})` }} />
                <code>{n}</code>
                <small className="muted">{cssVar(n)}</small>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function ContrastTable({ theme }: { theme: Theme }) {
  const [rows, setRows] = useState<{ fg: string; bg: string; min: number; v: number | null }[]>([]);
  useEffect(() => {
    const t = setTimeout(() => setRows(PAIRS.map(([fg, bg, min]) => ({ fg, bg, min, v: contrast(cssVar(fg), cssVar(bg)) }))), 30);
    return () => clearTimeout(t);
  }, [theme]);
  return (
    <div className="scroll">
      <table className="dp-contrast">
        <thead>
          <tr>
            <th>Beispiel</th>
            <th>Vordergrund</th>
            <th>Hintergrund</th>
            <th className="r">Kontrast</th>
            <th className="r">Mindestens</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.fg + r.bg + r.min} data-contrast={r.v?.toFixed(2)} data-ok={r.v !== null && r.v >= r.min ? '1' : '0'}>
              <td>
                <span className="dp-sample" style={{ color: `var(${r.fg})`, background: `var(${r.bg})` }}>
                  Springer f3
                </span>
              </td>
              <td>
                <code>{r.fg}</code>
              </td>
              <td>
                <code>{r.bg}</code>
              </td>
              <td className={`r ${r.v !== null && r.v >= r.min ? 'n-good' : 'n-bad'}`}>{r.v === null ? '?' : `${r.v.toFixed(2).replace('.', ',')} : 1`}</td>
              <td className="r">{String(r.min).replace('.', ',')} : 1</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const ITALIAN = walk(['e4', 'e5', 'Nf3', 'Nc6']);
const MATE = walk(['e4', 'e5', 'Bc4', 'Nc6', 'Qh5', 'Nf6', 'Qxf7#']);
const CARO = walk(['e4', 'c6', 'd4', 'd5']);
const LONDON = walk(['d4', 'd5', 'Bf4']);

function Celebrate({ toast, onClose }: { toast?: boolean; onClose?: () => void }) {
  return (
    <div className={toast ? 'celebrate toast' : 'celebrate'} role="status">
      <span className="medal gold">Gold</span>
      <div>
        <b>Londoner System: Hauptvariante</b>
        <span>ist jetzt Gold. Dein Ast leuchtet!</span>
      </div>
      {onClose && (
        <button className="ghost" onClick={onClose}>
          Schließen
        </button>
      )}
    </div>
  );
}

function Preview() {
  const initial = (params.get('theme') as Theme | null) ?? 'light';
  const [theme, setTheme] = useState<Theme>(initial);
  const [toast, setToast] = useState(params.get('toast') === '1');
  const [chips, setChips] = useState(new Set(['Weiß', 'Fällig']));
  const [picked, setPicked] = useState('caro');
  const [packs, setPacks] = useState(new Set(['london']));
  useEffect(() => applyTheme(theme), [theme]);
  useEffect(() => {
    if (!toast || params.get('toast') === '1') return;
    const t = setTimeout(() => setToast(false), 6000);
    return () => clearTimeout(t);
  }, [toast]);
  const toggle = (set: Set<string>, k: string) => {
    const n = new Set(set);
    if (n.has(k)) n.delete(k);
    else n.add(k);
    return n;
  };
  return (
    <>
      <nav className="top" aria-label="Hauptmenü">
        <a className="brand" href="#start">
          Eröffnungstrainer
        </a>
        <div className="links">
          <a href="#start" aria-current="page">
            Übersicht
          </a>
          <a href="#knoepfe">Knöpfe</a>
          <a href="#pakete">
            Tagesrunde
            <span className="badge" aria-label="12 fällig">
              12
            </span>
          </a>
          <a href="#brett">Brett</a>
          <a href="#listen">Listen</a>
        </div>
      </nav>
      <main>
        <header className="page-head">
          <div>
            <p className="crumb">Entwicklung</p>
            <h1>
              Gestaltung <small>Pergament und Holz</small>
            </h1>
            <p className="muted">Alle Bausteine und Zustände. Beschreibung: docs/design.md</p>
          </div>
          <div className="seg" role="group" aria-label="Farbschema">
            {(
              [
                ['light', 'Hell'],
                ['dark', 'Dunkel'],
                ['auto', 'Wie das System'],
              ] as const
            ).map(([v, t]) => (
              <button key={v} aria-pressed={theme === v} onClick={() => setTheme(v)}>
                {t}
              </button>
            ))}
          </div>
        </header>

        <Block id="start" title="Kopfbereich (.hero)">
          <section className="hero">
            <div>
              <h1>Schön, dass du da bist</h1>
              <p>Heute warten 12 Stellungen aus deinem Repertoire. Jede richtige Antwort lässt deinen Baum ein Stück wachsen.</p>
            </div>
          </section>
          <section className="hero">
            <div>
              <h2>12 Stellungen sind fällig</h2>
              <p>Du siehst eine Stellung und suchst den besten Zug. 4 Fehler aus deinen Partien hast du noch nicht geübt.</p>
            </div>
            <a className="button primary big" href="#start">
              Üben
            </a>
          </section>
        </Block>

        <Block id="daily" title="Tagesrunde (.daily) und Tage in Folge (.streak)">
          <section className="daily">
            <div className="daily-head">
              <div>
                <h2>Deine Tagesrunde</h2>
                <p>12 Stellungen · etwa 6 Minuten · 2 neue Varianten</p>
              </div>
              <span className="streak">
                <span className="flame" aria-hidden="true" />
                <b>7</b> Tage in Folge
              </span>
            </div>
            <div className="progress" role="progressbar" aria-label="Tagesrunde" aria-valuenow={40} aria-valuemin={0} aria-valuemax={100}>
              <span style={{ width: '40%' }} />
            </div>
            <button className="primary big">Runde starten</button>
          </section>
          <div className="row">
            <span className="streak">
              <span className="flame" aria-hidden="true" />
              <b>23</b> Tage
            </span>
            <span className="streak frozen" title="Frostschutz hat gestern deine Serie gerettet">
              <span className="flame" aria-hidden="true" />
              <b>23</b> Frostschutz aktiv
            </span>
            <span className="streak cold">
              <span className="flame" aria-hidden="true" />
              <b>0</b> Heute anfangen
            </span>
            <span className="streak">
              <span className="flame" aria-hidden="true">
                🔥
              </span>
              <b>5</b> mit Emoji
            </span>
          </div>
        </Block>

        <Block id="knoepfe" title="Knöpfe" note="Tab-Taste zeigt den Fokusring. Gesperrte Knöpfe sind halb durchsichtig.">
          <div className="row">
            <button className="primary">Primär</button>
            <button>Normal</button>
            <button className="ghost">Zurückhaltend</button>
            <button className="danger">Alle Daten löschen</button>
            <button className="link">Textknopf</button>
            <a className="button" href="#knoepfe">
              Link als Knopf
            </a>
            <button disabled>Gesperrt</button>
            <button className="primary" disabled>
              Primär gesperrt
            </button>
          </div>
          <div className="row">
            <button className="primary big">Runde starten</button>
            <button className="big">Später</button>
            <button className="ghost big">Überspringen</button>
            <button aria-pressed="true">Zugmöglichkeiten</button>
            <button aria-expanded="true">Zugmöglichkeiten ausblenden</button>
          </div>
        </Block>

        <Block id="eingaben" title="Eingaben, Umschalter und Chips">
          <form className="import" onSubmit={(e) => e.preventDefault()}>
            <label htmlFor="dp-user">Benutzername auf chess.com</label>
            <div className="row">
              <input id="dp-user" placeholder="z. B. MaxMuster" autoComplete="off" />
              <button className="primary">Partien laden</button>
            </div>
          </form>
          <input className="search" type="search" placeholder="Name, ECO-Code oder Züge, z. B. Najdorf, B12 oder e4 c6 d4" aria-label="Eröffnung suchen" />
          <div className="filters">
            <select aria-label="Zeitraum" defaultValue="12">
              <option value="3">Letzte 3 Monate</option>
              <option value="12">Letzte 12 Monate</option>
              <option value="0">Alle Partien</option>
            </select>
            <div className="seg" role="group" aria-label="Bedenkzeit">
              <button aria-pressed="true">Blitz</button>
              <button aria-pressed="true">Rapid</button>
              <button aria-pressed="false">Bullet</button>
            </div>
          </div>
          <div className="field">
            <label htmlFor="dp-range">Parallele Berechnungen: 3</label>
            <input id="dp-range" type="range" min={1} max={7} defaultValue={3} />
            <small>Mehr geht schneller, belastet aber den Prozessor stärker.</small>
          </div>
          <div className="chips" role="group" aria-label="Filter">
            {['Weiß', 'Schwarz', 'Fällig', 'Pflicht', 'Fallen'].map((c) => (
              <button key={c} className={chips.has(c) ? 'chip on' : 'chip'} aria-pressed={chips.has(c)} onClick={() => setChips(toggle(chips, c))}>
                {c}
              </button>
            ))}
          </div>
        </Block>

        <Block id="hinweise" title="Hinweise, Marken, Zustände">
          <p className="note">Erklärung zur Stellung nach 1. e4 c6. Für spätere Züge gibt es keinen eigenen Text.</p>
          <p className="note good">
            <b>Du kommst gut aus der Eröffnung.</b> Nach 10 Zügen stehst du im Schnitt bei 56 % Gewinnchance.
          </p>
          <p className="note warn">chess.com hat für einen Monat nicht geantwortet. Er fehlt noch in der Auswertung.</p>
          <p className="note bad">Sf6 kostet 14 Prozentpunkte Gewinnchance. Richtig ist d5.</p>
          <div className="status">
            <div className="progress">
              <div className="progress-label">Stockfish prüft deine Stellungen: 1.204 von 3.410</div>
              <progress value={1204} max={3410} aria-label="Fortschritt der Analyse" />
            </div>
            <button>Anhalten</button>
          </div>
          <div className="status">
            <p>Diese Auswahl ist noch nicht geprüft.</p>
            <button className="primary">Analyse starten</button>
          </div>
          <div className="row">
            <span className="tag">Kurs</span>
            <span className="tag ok">Gelernt</span>
            <span className="tag inaccuracy">Ungenauigkeit</span>
            <span className="tag mistake">Fehler</span>
            <span className="tag blunder">Grober Fehler</span>
            <span className="tag new">Neu</span>
            <span className="tag danger">Boss</span>
            <span className="badge">3</span>
            <span className="badge curated">ausgearbeitet</span>
          </div>
          <div className="row">
            <span className="verdict good">Du kommst gut aus der Eröffnung</span>
            <span className="verdict warn">Punkte gehen später verloren</span>
            <span className="verdict bad">Oft schlechter nach der Eröffnung</span>
            <span className="verdict neutral">Zu wenige Partien</span>
          </div>
        </Block>

        <Block id="fortschritt" title="Fortschritt">
          <div className="dp-grid">
            <div className="progress" role="progressbar" aria-label="Leer" aria-valuenow={0}>
              <span style={{ width: '0%' }} />
            </div>
            <div className="progress" role="progressbar" aria-label="35 Prozent" aria-valuenow={35}>
              <span style={{ width: '35%' }} />
            </div>
            <div className="progress thick" role="progressbar" aria-label="Voll" aria-valuenow={100}>
              <span style={{ width: '100%' }} />
            </div>
            <div className="progress accent" role="progressbar" aria-label="Akzent" aria-valuenow={60}>
              <span style={{ width: '60%' }} />
            </div>
            <div className="progress gold" role="progressbar" aria-label="Gold" aria-valuenow={80}>
              <span style={{ width: '80%' }} />
            </div>
            <div className="progress wilt" role="progressbar" aria-label="Welkt" aria-valuenow={50}>
              <span style={{ width: '50%' }} />
            </div>
            <progress value={7} max={12} aria-label="Fortschritt" />
            <progress aria-label="Läuft" />
          </div>
          <div className="dp-grid">
            <span className="rbar" role="img" aria-label="Siege 52, Remis 8, Niederlagen 40">
              <i className="win" style={{ flexGrow: 52 }} />
              <i className="draw" style={{ flexGrow: 8 }} />
              <i className="loss" style={{ flexGrow: 40 }} />
            </span>
            <span className="legend">
              <span>
                <i className="win" />
                Sieg
              </span>
              <span>
                <i className="draw" />
                Remis
              </span>
              <span>
                <i className="loss" />
                Niederlage
              </span>
            </span>
            <span className="rbar book" role="img" aria-label="Weiß 38, Remis 34, Schwarz 28">
              <i className="win" style={{ flexGrow: 38 }} />
              <i className="draw" style={{ flexGrow: 34 }} />
              <i className="loss" style={{ flexGrow: 28 }} />
            </span>
          </div>
        </Block>

        <Block id="pakete" title="Wissenspakete (.pack-grid, .pack-card) und Medaillen">
          <ul className="pack-grid">
            {(
              [
                ['london', 'Londoner System', 'white', '1. d4 d5 2. Lf4', true, 64, ['gold', 'silver', 'bronze', 'none']],
                ['caro', 'Caro-Kann', 'black', '1. e4 c6', true, 30, ['silver', 'bronze', 'none']],
                ['dutch', 'Leningrader Holländisch', 'black', '1. d4 f5 2. g3 Sf6 3. Lg2 g6', false, 5, ['none']],
              ] as const
            ).map(([id, name, side, moves, curated, pct, medals]) => (
              <li key={id}>
                <button className={packs.has(id) ? 'pack-card selected' : 'pack-card'} aria-pressed={packs.has(id)} onClick={() => setPacks(toggle(packs, id))}>
                  <span className="pack-card-head">
                    <span className={`side ${side}`}>{side === 'white' ? 'Weiß' : 'Schwarz'}</span>
                    {curated && <span className="badge curated">ausgearbeitet</span>}
                  </span>
                  <h3>{name}</h3>
                  <span className="mv">{moves}</span>
                  <span className="progress" role="progressbar" aria-label={`${pct} Prozent gelernt`} aria-valuenow={pct}>
                    <span style={{ width: `${pct}%` }} />
                  </span>
                  <span className="medals">
                    {medals.map((m, i) => (
                      <span key={i} className={`medal ${m}`}>
                        {{ gold: 'Gold', silver: 'Silber', bronze: 'Bronze', none: 'Knospe' }[m]}
                      </span>
                    ))}
                  </span>
                </button>
              </li>
            ))}
            <li>
              <a className="pack-card" href="#pakete">
                <span className="side">Beide Seiten</span>
                <h3>Eigene Eröffnung hinzufügen</h3>
                <span className="muted">Jede andere Eröffnung als automatisches Paket aus Meisterpartien und Stockfish.</span>
              </a>
            </li>
          </ul>
          <div className="row">
            <span className="medal none">Noch keine</span>
            <span className="medal bronze">Bronze</span>
            <span className="medal silver">Silber</span>
            <span className="medal gold">Gold</span>
            <span className="medal gold lg">Gold</span>
            <span className="medal silver" role="img" aria-label="Silber" title="Silber" />
          </div>
        </Block>

        <Block id="zahlen" title="Kennzahlen (.stat-row, .stat, .tiles)">
          <div className="stat-row">
            <div className="stat">
              <b>42</b>
              <span>Varianten gelernt</span>
            </div>
            <div className="stat good">
              <b>87 %</b>
              <span>auf Anhieb richtig</span>
            </div>
            <div className="stat accent">
              <b>12</b>
              <span>heute fällig</span>
            </div>
            <div className="stat">
              <b>7</b>
              <span>Fallen gesammelt</span>
            </div>
          </div>
          <div className="tiles">
            <div>
              <span>Partien</span>
              <b>318</b>
              <small>Ø 1480 gegen Ø 1466</small>
            </div>
            <div>
              <span>Punkte</span>
              <b>54 %</b>
              <small>50 % ist ausgeglichen</small>
            </div>
            <div>
              <span>Gewinnchance nach 10 Zügen</span>
              <b>56 %</b>
              <small>aus 290 Partien</small>
            </div>
          </div>
        </Block>

        <Block id="echo" title="Partie-Echo (.echo, .echo-item)">
          <ul className="echo">
            <li className="echo-item good new">
              <b>
                Caro-Kann sitzt <span className="tag new">Neu</span>
              </b>
              <p>Gestern hast du in drei Partien die Vorstoßvariante bis Zug 9 genau nach Plan gespielt.</p>
              <small>vor 2 Stunden · Blitz</small>
            </li>
            <li className="echo-item warn">
              <b>Hier bist du abgewichen</b>
              <p>
                Nach <span className="mv">1. d4 f5 2. c4</span> hast du <span className="mv">e6</span> gespielt. Im Holländisch-Paket steht <span className="mv">Sf6</span>.
              </p>
              <small>gestern · Rapid</small>
              <div className="actions">
                <button className="primary">Stellung üben</button>
                <button className="ghost">Partie ansehen</button>
              </div>
            </li>
            <li className="echo-item">
              <b>Neue Variante gesehen</b>
              <p>Dein Gegner spielte gegen das Londoner System 2. … c5. Diese Variante steht noch nicht in deinem Baum.</p>
              <small>vor 3 Tagen</small>
            </li>
          </ul>
        </Block>

        <Block id="fallen" title="Fallensammlung (.trap-card)">
          <ul className="trap-grid">
            <li>
              <article className="trap-card collected">
                <h3>Die Fischfalle</h3>
                <p className="mv">1. e4 c6 2. d4 d5 3. e5 Lf5 4. g4</p>
                <p>Weiß jagt den Läufer. Wer hier zu gierig ist, verliert eine Figur.</p>
                <span className="tag ok">Gesammelt am 18. Dez.</span>
              </article>
            </li>
            <li>
              <article className="trap-card">
                <h3>Elefantenfalle</h3>
                <p className="mv">1. d4 d5 2. c4 e6 3. Sc3 Sf6 4. Lg5 Sbd7</p>
                <p>Noch nicht gesammelt. Spiele sie einmal richtig.</p>
              </article>
            </li>
            <li>
              <article className="trap-card locked" aria-label="Gesperrte Falle">
                <h3>Noch verborgen</h3>
                <p>Wird frei, wenn deine Holländisch-Hauptvariante Bronze erreicht.</p>
              </article>
            </li>
          </ul>
        </Block>

        <Block id="wahl" title="Eröffnungswahl (.picker-side, .picker-bar, .option-card)">
          <div className="picker">
            <div className="picker-sides">
              {(
                [
                  ['white', 'Mit Weiß', 'Du machst den ersten Zug.', [['lon', 'London-System', '1.d4 2.Lf4', 'ruhig, fast immer gleich'], ['dg', 'Damengambit', '1.d4 d5 2.c4', 'klassisch']]],
                  ['black', 'Mit Schwarz', 'Dein Gegner macht den ersten Zug.', [['caro', 'Caro-Kann', '1.e4 c6', 'solide, klare Pläne'], ['sic', 'Sizilianisch', '1.e4 c5', 'scharf, viel Theorie']]],
                ] as const
              ).map(([side, title, text, cards]) => (
                <section key={side} className={`picker-side ${side}`}>
                  <header>
                    <span className="cg-wrap side-king" aria-hidden="true" dangerouslySetInnerHTML={{ __html: `<piece class="king ${side}"></piece>` }} />
                    <div>
                      <h2>{title}</h2>
                      <p className="muted">{text}</p>
                    </div>
                    <span className="side-count">{cards.filter(([id]) => id === picked).length} gewählt</span>
                  </header>
                  <div className="pack-grid">
                    {cards.map(([id, name, mv, txt]) => (
                      <button key={id} className={picked === id ? 'option-card selected' : 'option-card'} aria-pressed={picked === id} onClick={() => setPicked(id)}>
                        <b>{name}</b>
                        <span className="mv">{mv}</span>
                        <small>{txt}</small>
                      </button>
                    ))}
                  </div>
                </section>
              ))}
            </div>
            <div className="picker-bar">
              <div className="row between">
                <button type="button" className="switch" role="switch" aria-checked="true">
                  In der Tagesrunde
                </button>
                <button className="primary big">Mit 1 Eröffnung loslegen</button>
              </div>
            </div>
          </div>
        </Block>

        <Block id="feier" title="Aufstieg (.celebrate)">
          <Celebrate />
          <div className="row">
            <button onClick={() => setToast(true)}>Als Meldung unten zeigen (.celebrate.toast)</button>
          </div>
        </Block>

        <Block id="leer" title="Leerer Zustand (.empty)">
          <p className="empty">
            Im Moment gibt es hier nichts zu üben. <a href="#leer">Zurück: Analyse</a>
          </p>
          <div className="empty">
            <h3>Dein Baum ist noch ein Samen</h3>
            <p className="muted">Wähle eine Eröffnung, dann wächst hier der erste Ast.</p>
            <button className="primary">Eröffnung wählen</button>
          </div>
        </Block>

        <Block id="brett" title="Brett und Übung" note="Pfeile: Grün bester Zug, Hellgrün ebenso gut, Rot dein Zug, Blau Gegnerzüge. Gelbgrün: letzter Zug. Rechts: Schach.">
          <div className="study">
            <div className="study-board">
              <div className="board-wrap">
                <div className="evalbar white" role="img" aria-label="Bewertung +0,4">
                  <i style={{ height: '56%' }} />
                </div>
                <Board
                  epd={ITALIAN[3].epd}
                  side="white"
                  last={{ epd: ITALIAN[2].epd, uci: ITALIAN[3].uci }}
                  arrows={[
                    { uci: 'f1b5', kind: 'best' },
                    { uci: 'f1c4', kind: 'alt' },
                    { uci: 'h2h3', kind: 'bad' },
                    { uci: 'd2d4', kind: 'hint' },
                  ]}
                  onMove={() => undefined}
                />
              </div>
              <div className="nav steps">
                <button>← Zug zurück</button>
                <button disabled>Zug vor →</button>
                <button aria-pressed="true">Zugmöglichkeiten</button>
              </div>
            </div>
            <div className="study-info task">
              <p className="muted">Italienische Partie</p>
              <ol className="movelist mv" aria-label="Züge">
                {['1. e4', 'e5', '2. ♘f3', '♞c6', '3. ♗b5'].map((m, i) => (
                  <li key={i}>
                    <button aria-current={i === 3} className={i > 3 ? 'future' : ''}>
                      {m}
                    </button>
                  </li>
                ))}
              </ol>
              <h2>Finde den besten Zug für Weiß</h2>
              <p className="muted">Hier hast du 3-mal einen schwachen Zug gespielt.</p>
              <p className="note good">Richtig. So kann es weitergehen: 3. ♗b5 a6 4. ♗a4 ♞f6</p>
              <button className="primary big">Weiter</button>
              <div className="panel">
                <table className="moves opts">
                  <thead>
                    <tr>
                      <th>Zug</th>
                      <th className="r ev">Bewertung</th>
                      <th className="r">Verlust</th>
                      <th className="r">Meister</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>
                        <button className="mvb">♗b5</button>
                        <span className="tag">Lösung</span>
                        <small>Spanische Partie</small>
                      </td>
                      <td className="r ev">+0,4</td>
                      <td className="r">0 %</td>
                      <td className="r">52 %</td>
                    </tr>
                    <tr>
                      <td>
                        <button className="mvb">♗c4</button>
                        <small>Italienische Partie</small>
                      </td>
                      <td className="r ev">+0,3</td>
                      <td className="r">0 %</td>
                      <td className="r">21 %</td>
                    </tr>
                    <tr>
                      <td>
                        <button className="mvb">h3</button>
                        <span className="tag">Dein Zug</span>
                      </td>
                      <td className="r ev">−0,1</td>
                      <td className="r losswarn">−6 %</td>
                      <td className="r">&lt; 1 %</td>
                    </tr>
                    <tr>
                      <td>
                        <button className="mvb">♘g5</button>
                      </td>
                      <td className="r ev">−0,9</td>
                      <td className="r lossbad">−14 %</td>
                      <td className="r">–</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
          <div className="mcards">
            <a className="mcard" href="#brett">
              <Board epd={MATE[6].epd} side="black" still coords={false} last={{ epd: MATE[5].epd, uci: MATE[6].uci }} label="Schachmatt" />
              <span>
                <b>Schach und matt</b>
              </span>
              <span className="muted">Rotes Feld: König im Schach</span>
            </a>
            <a className="mcard" href="#brett">
              <Board epd={CARO[3].epd} side="black" still coords={false} arrows={[{ uci: 'c8f5', kind: 'best' }, { uci: 'g8f6', kind: 'bad' }]} label="Caro-Kann" />
              <span>
                <b>2. … ♞f6</b> statt ♝f5
              </span>
              <span className="muted">4-mal gespielt, kostet je 9 Prozentpunkte</span>
            </a>
            <a className="mcard" href="#brett">
              <Board epd={LONDON[2].epd} side="white" still coords={false} arrows={[{ uci: 'c7c5', kind: 'hint' }, { uci: 'g8f6', kind: 'hint' }]} label="London" />
              <span>
                <b>Gegnerzüge</b>
              </span>
              <span className="muted">Blau: was deine Gegner spielen</span>
            </a>
            <a className="mcard" href="#brett">
              <Board epd={START} side="white" still coords={false} label="Grundstellung" />
              <span>
                <b>Grundstellung</b>
              </span>
              <span className="muted">Helles und dunkles Holz</span>
            </a>
          </div>
        </Block>

        <Block id="listen" title="Tabellen, Listen und Karten">
          <div className="scroll">
            <table className="openings">
              <thead>
                <tr>
                  <th>Eröffnung</th>
                  <th className="r">Partien</th>
                  <th>Ergebnisse</th>
                  <th className="r">Punkte</th>
                  <th>Einordnung</th>
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    ['Londoner System', 212, [120, 14, 78], '60 %', 'good', 'Du kommst gut aus der Eröffnung'],
                    ['Caro-Kann-Verteidigung', 141, [60, 11, 70], '47 %', 'warn', 'Punkte gehen später verloren'],
                    ['Holländische Verteidigung', 64, [22, 4, 38], '38 %', 'bad', 'Oft schlechter nach der Eröffnung'],
                  ] as const
                ).map(([name, n, [w, d, l], pts, tone, text]) => (
                  <tr key={name}>
                    <td>
                      <a href="#listen">{name}</a>
                    </td>
                    <td className="r">{n}</td>
                    <td>
                      <span className="rbar">
                        <i className="win" style={{ flexGrow: w }} />
                        <i className="draw" style={{ flexGrow: d }} />
                        <i className="loss" style={{ flexGrow: l }} />
                      </span>
                    </td>
                    <td className="r">{pts}</td>
                    <td>
                      <span className={`verdict ${tone}`}>{text}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="tilesgrid">
            <li>
              <a href="#listen">
                <b>Londoner System</b>
                <span className="muted">für Weiß, 5 von 8 Varianten gelernt</span>
                <progress value={5} max={8} aria-label="Fortschritt" />
              </a>
            </li>
            <li>
              <a href="#listen">
                <b>Caro-Kann</b>
                <span className="muted">für Schwarz, 8 Varianten</span>
              </a>
            </li>
          </ul>
          <ul className="lines">
            <li>
              <a href="#listen">Vorstoßvariante</a>
              <span className="mv">1. e4 c6 2. d4 d5 3. e5</span>
            </li>
            <li>
              <a href="#listen">Abtauschvariante</a>
              <span className="mv">1. e4 c6 2. d4 d5 3. exd5 cxd5</span>
            </li>
          </ul>
          <ol className="courselines">
            <li>
              <div>
                <b>Hauptvariante</b> <span className="tag ok">Gelernt</span>
                <p className="mv">1. d4 d5 2. ♗f4 ♞f6 3. e3 e6 4. ♘f3</p>
                <p className="muted">Weiß baut ruhig auf und greift später am Königsflügel an.</p>
              </div>
              <div className="row">
                <button>Lernen</button>
                <button>Abfragen</button>
              </div>
            </li>
          </ol>
          <article className="mrow">
            <Board epd={CARO[3].epd} side="black" still coords={false} arrows={[{ uci: 'c8f5', kind: 'best' }, { uci: 'g8f6', kind: 'bad' }]} label="Fehler" />
            <div>
              <p className="line mv">1. e4 c6 2. d4 d5</p>
              <h3>
                3. … ♞f6 <span className="tag mistake">Fehler</span>
              </h3>
              <p>
                Du spielst das in 4 von 9 Partien, zuletzt am 12. Dez. 2026. Jedes Mal sinkt deine Gewinnchance um <b>9 Prozentpunkte</b>.
              </p>
              <dl>
                <dt className="g">Besser</dt>
                <dd className="mv">3. … ♝f5 4. ♘c3 e6</dd>
                <dt className="b">Darauf folgt</dt>
                <dd className="mv">4. e5 ♞fd7 5. e6</dd>
              </dl>
              <p className="links">
                <a href="#listen">Im Zugbaum ansehen</a>
                <a href="#listen">Partie vom 12. Dez. 2026 ↗</a>
              </p>
            </div>
          </article>
          <section className="guide">
            <h2>So funktioniert die Eröffnung</h2>
            <p className="lead">Schwarz stützt d5 mit c6 und entwickelt den hellen Läufer vor die Bauernkette.</p>
            <div className="cols">
              <div>
                <h3>Pläne für Schwarz</h3>
                <ul>
                  <li>Läufer nach f5 oder g4, bevor e6 kommt</li>
                  <li>Mit c5 die weiße Kette angreifen</li>
                </ul>
              </div>
              <div>
                <h3>Darauf achten</h3>
                <ul>
                  <li>Nach e5 nicht zu passiv werden</li>
                </ul>
              </div>
            </div>
          </section>
        </Block>

        <Block id="farben" title="Farben">
          <Swatches theme={theme} />
        </Block>
        <Block id="kontrast" title="Kontrast (live berechnet)" note="Werte nach WCAG 2.1. Text braucht 4,5 : 1, große Schrift und Ränder von Bedienelementen 3 : 1.">
          <ContrastTable theme={theme} />
        </Block>

        <Block id="schrift" title="Schrift">
          <h1>Überschrift 1 in Fraunces</h1>
          <h2>Überschrift 2: Was dich am meisten kostet</h2>
          <h3>Überschrift 3 in Nunito</h3>
          <p className="lead">Einleitung: Die App liest deine öffentlichen Partien, sucht wiederkehrende Fehler und macht daraus Übungen.</p>
          <p>
            Fließtext in Nunito mit <b>fett</b>, <a href="#schrift">Link</a> und Zügen in Figurenschrift: <span className="mv">1. d4 d5 2. ♗f4 ♞f6 3. e3 c5 4. c3 ♞c6 5. ♘d2</span>
          </p>
          <p className="muted">Gedämpfter Text für Zusatzinfos.</p>
          <p>
            <small>Kleiner Text, z. B. Quellenangaben.</small>
          </p>
        </Block>
      </main>
      {toast && <Celebrate toast onClose={() => setToast(false)} />}
    </>
  );
}

// Nur Gestaltung der Vorschauseite, nicht Teil der App
const css = `
.dp-block { padding-top: .5rem; scroll-margin-top: 6rem; }
.dp-block > h2 { padding-bottom: .4rem; border-bottom: 2px solid var(--line); }
.dp-grid { display: grid; gap: .9rem; grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr)); align-items: center; }
.dp-swatch-groups { display: grid; gap: 1.25rem; grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr)); }
.dp-swatches { list-style: none; padding: 0; display: grid; gap: .35rem; margin-top: .5rem; }
.dp-swatches li { display: grid; grid-template-columns: 2rem auto 1fr; gap: .6rem; align-items: center; }
.dp-swatches small { text-align: right; font-variant-numeric: tabular-nums; }
.dp-chip { width: 2rem; height: 2rem; border-radius: 10px; box-shadow: inset 0 0 0 1px rgb(0 0 0 / .12), var(--shadow-1); }
.dp-sample { display: inline-block; padding: .2rem .6rem; border-radius: 8px; font-weight: 700; border: 1px solid var(--line); }
code { font-size: .85em; }
`;
const style = document.createElement('style');
style.textContent = css;
document.head.append(style);
applyTheme((params.get('theme') as Theme | null) ?? 'light');
createRoot(document.getElementById('root')!).render(<Preview />);
