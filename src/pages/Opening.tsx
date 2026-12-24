import { verdict } from '../lib/analysis';
import { guideFor } from '../lib/guides';
import { de, gameGroup } from '../lib/openings';
import { guidePackId } from '../lib/store';
import type { Color } from '../lib/types';
import { AnalysisStatus, FilterBar, Legend, ResultBar, colorName, num, pct } from '../ui/bits';
import { GuideText } from '../ui/GuideText';
import { useData } from '../ui/data';
import { href } from '../ui/router';
import { MistakeRow } from './Mistakes';

export function OpeningPage({ color, group }: { color: Color; group: string }) {
  const { reports, trees, games } = useData();
  const r = reports[color];
  const o = r.openings.find((x) => x.group === group);
  const guide = guideFor(group, color);
  const ms = r.mistakes.filter((m) => m.group === group);
  // Einstieg in den Zugbaum: die häufigste gemeinsame Zugfolge dieser Eröffnung
  const start = mainLine(games.filter((g) => g.color === color && gameGroup(g) === group).map((g) => g.sans));
  return (
    <>
      <header className="page-head">
        <div>
          <p className="crumb">
            <a href={href('analyse')}>Analyse</a>
          </p>
          <h1>
            {de(group)} <small>mit {colorName(color)}</small>
          </h1>
        </div>
        <FilterBar />
      </header>
      <AnalysisStatus />
      {!o ? (
        <p className="empty">In dieser Auswahl hast du diese Eröffnung nicht gespielt. Wähle oben einen längeren Zeitraum.</p>
      ) : (
        <>
          <p className={`note ${verdict(o).tone}`}>
            <b>{verdict(o).text}.</b> {explain(o.afterWp, o.score, o.goodScore, o.goodN)}
          </p>
          <div className="tiles">
            <div>
              <span>Partien</span>
              <b>{num(o.n)}</b>
              <ResultBar w={o.w} d={o.d} l={o.l} />
              <Legend />
            </div>
            <div>
              <span>Punkte</span>
              <b>{pct(o.score)}</b>
              <small>
                Ø {Math.round(o.myAvg)} gegen Ø {Math.round(o.oppAvg)}
              </small>
            </div>
            <div>
              <span>Gewinnchance nach 10 Zügen</span>
              <b>{o.afterWp === null ? '–' : pct(o.afterWp)}</b>
              <small>aus {num(o.afterN)} Partien, 50 % ist ausgeglichen</small>
            </div>
            <div>
              <span>Ø Verlust je bekanntem Zug</span>
              <b>{o.avgLoss === null ? '–' : pct(o.avgLoss, 1)}</b>
              <small>in Stellungen, die mehrfach vorkamen</small>
            </div>
          </div>
          <div className="actions">
            <a className="button primary" href={href('ueben', 'varianten', color, group)}>
              Gegen deine häufigsten Gegnerzüge spielen
            </a>
            {ms.length > 0 && (
              <a className="button" href={href('ueben', 'fehler', color, group)}>
                {ms.length} Fehler üben
              </a>
            )}
            {guide && (
              <a className="button" href={href('repertoire', guidePackId(guide.id))}>
                Kurs „{guide.title}“
              </a>
            )}
            <a className="button" href={href('baum', color, start.join('_') || 'start')}>
              Zugbaum öffnen
            </a>
          </div>
        </>
      )}
      {ms.length > 0 && (
        <section>
          <div className="sec-head">
            <h2>Wiederkehrende Fehler</h2>
          </div>
          <div className="mrows">
            {ms.slice(0, 5).map((m) => (
              <MistakeRow key={m.id} m={m} />
            ))}
          </div>
          {ms.length > 5 && <a href={href('fehler', color, group)}>Alle {ms.length} zeigen</a>}
        </section>
      )}
      {guide && <GuideText guide={guide} focus={color} />}
      {!guide && trees[color].size > 0 && (
        <p className="muted">
          Zu dieser Eröffnung gibt es keinen deutschen Text. Im <a href={href('baum', color, start.join('_') || 'start')}>Zugbaum</a> findest du Meisterzüge und die Erklärung aus Wikibooks.
        </p>
      )}
    </>
  );
}

/** Gemeinsame Zugfolge, solange mindestens 60 % der Partien ihr folgen. */
export function mainLine(all: string[][], share = 0.6): string[] {
  const out: string[] = [];
  let rest = all;
  for (let i = 0; i < 10 && rest.length; i++) {
    const c = new Map<string, number>();
    for (const s of rest) if (s[i]) c.set(s[i], (c.get(s[i]) ?? 0) + 1);
    const top = [...c.entries()].sort((a, b) => b[1] - a[1])[0];
    if (!top || top[1] / rest.length < share) break;
    out.push(top[0]);
    rest = rest.filter((s) => s[i] === top[0]);
  }
  return out;
}

function explain(wp: number | null, score: number, goodScore: number | null, goodN: number): string {
  const parts: string[] = [];
  if (wp !== null) parts.push(`Nach 10 Zügen stehst du im Schnitt bei ${pct(wp)} Gewinnchance und holst am Ende ${pct(score)} der Punkte.`);
  if (goodScore !== null && goodN >= 10) parts.push(`In den ${num(goodN)} Partien, in denen du dann klar besser standest, waren es ${pct(goodScore)}.`);
  return parts.join(' ');
}
