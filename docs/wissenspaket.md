# Wissenspakete

Ein Wissenspaket enthält alles, was der Eröffnungstrainer über eine Eröffnung weiß: Varianten als Baum,
Erklärungen, Pläne, Fallen, Videos und Quellen. Jede Eröffnung hat denselben Aufbau, deshalb zeigt die App
jedes Paket gleich an. Eine neue Eröffnung braucht nur ein neues Paket, keinen Umbau der Website.

- **Ausgearbeitet** (`origin: "kuratiert"`): Datei `src/data/packs/<id>.json`, recherchiert und geprüft.
- **Automatisch** (`origin: "automatisch"`): erzeugt die App selbst für jede andere Eröffnung aus
  Lichess, chessdb.cn, Stockfish und Wikibooks. Gleicher Aufbau, aber ohne Texte zu Plänen und Fallen.

Der Aufbau ist in `src/lib/pack.ts` festgelegt (Typ `Pack`). Diese Datei erklärt, wie man ein Paket ausarbeitet.

## So arbeitest du ein neues Paket aus

Diese Anleitung gilt für Menschen und für Claude. Für Claude reicht der Befehl `/recherche <Eröffnung>, <Eröffnung> …`:
Er setzt für jede Eröffnung ein Team ein und führt alle Schritte selbst aus (`.claude/skills/recherche/SKILL.md`).
Die Schritte 2 bis 4 übernimmt dabei großenteils `scripts/recherche.mjs`: Es holt Häufigkeiten und Bewertungen,
baut daraus das Zuggerüst und macht aus einer kurzen Textdatei das fertige Paket.

1. **Eröffnung festlegen.** `id` (klein-mit-bindestrich), `side`, `start` (gemeinsamer Anfang aller Varianten,
   z. B. `["e4", "c6"]` für Caro-Kann, `["d4"]` für das London-System, weil Weiß gegen jeden Gegnerzug
   sein System spielt).
2. **Daten sammeln.**
   - Lichess-Meisterdatenbank: `https://explorer.lichess.org/masters?fen=<FEN>` (ohne Anmeldung).
   - Lichess-Spielerdatenbank (was Spieler auf Vereinsniveau spielen): `https://explorer.lichess.org/lichess?…`,
     braucht `LICHESS_TOKEN` aus `.env.local` als `Authorization: Bearer …`. Höchstens eine Anfrage pro Sekunde;
     bei HTTP 429 eine Minute warten.
   - Eigene Partien: `node scripts/my-games.mjs <games.json> <user> <white|black> <Züge…>` zeigt, was die
     Gegner des Nutzers wirklich spielen.
   - Wikibooks „Chess Opening Theory“ (CC BY-SA), lichess-org/chess-openings (CC0), Lichess-Studien,
     Artikel und YouTube-Videos von Großmeistern und bekannten Trainern.
   - Stockfish über `scripts/check-pack.mjs`.
3. **Varianten als Baum anlegen.** Eine Stammvariante (`parent: null`), alle anderen zweigen von einer
   Elternvariante ab. Jede Variante enthält die **vollständige** Zugfolge ab der Grundstellung und
   **endet mit einem eigenen Zug**.
4. **Prüfen**, bis es keine Fehler mehr gibt:
   `node scripts/check-pack.mjs <id> --coverage`
5. **Rätsel erzeugen:** `node scripts/build-puzzles.mjs <id>` (nutzt `puzzleTags` und `side`; braucht die
   Rätseldatenbank in `.cache/lichess_db_puzzle.csv.zst`, siehe `docs/research/puzzles.md`). In der Ausgabe auf
   Warnungen achten: Tags ohne Rätsel, weniger als 150 Rätsel.

## Regeln für den Inhalt

**Ein Zug je Stellung.** Das Repertoire gibt in jeder Stellung, in der du am Zug bist, genau einen Zug vor,
egal über welche Variante man dorthin kommt. Das Prüfprogramm meldet Widersprüche.

