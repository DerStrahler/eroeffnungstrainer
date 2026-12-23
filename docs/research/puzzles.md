# Rätsel aus der Lichess-Rätseldatenbank

Stand 21.12.2026. Programm: `scripts/build-puzzles.mjs`, Tests: `tests/build-puzzles.test.mjs`, Tags je Eröffnung:
`docs/research/puzzle-tags.md`.

## Quelle und Lizenz

- **Datei:** <https://database.lichess.org/lichess_db_puzzle.csv.zst> (Seite: <https://database.lichess.org/#puzzles>).
  Stand der verwendeten Datei: 1. Dezember 2026, 311 MB komprimiert, 6.217.718 Rätsel. Lichess erneuert sie
  monatlich.
- **Lizenz:** Lichess gibt die Rätseldatenbank unter **CC0 1.0** frei (gemeinfrei). Wir dürfen die Rätsel also
  kopieren, auswählen, verändern und mit der App weitergeben, auch an Freunde, ohne Bedingungen.
- **Nennung:** Nicht vorgeschrieben, aber wir nennen Lichess trotzdem. Jede Rätseldatei enthält `credit`
  („Rätsel von lichess.org“), `license` (`CC0-1.0`), `source` und `puzzleUrl`; die App zeigt das unter jedem Rätsel
  mit Link auf das Rätsel bei Lichess.
- **Nicht ins Repository:** die Datenbank selbst. Sie liegt in `.cache/` (steht in `.gitignore`) oder dort, wohin
  `LICHESS_PUZZLE_DB` oder `--db` zeigt. Das Programm liest die `.zst`-Datei als Datenstrom und entpackt sie nur im
  Speicher (`zlib.createZstdDecompress`, in Node seit 23.8 und 22.15; getestet mit Node 26). Eine entpackte Kopie
  entsteht nie; ein Durchlauf über alle 6,2 Millionen Rätsel dauert etwa 6 Sekunden.
- Ins Repository kommen nur die ausgewählten Rätsel, 150 je Paket, unter 60 KB je Datei.

## Spalten der Datenbank

Kopfzeile: `PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,GameUrl,OpeningTags,DailyDate`.
Das Programm sucht die Spalten über den Namen, neue Spalten stören also nicht.

| Spalte | Bedeutung |
| --- | --- |
| `PuzzleId` | ID des Rätsels bei Lichess, Grundlage für den Lernstand in der App |
| `FEN` | Stellung **vor** dem ersten Zug. Wer dort am Zug ist, ist der Gegner; der Löser hat die andere Farbe |
| `Moves` | Züge in UCI. Der erste Zug ist der des Gegners, danach abwechselnd Löser und Gegner; der letzte gehört dem Löser |
| `Rating` | Rätselwertung (Glicko-2), `RatingDeviation` ihre Unsicherheit |
| `Popularity` | −100 bis 100 aus Daumen hoch/runter der Löser |
| `NbPlays` | wie oft das Rätsel gespielt wurde |
| `Themes` | Lichess-Themen: Motive (`fork`, `pin` …) und Angaben zu Länge, Phase und Ergebnis (`short`, `middlegame`, `crushing` …) |
| `GameUrl` | Partie und Halbzug, z. B. `https://lichess.org/game/nyE9rzFs/black#28` |
| `OpeningTags` | leer oder genau zwei Einträge, Familie und Variante (siehe `puzzle-tags.md`) |
| `DailyDate` | nur bei 1.839 Rätseln gefüllt (Zeitstempel in Millisekunden, vermutlich der Tag als Tagesrätsel); wird nicht verwendet |

## Aufruf

```
node scripts/build-puzzles.mjs <id|datei ...> [--db <datei>] [--tags A,B] [--side white|black] [--prefer A,B|none]
     [--max 150] [--min-rating 600] [--max-rating 2000] [--min-popularity 80] [--min-plays 100] [--out <ordner>]
node scripts/build-puzzles.mjs --list-tags <Text> [--db <datei>]
```

- `<id>` nimmt `puzzleTags` und `side` aus `src/data/packs/<id>.json`. Gibt es das Paket (noch) nicht, gelten
  `--tags` und `--side`. Mehrere Pakete in einem Aufruf lesen die Datenbank nur einmal.
- `--list-tags Dutch` listet alle OpeningTags, die den Text enthalten, mit Anzahl. Damit findet man die Tags für
  ein neues Paket.
- Das Programm meldet Tags ohne ein einziges Rätsel (meist ein Tippfehler) und Dateien über 60 KB.

So entstanden die heutigen Dateien (die Pakete gab es da noch nicht; Tag-Listen gekürzt, vollständig in
`puzzle-tags.md`):

```
node scripts/build-puzzles.mjs london --side white --tags London_System,London_System_with_Bd3,...
node scripts/build-puzzles.mjs caro-kann --side black --tags Caro-Kann_Defense
node scripts/build-puzzles.mjs leningrad-dutch --side black --tags <18 Tags aus puzzle-tags.md> \
     --prefer Dutch_Defense_Leningrad_Variation,Dutch_Defense_Semi-Leningrad_Variation
```

