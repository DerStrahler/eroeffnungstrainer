// Erklärungen zu den Übungsarten; sie erscheinen beim Fragezeichen neben der Übung.
import { Help } from './Help';

export type ModeId = 'tagesrunde' | 'lernen' | 'abfragen' | 'wiederholen' | 'fehler' | 'sparring' | 'gegnerzuege' | 'quiz' | 'raetsel' | 'fallen';

interface Mode {
  name: string;
  /** Was passiert */
  what: string;
  /** Wofür es gut ist */
  why: string;
  time: string;
}

export const MODES: Record<ModeId, Mode> = {
  tagesrunde: {
    name: 'Tagesrunde',
    what: 'Erst kommen die Stellungen aus deinen Eröffnungen, die heute zur Wiederholung dran sind. Ist wenig fällig, lernst du danach eine neue Variante. Zum Schluss kannst du Bonus-Rätsel lösen oder eine Falle sammeln.',
    why: 'Die beste Übung für jeden Tag: Du vergisst nichts und lernst trotzdem dazu.',
    time: 'etwa 5 bis 10 Minuten',
  },
  lernen: {
    name: 'Lernen',
    what: 'Ein blauer Pfeil zeigt dir jeden Zug der Variante, du spielst ihn auf dem Brett nach. Die Züge des Gegners macht die App. Zu wichtigen Zügen steht daneben, warum man sie spielt. Am Ende kannst du die Variante gleich ohne Pfeile abfragen.',
    why: 'Für den ersten Kontakt mit einer neuen Variante.',
    time: '2 bis 4 Minuten',
  },
  abfragen: {
    name: 'Abfragen',
    what: 'Du spielst die Variante ohne Pfeile aus dem Kopf, der Gegner zieht automatisch. Bei einem falschen Zug zeigt die App den richtigen, und die Stellung kommt bald wieder dran.',
    why: 'Um zu prüfen, ob eine Variante sitzt.',
    time: '1 bis 2 Minuten',
  },
  wiederholen: {
    name: 'Wiederholen (Gießen)',
    what: 'Du siehst eine Stellung, die du schon gelernt hast, und spielst deinen Zug. Richtig: Die Stellung kommt erst nach einer längeren Pause wieder (1, 3, 7, 16 Tage und mehr). Falsch: Sie kommt bald wieder.',
    why: 'So bleibt das Gelernte im Kopf. Jede gegossene Stellung hält deinen Baum grün.',
    time: 'wenige Sekunden je Stellung',
  },
  fehler: {
    name: 'Deine Fehler üben',
    what: 'Stellungen aus deinen chess.com-Partien, in denen du mindestens zweimal einen schwachen Zug gespielt hast. Du suchst den besseren Zug, Stockfish prüft ihn. Danach kommt die Stellung in die Wiederholung.',
    why: 'Damit du die Fehler, die dich wirklich Punkte kosten, nicht noch einmal machst.',
    time: 'wenige Sekunden je Stellung',
  },
  sparring: {
    name: 'Sparring',
    what: 'Ein Gegner spielt die Züge, die Spieler deiner Stärke in dieser Eröffnung wirklich wählen: häufige oft, seltene selten. Du antwortest mit deinem Repertoire. Weichst du ab, nennt die App deinen Repertoirezug, und die Stellung kommt in die Wiederholung. Der Boss-Kampf geht gegen eine gefährliche Nebenvariante.',
    why: 'Üben wie in einer echten Partie, in zufälliger Reihenfolge statt Variante für Variante.',
    time: '2 bis 3 Minuten',
  },
  gegnerzuege: {
    name: 'Gegen deine häufigsten Gegnerzüge',
    what: 'Die App zieht so, wie deine Gegner auf chess.com es getan haben: häufige Züge oft, seltene selten. Stockfish prüft deine Antworten, auch wenn es kein Repertoire dazu gibt.',
    why: 'Für Eröffnungen, die du spielst, aber noch nicht als Repertoire gelernt hast.',
    time: '2 bis 3 Minuten',
  },
  quiz: {
    name: 'Varianten-Quiz',
    what: 'Du siehst eine Stellung und wählst aus drei oder vier Antworten: Welche Variante ist das, oder wie geht es hier weiter? Gezogen wird nicht.',
    why: 'Damit du Pläne und Namen verstehst und nicht nur Züge auswendig kannst. Das hilft, wenn der Gegner vom Buch abweicht.',
    time: 'etwa 2 Minuten für 6 Fragen',
  },
  raetsel: {
    name: 'Rätsel',
    what: 'Echte Stellungen aus Partien mit dieser Eröffnung, in denen ein Zug die Partie entscheidet. Der Gegner macht den ersten Zug, dann findest du die Fortsetzung. Dein Rätselwert steigt und fällt mit deinen Lösungen und bestimmt, wie schwer die nächsten sind.',
    why: 'Taktik genau in den Stellungen, die in deinen Partien vorkommen.',
    time: 'etwa 3 Minuten für 5 Rätsel',
  },
  fallen: {
    name: 'Fallen',
    what: 'Typische Fallen der Eröffnung: deine eigenen, mit denen du Fehler des Gegners bestrafst, und solche, in die du nicht hineinlaufen sollst. Du spielst sie bis zum entscheidenden Zug durch. Gelöst kommt die Falle in deine Sammlung.',
    why: 'Schnelle Punkte holen und selbst keine verschenken.',
    time: 'etwa 1 Minute je Falle',
  },
};

/** Fragezeichen zu einer oder mehreren Übungen */
export function ModeHelp({ id }: { id: ModeId | ModeId[] }) {
  const ms = (Array.isArray(id) ? id : [id]).map((x) => MODES[x]);
  return (
    <Help about={ms.map((m) => m.name).join(' und ')}>
      {ms.map((m) => (
        <div key={m.name}>
          <b className="help-title">{m.name}</b>
          <p>{m.what}</p>
          <p>
            <b>Wofür:</b> {m.why} <span className="muted">Dauer: {m.time}.</span>
          </p>
        </div>
      ))}
    </Help>
  );
}

/** Alle Übungsarten in einer Zeile, jede mit ihrem Fragezeichen */
export function ModeList() {
  return (
    <ul className="mode-list">
      {(Object.keys(MODES) as ModeId[]).map((id) => (
        <li key={id}>
          {MODES[id].name} <ModeHelp id={id} />
        </li>
      ))}
    </ul>
  );
}
