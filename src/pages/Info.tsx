import { href } from '../ui/router';

const Out = ({ to, children }: { to: string; children: string }) => (
  <a href={to} target="_blank" rel="noreferrer">
    {children}
  </a>
);

/** Über die App: Datenschutz, Lizenz und Quellcode */
export function Info() {
  return (
    <>
      <header className="page-head">
        <h1>Über die App</h1>
        <p className="muted">Eröffnungstrainer, {__VERSION__}. Ein privates Projekt: kostenlos, ohne Werbung und ohne Anmeldung.</p>
      </header>
      <section>
        <h2>Deine Daten</h2>
        <ul className="bullets">
          <li>
            Dein Lernstand, deine Partien und alle Einstellungen liegen <b>nur in diesem Browser</b>. Niemand sonst sieht sie, auch nicht der Betreiber dieser Seite.
          </li>
          <li>Keine Cookies, keine Besucherzählung, keine Schriften oder Skripte von fremden Servern.</li>
          <li>
            Auf einem anderen Gerät fängst du neu an. Unter <a href={href('daten')}>Daten</a> kannst du den Lernstand als Datei sichern, mitnehmen und auch alles löschen.
          </li>
        </ul>
      </section>
      <section>
        <h2>Welche Dienste die App anspricht</h2>
        <p>Diese Dienste sehen wie bei jedem Seitenaufruf deine Internetadresse. Sonst bekommen sie nur, was hier steht:</p>
        <ul className="bullets">
          {__SOURCE_URL__ && (
            <li>
              <b>GitHub</b> liefert die Seite aus und <Out to="https://docs.github.com/de/site-policy/privacy-policies/github-general-privacy-statement">protokolliert dabei Zugriffe</Out>.
            </li>
          )}
          <li>
            <b>chess.com</b> bekommt den Benutzernamen, den du eingibst, um dessen öffentliche Partien zu laden. Danach fragt die App dort beim Öffnen von selbst nach neuen Partien. Gibst du keinen Namen ein, wird chess.com nicht angesprochen.
          </li>
          <li>
            <b>Lichess</b>, <b>chessdb.cn</b> und <b>Wikibooks</b> bekommen nur Stellungen oder Zugfolgen, etwa wenn du Meisterpartien, Bewertungen oder Erklärungen ansiehst oder einen neuen Ast anlegst.
          </li>
          <li>
            <b>YouTube</b> und andere Seiten öffnen sich erst, wenn du einen Link anklickst.
          </li>
        </ul>
      </section>
      <section>
        <h2>Lizenz und Quellcode</h2>
        <p>
          Der Eröffnungstrainer ist freie Software unter der <Out to="https://www.gnu.org/licenses/gpl-3.0.html">GNU General Public License</Out>, Version 3 oder neuer: Du darfst ihn benutzen, weitergeben und verändern, solange die Lizenz und der offene Quellcode erhalten bleiben. Er kommt ohne jede Garantie.
        </p>
        <p>{__SOURCE_URL__ ? <Out to={__SOURCE_URL__}>Quellcode auf GitHub</Out> : 'Der Quellcode liegt im Projektordner, aus dem diese Fassung gebaut ist.'}</p>
        <ul className="bullets">
          <li>
            Brett: Chessground, Schachregeln: chessops, Rechenkern: Stockfish (alle GPL). <a href="./lizenzen.txt">Lizenztexte aller Bestandteile</a>
          </li>
          <li>
            Figuren: „Cburnett“ von Colin M. L. Burnett und „Merida“ von Armando Hernandez Marroquin (GPL). <a href="./figuren-lizenzen.txt">Einzelheiten</a>
          </li>
          <li>Namen der Varianten, Rätsel und Vereinsstatistik: freie Datenbanken von Lichess.</li>
        </ul>
      </section>
    </>
  );
}