## Auswahlregeln

**1. Tags.** Ein Rätsel kommt in Frage, wenn mindestens einer seiner beiden OpeningTags in `puzzleTags` steht. Ein
Familientag erfasst also alle Varianten der Familie.

**2. Grenzen** (alle einstellbar). Zahlen: alle Rätsel mit OpeningTag und Wertung 600–2000 (1.002.071 Rätsel),
ausgezählt am 21.12.2026.

| Grenze | Wert | Begründung |
| --- | --- | --- |
| Wertung | 600–2000 | Der Rätselwert in der App beginnt bei 1200. Unter 600 sind 91 % der Rätsel ein Matt in 1, eine hängende Figur oder ein Einzüger (zwischen 600 und 2000: 30 %). Bei einem Rätselwert von 1300 sagt die Elo-Formel der App für ein 2000er Rätsel 2 % Lösungen voraus, für ein 600er 98 %. Der Bereich reicht also für die Spielstärke des Nutzers und lässt schwächeren und stärkeren Freunden Platz. |
| Beliebtheit | ≥ 80 | Median 91, 10 % der Rätsel liegen unter 71. Die Grenze wirft die unteren 17 % hinaus: Rätsel, die Löser oft unklar oder mehrdeutig fanden (z. B. zwei gleich gute Züge, von denen nur einer zählt). |
| Versuche | ≥ 100 | Unter 100 Versuchen ist die Wertung noch unsicherer (mittlere Abweichung 88 statt 78 Punkte) und die Beliebtheit beruht auf wenigen Stimmen. Fällt bei 18 % weg. |

Beide Grenzen zusammen lassen 76 % übrig; für Caro-Kann und London bleiben mehr als genug (18.078 bzw. 10.367
Kandidaten mit Löser auf der eigenen Seite), für Leningrad gerade so (1.977).

**3. Prüfung mit chessops.** Jede FEN muss eine mögliche Stellung sein, die Zugzahl gerade und mindestens 2, jeder
Zug legal. Die Züge werden in die Schreibweise der App gebracht: **Rochade als König auf Turm** (`e1h1`
statt `e1g1`), wie `canonical()` in `src/lib/chess.ts` und das Brett. Ungültige Rätsel werden gemeldet und
weggelassen.

**4. Vorrang.** Die Kandidaten kommen in vier Stufen dran; eine Stufe wird erst angefasst, wenn die vorige leer ist:

1. Löser spielt die **Seite des Pakets** und das Rätsel stammt aus einer **bevorzugten Variante**
2. Löser spielt die Seite des Pakets
3. Gegenseite und bevorzugte Variante
4. Gegenseite

„Seite des Pakets“ heißt: Wer London spielt, löst als Weiß, wer Caro-Kann oder Holländisch spielt, als Schwarz.
Rätsel der Gegenseite (der Gegner hat die Taktik) füllen nur auf; in den drei heutigen Dateien war das nicht nötig.
**Bevorzugt** sind ohne `--prefer` die Varianten, in denen die Linien des Pakets enden: Für jede Linie sucht das
Programm in `src/data/openings.json` die tiefste benannte Stellung (Vergleich der Stellung, also auch nach
Zugumstellung) und bildet daraus den Lichess-Tag. Wer im Paket viel Vorstoßvariante hat, bekommt so zuerst
Rätsel aus der Vorstoßvariante. `--prefer A,B` setzt die Liste von Hand, `--prefer none` schaltet den Vorrang ab.

**5. Verteilung.** Innerhalb einer Stufe geht die Auswahl reihum durch die Wertungsstufen von je 200 Punkten
(600–799, 800–999 … 1800–2000), damit jede Spielstärke genug findet. In jeder Stufe stehen die 40 besten
Kandidaten nach Güte (`Beliebtheit + 5 · log10(Versuche)`) zur Wahl; genommen wird der, dessen Motive bisher am
seltensten gewählt wurden. Motive sind die Themen ohne Länge, Phase, Ergebnis und Herkunft (`short`, `long`,
`veryLong`, `oneMove`, `opening`, `middlegame`, `endgame`, `master`, `masterVsMaster`, `superGM`, `crushing`,
`advantage`, `equality`, `mate`).

**6. Höchstens ein Rätsel je Partie.** Aus einer Partie entstehen bei Lichess manchmal mehrere Rätsel, die sich
sehr ähneln.

**7. Gleiches Ergebnis bei gleicher Eingabe.** Ohne Zufall; bei Gleichstand entscheidet die PuzzleId.

## Dateiformat `src/data/puzzles/<id>.json`

Die App lädt die Datei mit derselben ID wie das Paket, sonst die ID ohne `basis-` (`puzzleKey` in
`src/lib/puzzles.ts`). Eine Datei je Paket; gibt es keine, zeigt die App für das Paket keine Rätsel.