**Gegnerzüge nach Häufigkeit.** Abgedeckt wird, was auf Vereinsniveau (Lichess 1200–2000, Durchschnitt beider Spieler, Blitz und Schnellschach)
und bei Meistern häufig vorkommt. Faustregel: Jeder Gegnerzug mit mindestens 8 % Anteil an einer
Stellung im Repertoire bekommt eine Antwort, bis der Plan klar ist. Seltene, aber gefährliche Züge
(Gambits, Fallen) bekommen eine Variante mit `danger: true`.

**Prioritäten.**
- `1` Pflicht: Hauptvarianten, die in jeder zweiten bis dritten Partie kommen.
- `2` Wichtig: regelmäßige Nebenvarianten.
- `3` Vertiefung: seltener, für später.

**Tiefe.** So tief, bis der Plan klar ist und kein Gegnerzug mehr sofort Wissen verlangt, meist Zug 8 bis 14.
Lieber wenige klare Varianten als lange Zugketten ohne Erklärung.

**Stockfish.** Eigene Züge nach `start` dürfen höchstens 5 Prozentpunkte Gewinnwahrscheinlichkeit kosten.
Ein Theoriezug, den Stockfish knapp schlechter findet, braucht einen Eintrag in `accept` mit Begründung und
darf höchstens 10 Prozentpunkte kosten. Die Endstellung soll für dich mindestens ausgeglichen sein (nicht
schlechter als −0,9). Gegnerzüge werden nicht bewertet: Gerade schlechte Gegnerzüge sollen bestraft werden.

**Texte.**
- Deutsch, Du-Form, kurze Sätze, so dass ein Vereinsspieler um 1200 sie versteht.
- Züge in Backticks und englischer Schreibweise: `Nf3`, `O-O`, `exd5`. Die App zeigt sie mit Figurensymbolen.
- `notes` erklären die **Idee** eines Zuges, nicht den Zug selbst („Der Läufer kommt vor `e6` heraus, sonst
  sperrt ihn der eigene Bauer ein.“). Nicht jeder Zug braucht eine Notiz; ein bis vier pro Variante.
- `plan` sagt, wie es nach dem letzten Zug weitergeht: Bauernhebel, Figurenwege, Endspielgedanken. Das Quiz fragt
  danach; sonst zeigt die App statt des Texts die Züge aus `replies`, `setup` und `remember`.
- `ideas`: die 5 bis 10 wichtigsten Pläne und Muster der ganzen Eröffnung.
- **Eigene Worte.** Nichts wörtlich aus Büchern, Artikeln, Wikibooks oder Videos übernehmen. Züge und
  Fakten sind frei, Formulierungen nicht. Woher das Wissen stammt, steht in `sources`.

**Antworten auf Gegnerzüge** (`replies`, `setup`, `remember`). Daraus werden die farbigen Pfeile auf dem Brett.

```json
"replies": [
  { "on": ["e3", "Nf3", "c4", "Nd2", "Nc3"], "play": ["Bg7"] },
  { "on": ["h4"], "play": ["h6"], "why": "fragt den Läufer sofort" }
],
"setup": ["Nf6", "Bd6/Be7", "O-O"],
"remember": "Solange der Läufer auf g5 steht, bleibt dein e-Bauer stehen."
```

- Eine Gruppe je Antwort: Alle Gegnerzüge mit derselben Antwort stehen zusammen in `on` und bekommen eine Farbe.
  Höchstens vier verschiedene Antworten je Stellung.
- `play`: deine Antwort. Mehrere Einträge heißen „beides gut“, die erste ist die Empfehlung.
- `at`: Der Gegner weicht schon früher ab. Index seines Zugs in `sans`, den er durch einen Zug aus `on` ersetzt.
- `after`: Züge, die vorher noch kommen, z. B. `["e4", "d6"]`.
- `setup`: dein weiterer Aufbau der Reihe nach, `a/b` für gleich gute Züge. Jeder Zug muss auf dem Brett möglich
  sein, wenn der Gegner nichts dagegen tut.
- `remember`: ein Satz zum Merken, der nicht schon in den Pfeilen steckt. Er nennt Figur, Weg und Grund, denn er steht
  ohne die Züge da: nicht „Das Feld e4 ist interessant“, sondern „Dein Springer will über f6 nach e4. …“
