import { useEffect } from 'react';
import { dueQueue } from './lib/repertoire';
import { guidePackId, useStore } from './lib/store';
import { Daily } from './pages/Daily';
import { DataPage } from './pages/DataPage';
import { Home, useRound } from './pages/Home';
import { Info } from './pages/Info';
import { Lexicon, LexiconEntry } from './pages/Lexicon';
import { Mistakes } from './pages/Mistakes';
import { OpeningPage } from './pages/Opening';
import { Overview } from './pages/Overview';
import { PackPage } from './pages/PackPage';
import { Picker } from './pages/Picker';
import { Practice } from './pages/Practice';
import { TreePage } from './pages/Tree';
import { DataProvider } from './ui/data';
import { useBoardSize } from './ui/BoardSize';
import { useLook } from './ui/look';
import { href, replace, useRoute } from './ui/router';

const NAV = [
  ['', 'Repertoire'],
  ['tagesrunde', 'Tagesrunde'],
  ['analyse', 'Analyse'],
  ['baum', 'Zugbaum'],
  ['lexikon', 'Lexikon'],
  ['daten', 'Daten'],
] as const;

/** Lesezeichen auf die frühere Seite „Training“ führen dorthin, wo die Übung jetzt liegt */
function OldTraining({ parts }: { parts: string[] }) {
  const guide = parts[0] === 'kurs' && parts[1]?.startsWith('guide|') ? parts[1].slice(6) : null;
  useEffect(() => replace(...(guide ? ['repertoire', guidePackId(guide)] : parts.length ? ['ueben', ...parts] : [''])));
  return null;
}

function Page({ r }: { r: string[] }) {
  const color = r[1] === 'black' ? 'black' : 'white';
  switch (r[0]) {
    case 'fehler':
      return <Mistakes key={r.join('/')} color={r[1]} group={r[2]} />;
    case 'eroeffnung':
      return <OpeningPage color={color} group={r[2] ?? ''} />;
    case 'ueben':
      return <Practice key={r.join('/')} parts={r.slice(1)} />;
    case 'training':
      return <OldTraining parts={r.slice(1)} />;
    case 'baum':
      return <TreePage color={color} line0={r[2] && r[2] !== 'start' ? r[2].split('_') : []} />;
    case 'lexikon':
      return r[1] ? <LexiconEntry key={r.slice(1).join('/')} fam={r[1]} epd={r[2]} /> : <Lexicon />;
    case 'daten':
      return <DataPage />;
    case 'info':
      return <Info />;
    case 'analyse':
      return <Overview />;
    case 'start':
      return <Picker />;
    case 'tagesrunde':
      return <Daily key={r.join('/')} />;
    case 'repertoire':
      return <PackPage key={r[1]} id={r[1] ?? ''} />;
    default:
      return <Home />;
  }
}

function DueBadge({ cards }: { cards: Map<string, import('./lib/types').Card> }) {
  const { active, paused } = useRound();
  const due = dueQueue(active, cards, 99, undefined, paused).length;
  return due > 0 ? (
    <span className="badge" aria-label={`${due} fällig`}>
      {due}
    </span>
  ) : null;
}

export function App() {
  const r = useRoute();
  const ready = useStore((s) => s.ready);
  const fatal = useStore((s) => s.fatal);
  const theme = useStore((s) => s.settings.theme);
  const cards = useStore((s) => s.cards);
  const init = useStore((s) => s.init);
  useEffect(() => void init(), [init]);
  useBoardSize();
  const look = useLook();
  useEffect(() => {
    if (theme === 'auto') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
    // Browserleiste in der Farbe des Hintergrunds
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const paint = () => document.querySelector('meta[name="theme-color"]')?.setAttribute('content', (theme === 'auto' ? mq.matches : theme === 'dark') ? '#1d1611' : '#f7f0e3');
    paint();
    mq.addEventListener('change', paint);
    return () => mq.removeEventListener('change', paint);
  }, [theme]);
  // Bittet den Browser, den Lernstand auch bei knappem Speicher zu behalten; Firefox würde dafür nachfragen
  const learned = cards.size > 0;
  useEffect(() => {
    if (learned && !navigator.userAgent.includes('Firefox')) void navigator.storage?.persist?.().catch(() => false);
  }, [learned]);
  const page = r.slice(0, r[0] === 'baum' ? 1 : undefined).join('/');
  useEffect(() => void scrollTo(0, 0), [page]);
  const active = r[0] === 'eroeffnung' || r[0] === 'fehler' || (r[0] === 'ueben' && r[1] !== 'kurs') ? 'analyse' : r[0] === 'ueben' ? 'lexikon' : r[0] === 'repertoire' || r[0] === 'start' ? '' : (r[0] ?? '');
  return (
    <>
      <nav className="top" aria-label="Hauptmenü">
        <a className="brand" href="#/">
          Eröffnungstrainer
        </a>
        <div className="links">
          {NAV.map(([k, t]) => (
            <a key={k} href={k ? href(k) : '#/'} aria-current={active === k ? 'page' : undefined}>
              {t}
              {k === 'tagesrunde' && <DueBadge cards={cards} />}
            </a>
          ))}
        </div>
      </nav>
      <main>
        {fatal ? (
          <p className="note bad">{fatal}</p>
        ) : ready && look ? (
          <DataProvider>
            <Page r={r} />
          </DataProvider>
        ) : (
          <p className="muted">Wird geladen …</p>
        )}
      </main>
      <footer className="foot">
        <span>Eröffnungstrainer {__VERSION__}</span>
        <a href={href('info')}>Über die App, Datenschutz und Lizenz</a>
      </footer>
    </>
  );
}
