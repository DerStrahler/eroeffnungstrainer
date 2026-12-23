import type { Guide } from '../lib/guides';
import type { Color } from '../lib/types';
import { lineText } from '../lib/chess';
import { Prose } from './bits';
import { href } from './router';

export function GuideText({ guide, focus }: { guide: Guide; focus: Color }) {
  const sides = focus === 'white' ? (['white', 'black'] as const) : (['black', 'white'] as const);
  return (
    <section className="guide">
      <h2>So funktioniert die Eröffnung</h2>
      <p className="lead">
        <Prose text={guide.idea} />
      </p>
      <div className="cols">
        {sides.map((s) => (
          <div key={s}>
            <h3>{s === 'white' ? 'Pläne für Weiß' : 'Pläne für Schwarz'}</h3>
            <ul>
              {guide[s].map((t) => (
                <li key={t}>
                  <Prose text={t} />
                </li>
              ))}
            </ul>
          </div>
        ))}
        <div>
          <h3>Darauf achten</h3>
          <ul>
            {guide.pitfalls.map((t) => (
              <li key={t}>
                <Prose text={t} />
              </li>
            ))}
          </ul>
        </div>
      </div>
      <h3>Die wichtigsten Varianten</h3>
      <ul className="lines">
        {guide.lines.map((l) => (
          <li key={l.name}>
            <a href={href('baum', guide.side, l.sans.join('_'))}>
              <Prose text={l.name} />
            </a>
            <span className="mv">{lineText(l.sans)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