Kopf:

| Feld | Inhalt |
| --- | --- |
| `schema` | `1` |
| `pack`, `side` | Paket-ID und Seite des Pakets (`white`/`black`) |
| `tags`, `prefer` | verwendete OpeningTags und bevorzugte Tags |
| `source` | `Lichess-Rätseldatenbank, https://database.lichess.org/#puzzles` |
| `license` | `CC0-1.0` |
| `credit` | `Rätsel von lichess.org` |
| `puzzleUrl` | `https://lichess.org/training/{id}`, `{id}` durch die PuzzleId ersetzen |
| `filter` | Grenzen des Laufs (`rating`, `minPopularity`, `minPlays`) |
| `candidates` | Kandidaten nach den Grenzen: alle, mit Löser auf der Seite des Pakets, davon aus bevorzugten Varianten |
| `generated` | Datum des Laufs |
| `puzzles` | die Rätsel, nach Wertung sortiert, eines je Zeile (Änderungen bleiben in Git lesbar) |

Ein Rätsel:

| Feld | Inhalt |
| --- | --- |
| `id` | PuzzleId |
| `fen` | volle FEN aus der Datenbank, Stellung vor dem Gegnerzug |
| `moves` | UCI, Rochade als König auf Turm. `moves[0]` spielt der Gegner, dann abwechselnd du und er; gerade Anzahl, der letzte Zug ist deiner |
| `rating` | Rätselwertung |
| `themes` | Lichess-Themen unverändert (deutsche Namen: `THEME` in `src/lib/puzzles.ts`) |
| `side` | Farbe des Lösers; heute immer gleich der Seite des Pakets |
| `opening` | Varianten-Tag des Rätsels in Lichess-Schreibweise (`Caro-Kann_Defense_Advance_Variation`); zum Anzeigen `_` durch Leerzeichen ersetzen |
| `game` | `GameUrl` aus der Datenbank (Partie bei Lichess mit Halbzug) |

Wie bei Lichess zählt beim letzten Zug jedes Matt, auch wenn es nicht der hinterlegte Zug ist (`checkMove` in
der App). In den drei Dateien kommt keine Umwandlung im Zug des Lösers vor. Eine Rochade enthalten 13 Rätsel,
in einem davon (London) muss der Löser selbst rochieren.

## Die drei Dateien vom 21.12.2026

| Datei | Rätsel | Größe | Wertung (Median) | Kandidaten (eigene Seite) |
| --- | ---: | ---: | --- | ---: |
| `london.json` (Weiß) | 150 | 49 KB | 613–1967 (1285) | 10.367 |
| `caro-kann.json` (Schwarz) | 150 | 47 KB | 644–1977 (1334) | 18.078 |
| `leningrad-dutch.json` (Schwarz) | 150 | 47 KB | 605–1987 (1383) | 1.977, davon 69 Leningrad/Semi-Leningrad |

London und Caro-Kann haben in jeder Wertungsstufe 21–22 Rätsel und 38–39 verschiedene Motive. Beim Holländischen
sind die Stufen ungleicher (14–29), weil es weniger Kandidaten gibt. Warum es so wenige echte Leningrad-Rätsel gibt,
steht in `puzzle-tags.md`.

## Neue Eröffnungen

Das Verfahren hängt an keiner bestimmten Eröffnung. Für ein neues Paket, auch eines von Freunden:

1. Tags suchen: `node scripts/build-puzzles.mjs --list-tags <Name>` und nach der Regel in `puzzle-tags.md`
   (Vorschlag am Ende) als `puzzleTags` ins Paket schreiben.
2. `node scripts/build-puzzles.mjs <id>` und die Ausgabe ansehen (Anzahl je Wertungsstufe, Varianten, Warnungen).
3. Die Datei landet in `src/data/puzzles/<id>.json`; die App findet sie von selbst.

## Neu erzeugen

Neu erzeugen ist nur nötig, wenn sich `puzzleTags` oder die Linien eines Pakets ändern. Mit einer neueren
Datenbank ändert sich die Auswahl leicht (Beliebtheit und Versuche wandern). Der Lernstand in der App hängt an der
PuzzleId: Rätsel, die herausfallen, sind einfach nicht mehr da; neue kommen als ungelöst dazu.

## Tests

`npx vitest run tests/build-puzzles.test.mjs`: Lesen der CSV und der `.zst`-Datei, Prüfung mit chessops samt
Rochade, Grenzen, Vorrang und Verteilung, Tags aus Eröffnungsnamen, ein ganzer Lauf, dazu Prüfungen der echten
Dateien in `src/data/puzzles/` (jeder Zug legal, Seite stimmt, unter 60 KB, Matt-Rätsel enden im Matt).
`tests/fixtures/puzzles-sample.csv` enthält elf unveränderte Zeilen der echten Datenbank.