- `node scripts/check-setup.mjs <paket>` prüft den ersten Aufbauzug gegen alle Gegnerzüge, die laut Vereinsstatistik in
  mindestens 2 % der Partien vorkommen. Wo er etwas verliert, fehlt eine Antwort in `replies`.
- Schneller als JSON von Hand: eine Textdatei nach dem Muster in `scripts/replies.mjs` schreiben und mit
  `node scripts/replies.mjs <paket> <datei> --write` einlesen.
- Äste aus eigenen Partien (`echo-…`) und selbst erstellte Kurse bekommen `replies` von selbst: `src/lib/arrows.ts`
  sammelt bis zu sieben naheliegende Gegnerzüge (eigene Partien, Meister, Stockfish) und fasst sie zu höchstens vier
  Antworten zusammen, die höchstens 0,2 Bauern schlechter sind als der beste Zug. Ein leeres `replies: []` heißt dort:
  geprüft, es gibt keine Antworten.
- Das Prüfprogramm spielt jede Antwort nach, bewertet sie mit Stockfish (höchstens 5 Prozentpunkte Verlust ohne
  Hinweis, höchstens 10 überhaupt) und meldet Widersprüche zu anderen Varianten.

**Fallen** (`traps`).
- `side: "for"`: Der Gegner macht bei `sans[mistake]` einen typischen Fehler; der Zug danach bestraft ihn.
- `side: "against"`: Du würdest bei `sans[mistake]` hineinfallen; `answer` ist der richtige Zug.
- Das Prüfprogramm verlangt, dass der Fehler laut Stockfish wirklich mindestens 8 Prozentpunkte kostet.
- Nur Fallen, die auf Vereinsniveau tatsächlich vorkommen.

**Videos** (`videos`).
- Nur Links, keine Abschriften. `about` beschreibt in eigenen Worten, worum es geht und für wen es passt.
- Mit Zeitmarke, wenn ein Video mehrere Themen hat: `https://www.youtube.com/watch?v=<id>&t=123s`.
- Bevorzugt Großmeister, Internationale Meister und bekannte Trainer, Deutsch oder Englisch.
- Nur Videos, die frei abrufbar sind und deren Inhalt zum Repertoire passt; Abweichungen in `about` nennen.

**Rätsel** (`puzzleTags`): Werte aus der Spalte `OpeningTags` der Lichess-Rätseldatenbank. Jedes Rätsel dort hat
zwei Tags, Familie und Variante (`Caro-Kann_Defense Caro-Kann_Defense_Advance_Variation`); es kommt in Frage, wenn
einer davon in der Liste steht. Die Reihenfolge der Liste ist egal.
- Enthält eine Familie nur Partien dieser Eröffnung, genügt die Familie: Caro-Kann `["Caro-Kann_Defense"]`.
- Sonst die einzelnen Varianten: alle, die durch die Zugwahl des Gegners entstehen, aber keine, in denen die
  eigene Seite anders aufbaut. Leningrader Holländisch: Leningrad, Semi-Leningrad und die weißen Abweichungen
  (`Dutch_Defense_Raphael_Variation`, `…_Staunton_Gambit` …), nicht Stonewall, Classical oder Rubinstein.
- Führt Lichess die Eröffnung unter mehreren Familien, die passenden Varianten aus allen: London
  `Queens_Pawn_Game_London_System`, `Indian_Defense_London_System`, die Familie `London_System` usw.
- Tags nachsehen mit `node scripts/build-puzzles.mjs --list-tags <Text>`. Zahlen und Beispiele:
  `docs/research/puzzle-tags.md`.
- Bevorzugt werden von selbst die Varianten, in denen die Linien des Pakets enden. Die Liste legt nur fest, was
  überhaupt in Frage kommt.

## Prüfprogramm

```
node scripts/check-pack.mjs [id ...] [--depth 18] [--engines 4] [--coverage] [--strict]
```

- `✗` Fehler: muss behoben werden.
- `!` Warnung: prüfen; Lücken entweder schließen oder bewusst offen lassen (seltene Züge).
- `·` Hinweis.

Bewertungen werden in `.cache/` gespeichert; ein zweiter Lauf geht schnell.
