# Eröffnungstrainer

Web-App zum Lernen von Schacheröffnungen. Du wählst deine Eröffnungen, lernst sie Variante für Variante und wiederholst sie in wachsenden Abständen. Für jede Eröffnung wächst ein Baum: Jede Variante ist ein Ast, der mit dem Lernen von der Knospe bis Gold aufsteigt. Dazu liest die App die öffentlichen Partien eines chess.com-Kontos, zeigt, wo du dein Repertoire verlassen hast, und macht aus wiederkehrenden Fehlern Übungen.

Die App läuft ganz im Browser: ohne Anmeldung, ohne Werbung, der Lernstand bleibt auf deinem Gerät.

## Benutzen

Ist die App veröffentlicht, genügt der Link; installieren musst du nichts. **Auf iPhone und iPad** solltest du sie zuerst über „Teilen“ → „Zum Home-Bildschirm“ ablegen und immer von dort öffnen. Safari löscht den Lernstand sonst nach sieben Tagen ohne Besuch.

Jeder Browser und jedes Gerät hat eigene Daten. Den Lernstand nimmst du als Datei mit: Seite „Daten“, „Lernstand sichern“.

### Auf dem eigenen PC starten (Windows)

Voraussetzung ist [Node.js](https://nodejs.org). `start.cmd` doppelklicken, der Browser öffnet sich mit http://localhost:5173. Das schwarze Fenster muss offen bleiben, solange du die App nutzt. In einem anderen Browser auf demselben PC gibst du dieselbe Adresse ein; von anderen Geräten aus ist diese Fassung nicht erreichbar.

### Erster Start

Beim ersten Mal fragt die App, welche Eröffnungen du lernen willst. Es gibt zwei Felder, eines für Weiß und eines für Schwarz, darin Rubriken nach dem ersten Zug (1.e4, 1.d4 und andere). Du kannst so viele wählen, wie du möchtest; sind mehrere dabei, die du fast noch nie gespielt hast, weist dich die App darauf hin. Weißt du nicht, was zu dir passt, gib dort deinen chess.com-Benutzernamen ein: Die App schlägt dir dann Eröffnungen aus deinen Partien vor und begründet sie. Ohne Partien nennt sie einen Kurs zum Einstieg. Den Namen kannst du auch später unter „Analyse“ eingeben. Laden und Auswerten dauert bei einigen tausend Partien etwa zwei Minuten. Antwortet chess.com für einen Monat nicht, lässt die App ihn aus und bietet an, ihn nachzuladen.

## Was die App kann

- **Repertoire:** deine Eröffnungen mit ihrem Baum, Medaillen je Variante und deiner Serie (Tage in Folge, mit Frostschutz für einen freien Tag pro Woche). Jede Eröffnung lässt sich für die Tagesrunde ausschalten, wenn du dich gerade auf andere konzentrieren willst; der Lernstand bleibt
- **Tagesrunde:** erst die fälligen Stellungen, dann eine neue Variante; dauert meist wenige Minuten. Danach als Bonus eine noch nicht gesammelte Falle und drei Rätsel
- **Eröffnungsseite:** großer Baum, zu jeder Variante Züge, Erklärungen und Plan, dazu Ideen, Fallen, Videos und Quellen
- **Sparring:** ein Gegner spielt die Züge, die Spieler deiner Stärke auf Lichess wirklich wählen; jede Abweichung von deinem Repertoire kommt sofort in die Wiederholung. Auf Wunsch gegen eine gefährliche Nebenvariante
- **Fallen sammeln:** die App spielt eine typische Falle bis zum entscheidenden Moment vor, dann findest du den Zug, der sie zuschnappen lässt oder ihr ausweicht. Gelöste Fallen kommen in deine Sammlung
- **Varianten-Quiz:** zu einer Stellung die richtige Variante oder den passenden Plan wählen; die Fragen entstehen aus den Varianten jeder Eröffnung, zuerst zu denen, die du schon lernst
- **Rätsel aus deiner Eröffnung:** Taktikaufgaben aus der Lichess-Rätseldatenbank, die in deinen Eröffnungen entstanden sind, mit eigenem Rätselwert und Wiederholung verpasster Aufgaben
- **Partie-Echo:** nach neuen Partien zeigt die App, wo du dein Repertoire gehalten oder verlassen hast; Abweichungen kommen in die nächste Tagesrunde, aus unbekannten Gegnerzügen lässt sich ein neuer Ast anlegen, auf Wunsch von selbst. Welche Bedenkzeiten zählen, stellst du ein (Bullet ist anfangs aus); jeden Ast aus deinen Partien kannst du wieder entfernen. Zu jedem neuen Ast rechnet Stockfish farbige Antwortpfeile aus: am Ende der Variante und direkt nach deiner ersten Antwort auf den ungewohnten Zug. Selbst erstellte Kurse bekommen sie auch
- **Analyse:** Ergebnisse je Eröffnung und Einordnung, ob du Punkte in der Eröffnung oder erst später verlierst; von hier aus übst du deine Fehler und spielst gegen die häufigsten Gegnerzüge
- **Fehler:** wiederholte Fehler, Stellungen ohne festen Plan, Stellungen mit viel Bedenkzeit
- **Züge eintippen:** mit der Tab-Taste erscheint am unteren Rand des Bretts ein Feld für Züge in deutscher (Sf3, Lc4, 0-0), englischer (Nf3) oder Feldschreibweise (g1f3)
- **Zug zurück:** in jeder Übung mit den Knöpfen unter dem Brett, den Pfeiltasten oder einem Klick auf einen früheren Zug; von dort lässt sich anders weiterspielen
- **Zugmöglichkeiten:** in jeder Stellung mehrere Züge mit Bewertung, Verlust, Häufigkeit in deinen Partien und bei Meistern; bei Fehlerkarten und Kursabfragen zählt das Nachsehen als nicht gewusst
- **Zugbaum:** eigene Partien, alle Zugmöglichkeiten, Meisterpartien und Erklärungen zu jeder Stellung
- **Lernstand sichern:** auf der Seite Daten als Datei speichern und in einem anderen Browser oder auf einem anderen Gerät wieder laden
- **Lexikon:** 3.865 benannte Varianten, 26 Eröffnungen mit deutscher Erklärung; jede andere lässt sich als Eröffnung ins Repertoire holen

## Wissenspakete

Jede Eröffnung ist ein Wissenspaket mit demselben Aufbau, beschrieben in [docs/wissenspaket.md](docs/wissenspaket.md). Es gibt drei Arten:

- **ausgearbeitet:** von Hand geprüfte Pakete in `src/data/packs/`, mit Varianten nach Häufigkeit, Fallen, Videos und Quellen
- **Grundkurs:** die deutschen Kurse aus alpha 1.0
- **selbst erstellt:** aus Meisterpartien, Zugbewertungen und den Zügen deiner Gegner zusammengestellt

Ein neues ausgearbeitetes Paket ist eine JSON-Datei in `src/data/packs/`; die Oberfläche muss dafür nicht geändert werden. `npm run check-pack` prüft jedes Paket: Züge, Aufbau, Bewertung mit Stockfish und ob häufige Gegnerzüge fehlen.

## Woher die Daten kommen

| Quelle | Wofür | Wie |
| --- | --- | --- |
| chess.com (öffentliche Schnittstelle) | deine Partien | online, ohne Passwort |
| lichess-org/chess-openings (CC0) | Namen der Varianten | fest eingebaut |
| Meisterdatenbank von Lichess | was Meister spielen | online |
| Lichess-Datenbank (Spielerpartien) | was Gegner deiner Stärke spielen | beim Erstellen der Pakete, mit eigenem Zugang |
| chessdb.cn | Zugbewertungen | online |
| Wikibooks, „Chess Opening Theory“ (CC BY-SA 4.0) | englische Erklärungen | online |
| Stockfish 19 lite | Auswertung deiner Züge | läuft im Browser |
| Figurensätze Cburnett und Merida aus Lichess (GPL) | Aussehen der Figuren, Lizenzen in `public/figuren-lizenzen.txt` | fest eingebaut |

Partien, Auswertung und Lernstand liegen nur im Browser. Löschst du dort die Websitedaten, ist auch der Lernstand weg.

## Für Änderungen am Code

```
npm run dev            Entwicklung (Port 5174, mit eigenen Daten)
npm test               Tests
npm run build          fertige Fassung nach dist
npm run check-guides   prüft die Züge aller deutschen Kurse mit Stockfish
npm run check-pack     prüft die Wissenspakete (mit --coverage auch fehlende Gegnerzüge)
npm run check-setup    prüft, ob die Aufbau-Pfeile gegen alle üblichen Gegnerzüge gut sind
node scripts/e2e/daily.mjs   Oberflächentest der Tagesrunde (Entwicklungsserver muss laufen)
node scripts/e2e/look.mjs    Oberflächentest für Figuren und Brettfarben
node scripts/e2e/plan.mjs    Oberflächentest für Antwortpfeile, Fragezeichen und Partie-Echo
node scripts/e2e/echo-options.mjs   Oberflächentest für die Einstellungen des Partie-Echos
node scripts/e2e/own-arrows.mjs     Oberflächentest für die Antwortpfeile in Ästen aus deinen Partien und eigenen Kursen
node scripts/e2e/echo-built.mjs http://localhost:5173/   prüft das Partie-Echo in der fertig gebauten Version
node scripts/e2e/friends.mjs Oberflächentest für den ersten Besuch, den iPhone-Hinweis und die Infoseite
node scripts/e2e/built.mjs http://localhost:5173/    prüft die fertig gebaute Version (Seiten, Züge, Töne)
npm run openings       lädt die Variantenliste neu
node scripts/build-icons.mjs   zeichnet die App-Symbole neu
node scripts/publish.mjs <GitHub-Konto>   bereitet die Veröffentlichung auf GitHub Pages in .online/ vor, lädt nichts hoch
                       (Anleitung: docs/veroeffentlichen.md)
```

Nach Änderungen am Code `npm run build` ausführen, denn `start.cmd` startet die fertige Fassung.

## Lizenz

GNU General Public License, Version 3 oder neuer, siehe [LICENSE](LICENSE). Brett, Schachregeln und Stockfish stehen ebenfalls unter der GPL. Wer die App weitergibt oder veröffentlicht, muss deshalb auch den Quellcode offenlegen. Die Lizenztexte aller Bestandteile sammelt `npm run engine` in `public/lizenzen.txt`.
