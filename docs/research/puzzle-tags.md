# OpeningTags der Lichess-Rätseldatenbank für London, Caro-Kann und Leningrader Holländisch

Stand: Datenbank vom 1. Dezember 2026 (`lichess_db_puzzle.csv.zst`, 6.217.718 Rätsel), ausgezählt am 21.12.2026 mit
`node scripts/build-puzzles.mjs --list-tags <Text> --db <datei>`.

## Wie Lichess die Rätsel einordnet

- Spalte `OpeningTags`: entweder leer (80 % aller Rätsel) oder **genau zwei** Einträge: Familie und Variante,
  z. B. `Caro-Kann_Defense Caro-Kann_Defense_Advance_Variation`. Untervarianten (alles nach dem Komma im
  Eröffnungsnamen, z. B. „Leningrad Variation, Warsaw Variation“) gibt es **nicht** als Tag.
- Hat der Name keine Variante, heißt der zweite Eintrag `<Familie>_Other_variations`.
- Schreibweise: Name aus lichess-org/chess-openings, Leerzeichen → `_`, Apostroph, Komma und Akzente fallen weg
  (`Queen's Pawn Game` → `Queens_Pawn_Game`, `London System, with Bd3` → Familie `London_System_with_Bd3`).
  `tagsOfName()` in `scripts/build-puzzles.mjs` bildet das nach.
- Eingeordnet wird nach der tiefsten benannten Stellung der Partie (Stellungsvergleich, also auch nach
  Zugumstellung). Rätsel mit Tag stammen alle aus der Eröffnung oder dem frühen Mittelspiel (Zug 8 bis 18).
- Einige alte Rätsel tragen ältere Namen (`Caro-Kann_Defense_Advance`, `Dutch_Defense_Stonewall`); über den
  Familientag oder die heutigen Namen sind fast alle erfasst, die Reste sind Einzelfälle.

Spalten der Tabellen: alle Rätsel mit dem Tag · davon Löser Weiß / Löser Schwarz · davon in den Grenzen des
Auswahlprogramms (Wertung 600–2000, Beliebtheit ≥ 80, ≥ 100 Versuche) Löser Weiß / Schwarz.

## London-System (du spielst Weiß)

Es gibt **keine Familie**, die nur das London-System enthält: Lichess führt es unter drei Familien
(`Queens_Pawn_Game`, `Indian_Defense`, `London_System`). Die Familien `Queens_Pawn_Game` und `Indian_Defense`
enthalten auch Colle, Torre, Trompowsky usw. und gehören deshalb **nicht** in `puzzleTags`.

| Tag | alle | Weiß / Schwarz | in den Grenzen W / S |
| --- | ---: | ---: | ---: |
| `Queens_Pawn_Game_Accelerated_London_System` (1.d4 d5 2.Bf4) | 16.818 | 9.643 / 7.175 | 6.231 / 4.572 |
| `Queens_Pawn_Game_London_System` (1.d4 d5 2.Nf3 Nf6 3.Bf4 u. a.) | 6.321 | 3.836 / 2.485 | 2.541 / 1.648 |
| `Indian_Defense_London_System` (1.d4 Nf6 2.Nf3 e6 3.Bf4) | 1.823 | 1.154 / 669 | 666 / 400 |
| `London_System` (Familie: 1.d4 Nf6 2.Nf3 g6 3.Bf4, Poisoned Pawn) | 1.524 | 854 / 670 | 628 / 465 |
| ↳ `London_System_Other_variations` | 1.473 | 822 / 651 | 607 / 451 |
| ↳ `London_System_Poisoned_Pawn_Variation` | 51 | 32 / 19 | 21 / 14 |
| `Indian_Defense_Accelerated_London_System` (1.d4 Nf6 2.Bf4) | 689 | 441 / 248 | 277 / 175 |
| `London_System_with_Bd3` (Familie, = `…_Other_variations`) | 44 | 27 / 17 | 18 / 9 |
| `London_System_with_Be2` (Familie, = `…_Other_variations`) | 24 | 12 / 12 | 6 / 8 |
| nicht passend: `Grob_Opening_London_Defense` | 5 | 1 / 4 | 1 / 2 |

**Empfehlung `puzzleTags` für `london`** (10.367 Kandidaten mit Weiß als Löser):

```json
["London_System", "London_System_with_Bd3", "London_System_with_Be2", "Queens_Pawn_Game_London_System",
 "Queens_Pawn_Game_Accelerated_London_System", "Indian_Defense_London_System", "Indian_Defense_Accelerated_London_System"]
```

Nicht erfasst sind London-Aufbauten gegen 1...f5, 1...g6 oder 1...e6 ohne ...Nf6/...d5; Lichess benennt diese
nach der Antwort von Schwarz (z. B. `Dutch_Defense_Other_variations`), zusammen mit Nicht-London-Partien.

## Caro-Kann (du spielst Schwarz gegen 1.e4)

Die Familie `Caro-Kann_Defense` enthält genau die Caro-Kann-Partien (1.e4 c6) und deckt alle Varianten unten ab.

| Tag | alle | Weiß / Schwarz | in den Grenzen W / S |
| --- | ---: | ---: | ---: |
| `Caro-Kann_Defense` (Familie) | 71.451 | 43.916 / 27.535 | 26.342 / 18.078 |
| `Caro-Kann_Defense_Other_variations` (tiefste benannte Stellung heißt nur „Caro-Kann Defense“, z. B. 2.d4 d5 3.Nc3 mit unbenannter Fortsetzung) | 18.001 | 10.674 / 7.327 | 6.363 / 4.704 |
| `Caro-Kann_Defense_Advance_Variation` | 13.341 | 8.809 / 4.532 | 5.217 / 3.142 |
| `Caro-Kann_Defense_Exchange_Variation` | 7.782 | 4.458 / 3.324 | 2.666 / 2.030 |
| `Caro-Kann_Defense_Two_Knights_Attack` | 5.284 | 3.185 / 2.099 | 1.904 / 1.370 |
| `Caro-Kann_Defense_Classical_Variation` | 4.250 | 2.741 / 1.509 | 1.636 / 1.060 |
| `Caro-Kann_Defense_Panov_Attack` | 3.982 | 2.468 / 1.514 | 1.488 / 988 |
| `Caro-Kann_Defense_Maroczy_Variation` (3.f3) | 2.658 | 1.617 / 1.041 | 932 / 684 |
| `Caro-Kann_Defense_Hillbilly_Attack` (2.Bc4) | 2.650 | 1.358 / 1.292 | 834 / 859 |
| `Caro-Kann_Defense_Tartakower_Variation` | 2.319 | 1.225 / 1.094 | 712 / 697 |
| `Caro-Kann_Defense_Accelerated_Panov_Attack` (2.c4) | 2.300 | 1.355 / 945 | 834 / 615 |
| `Caro-Kann_Defense_Main_Line` | 1.607 | 1.084 / 523 | 658 / 348 |
| `Caro-Kann_Defense_Karpov_Variation` | 1.198 | 833 / 365 | 528 / 258 |
| `Caro-Kann_Defense_Breyer_Variation` (2.d3) | 1.075 | 572 / 503 | 374 / 343 |
| `Caro-Kann_Defense_Campomanes_Attack` | 554 | 382 / 172 | 218 / 133 |
| `Caro-Kann_Defense_Endgame_Offer` | 520 | 337 / 183 | 232 / 118 |
| `Caro-Kann_Defense_von_Hennig_Gambit` | 451 | 376 / 75 | 221 / 47 |
| `Caro-Kann_Defense_Rasa-Studier_Gambit` | 396 | 342 / 54 | 196 / 35 |
| `Caro-Kann_Defense_Alien_Gambit` | 382 | 358 / 24 | 276 / 15 |
| `Caro-Kann_Defense_Forgacs_Variation` | 339 | 183 / 156 | 117 / 114 |
| `Caro-Kann_Defense_Goldman_Variation` | 318 | 203 / 115 | 120 / 72 |
| `Caro-Kann_Defense_Euwe_Attack` | 302 | 162 / 140 | 94 / 90 |
| `Caro-Kann_Defense_Bronstein-Larsen_Variation` | 281 | 128 / 153 | 75 / 88 |
| `Caro-Kann_Defense_Alekhine_Gambit` | 250 | 204 / 46 | 124 / 33 |
| `Caro-Kann_Defense_Modern_Variation` | 229 | 151 / 78 | 88 / 50 |
| `Caro-Kann_Defense_Ulysses_Gambit` | 227 | 199 / 28 | 117 / 19 |
| `Caro-Kann_Defense_Apocalypse_Attack` | 220 | 156 / 64 | 101 / 45 |
| `Caro-Kann_Defense_Gurgenidze_System` | 182 | 116 / 66 | 70 / 47 |
| 18 weitere Caro-Kann-Tags mit je unter 60 Rätseln | | | |
| nicht passend: `English_Opening_Caro-Kann_Defensive_System` (1.c4 c6), `Ponziani_Opening_Caro_Gambit`, `Van_Geet_Opening_Caro-Kann_Variation` | | | |

**Empfehlung `puzzleTags` für `caro-kann`:** `["Caro-Kann_Defense"]` (18.078 Kandidaten mit Schwarz als Löser).
Die Familie enthält auch Varianten, die Schwarz selbst wählt (Karpov, Bronstein-Larsen, Tartakower, Gurgenidze …).
Sobald das Paket Varianten hat, bevorzugt `build-puzzles.mjs` automatisch die Varianten, in denen dessen Linien
enden; die anderen kommen nur zum Auffüllen dran. Eine engere Liste ist deshalb nicht nötig.

## Leningrader Holländisch (du spielst Schwarz gegen 1.d4)

Das Leningrader System selbst ist **selten getaggt**: Lichess nennt eine Partie nur dann „Leningrad Variation“,
wenn Weiß mit `g3`/`Bg2` fianchettiert (A81, A86–A89). Auf Vereinsniveau tut Weiß das selten (siehe unten).
Es gibt nur 167 Rätsel mit `Dutch_Defense_Leningrad_Variation` und 40 mit `…Semi-Leningrad_Variation`; in den
Grenzen mit Schwarz als Löser bleiben **69**. Untervarianten (Warsaw, Matulovic, Carlsbad, Basman) gibt es als
Tag nicht.

Was Gegner auf Vereinsniveau spielen (Lichess-Spielerdatenbank, Blitz und Schnellschach, Durchschnitt beider
Spieler 1200–1999, abgefragt am 21.12.2026):

| Stellung | Partien | Züge von Weiß |
| --- | ---: | --- |
| 1.d4 f5 | 17,6 Mio. | `c4` 34 %, `Bf4` 18 %, `Nf3` 15 %, `e3` 9 %, `Nc3` 9 %, `e4` 3,5 %, `Bg5` 3,4 %, `g3` 2 % |
| 1.d4 f5 2.c4 Nf6 | 4,5 Mio. | `Nc3` 71 %, `Nf3` 11 %, `e3` 6 %, `Bg5` 4 %, `g3` 3 % |
| 1.d4 f5 2.Nf3 Nf6 | 2,2 Mio. | `e3` 19 %, `Bf4` 19 %, `c4` 18 %, `Bg5` 14 %, `g3` 11 %, `Nc3` 10 % |

Die häufigsten Stellungen eines Leningrad-Spielers landen also in Tags, die Lichess nach dem Zug von Weiß
benennt: `Dutch_Defense_Other_variations` (2.Bf4, 2.Nf3, 2.e3), `…_Queens_Knight_Variation` (2.c4 Nf6 3.Nc3),
`…_Normal_Variation` (2.c4 Nf6 3.Nf3), `…_Raphael_Variation` (2.Nc3) usw. In diesen Tags steckt aber auch jede
andere holländische Aufstellung. Gezählt mit „schwarzer Bauer g6 oder Läufer g7, kein Bauer e6“ in der
Rätselstellung (Schwarz löst):

| Tag | Rätsel (Schwarz löst) | Leningrader Aufbau |
| --- | ---: | ---: |
| `Dutch_Defense_Leningrad_Variation` | 77 | 94 % |
| `Dutch_Defense_Semi-Leningrad_Variation` | 26 | 96 % |
| `Dutch_Defense_Staunton_Gambit` / `…_Accepted` | 128 / 55 | 34 % / 36 % |
| `Dutch_Defense_Hopton_Attack` | 146 | 33 % |
| `Dutch_Defense_Other_variations` | 1.378 | 22 % |
| `Dutch_Defense_Queens_Knight_Variation` | 719 | 21 % |
| `Dutch_Defense_Raphael_Variation` | 331 | 20 % |
| `Dutch_Defense_Normal_Variation` | 231 | 17 % |
| `Dutch_Defense_Fianchetto_Attack` | 69 | 17 % |
| `Dutch_Defense_Classical_Variation` | 274 | 3 % |
| `Dutch_Defense_Rubinstein_Variation` | 446 | 1 % |
| `Dutch_Defense_Stonewall_Variation` | 52 | 0 % |

Vollständige Liste der Dutch-Tags:

| Tag | alle | Weiß / Schwarz | in den Grenzen W / S |
| --- | ---: | ---: | ---: |
| `Dutch_Defense` (Familie) | 8.702 | 4.605 / 4.097 | 2.841 / 2.459 |
| `Dutch_Defense_Other_variations` | 2.765 | 1.387 / 1.378 | 866 / 818 |
| `Dutch_Defense_Queens_Knight_Variation` | 1.337 | 618 / 719 | 393 / 423 |
| `Dutch_Defense_Raphael_Variation` | 809 | 478 / 331 | 282 / 192 |
| `Dutch_Defense_Rubinstein_Variation` (2.c4 e6 3.Nc3) | 750 | 304 / 446 | 170 / 253 |
| `Dutch_Defense_Classical_Variation` | 557 | 283 / 274 | 170 / 165 |
| `Dutch_Defense_Hopton_Attack` (2.Bg5) | 548 | 402 / 146 | 256 / 93 |
| `Dutch_Defense_Normal_Variation` | 418 | 187 / 231 | 121 / 142 |
| `Dutch_Defense_Staunton_Gambit` (2.e4) | 378 | 250 / 128 | 141 / 85 |
| `Dutch_Defense_Staunton_Gambit_Accepted` | 227 | 172 / 55 | 106 / 36 |
| `Dutch_Defense_Leningrad_Variation` | 167 | 90 / 77 | 61 / 53 |
| `Dutch_Defense_Krejcik_Gambit` (2.g4) | 121 | 85 / 36 | 60 / 22 |
| `Dutch_Defense_Fianchetto_Attack` (2.g3) | 106 | 37 / 69 | 24 / 48 |
| `Dutch_Defense_Blackmars_Second_Gambit` | 105 | 81 / 24 | 44 / 15 |
| `Dutch_Defense_Stonewall_Variation` | 88 | 36 / 52 | 21 / 35 |
| `Dutch_Defense_Janzen-Korchnoi_Gambit` | 49 | 29 / 20 | 22 / 9 |
| `Dutch_Defense_Korchnoi_Attack` (2.h3) | 41 | 27 / 14 | 16 / 7 |
| `Dutch_Defense_Bellon_Gambit` | 41 | 28 / 13 | 16 / 7 |
| `Dutch_Defense_Manhattan_Gambit` | 40 | 31 / 9 | 23 / 9 |
| `Dutch_Defense_Semi-Leningrad_Variation` | 40 | 14 / 26 | 9 / 16 |
| `Dutch_Defense_Nimzo-Dutch_Variation` | 28 | 9 / 19 | 7 / 13 |
| `Dutch_Defense_Alapin_Variation` (2.Qd3) | 27 | 20 / 7 | 13 / 2 |
| `Dutch_Defense_Fianchetto_Variation` (2.c4 Nf6 3.g3) | 20 | 10 / 10 | 6 / 7 |
| weitere mit unter 11 Rätseln: Blackburne, Krause, Kingfisher, Alekhine, Spielmann, Hevendehl, Senechaud, Omega-Isis, Stonewall (alt), Hort-Antoshin | | | |
| nicht passend (1.d4 kommt nicht vor): `Bird_Opening_Dutch_Variation`, `Zukertort_Opening_Dutch_Variation`, `English_Opening_Anglo-Dutch_Defense`, `Nimzo-Larsen_Attack_Dutch_Variation`, `Hungarian_Opening_Dutch_Defense`, `Polish_Opening_Dutch_Defense`, `English_Opening_Anglo-Dutch_Variation`, `Sicilian_Defense_Double-Dutch_Gambit` | | | |

**Empfehlung `puzzleTags` für `leningrad-dutch`:** das Leningrader System selbst und alle Tags, die durch die
**Zugwahl von Weiß** entstehen; **nicht** die Tags, in denen Schwarz anders aufbaut (Classical, Stonewall,
Rubinstein, Nimzo-Dutch, Bellon, Krause, Blackburne, Alekhine, Hort-Antoshin, Kingfisher, Hevendehl, Senechaud,
Omega-Isis):

```json
["Dutch_Defense_Leningrad_Variation", "Dutch_Defense_Semi-Leningrad_Variation", "Dutch_Defense_Other_variations",
 "Dutch_Defense_Normal_Variation", "Dutch_Defense_Queens_Knight_Variation", "Dutch_Defense_Fianchetto_Attack",
 "Dutch_Defense_Fianchetto_Variation", "Dutch_Defense_Raphael_Variation", "Dutch_Defense_Hopton_Attack",
 "Dutch_Defense_Staunton_Gambit", "Dutch_Defense_Staunton_Gambit_Accepted", "Dutch_Defense_Blackmars_Second_Gambit",
 "Dutch_Defense_Krejcik_Gambit", "Dutch_Defense_Korchnoi_Attack", "Dutch_Defense_Janzen-Korchnoi_Gambit",
 "Dutch_Defense_Manhattan_Gambit", "Dutch_Defense_Alapin_Variation", "Dutch_Defense_Spielmann_Gambit"]
```

Damit die 69 echten Leningrad-Rätsel alle drankommen, ist die erzeugte Datei mit
`--prefer Dutch_Defense_Leningrad_Variation,Dutch_Defense_Semi-Leningrad_Variation` gebaut. Steht das Paket mit
Varianten bereit, übernimmt die automatische Bevorzugung (Varianten, in denen die Linien enden) diese Rolle.
Die übrigen Plätze füllen Rätsel aus den häufigen weißen Abweichungen; dort hat nur etwa jedes vierte bis
fünfte Rätsel den Leningrader Aufbau, es sind aber die Stellungen, die nach Weiß' 2. Zug tatsächlich entstehen.
Wer nur Leningrader Strukturen will, kommt mit den Tags allein nicht weiter: Dazu müsste das Programm die
Rätselstellung prüfen (ein Versuch über Ähnlichkeit der Bauernstruktur hat Stonewall und Leningrad nicht
zuverlässig getrennt und ist deshalb nicht eingebaut).

## VORSCHLAG: neue Regel für `puzzleTags` in docs/wissenspaket.md

> **Nur ein Vorschlag, nicht übernommen.** `docs/wissenspaket.md` ist unverändert; der Haupt-Agent übernimmt den
> Text selbst.

**Warum:** Dort steht heute „Die Familie (z. B. `Caro-Kann_Defense`) zuerst.“ Das passt für Caro-Kann. Beim
London-System gibt es aber keine Familie, die nur London enthält (`Queens_Pawn_Game` und `Indian_Defense` enthalten
auch Colle, Torre, Trompowsky …). Beim Holländischen umfasst die Familie `Dutch_Defense` auch Stonewall, Classical
und Rubinstein, also Aufbauten, die ein Leningrad-Spieler nie hat. „Familie zuerst“ würde dort falsche Rätsel
bringen. Außerdem spielt die Reihenfolge in der Liste keine Rolle: Ein Rätsel passt, sobald einer seiner zwei Tags
in der Liste steht, und was zuerst drankommt, bestimmt das Programm aus den Linien des Pakets.

**Ersetzt** den Absatz „**Rätsel** (`puzzleTags`): …“ unter „Regeln für den Inhalt“:

```markdown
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
```

**Dazu passend** in „So arbeitest du ein neues Paket aus“, Schritt 5:

```markdown
5. **Rätsel erzeugen:** `node scripts/build-puzzles.mjs <id>` (nutzt `puzzleTags` und `side`; braucht die
   Rätseldatenbank in `.cache/lichess_db_puzzle.csv.zst`, siehe `docs/research/puzzles.md`). In der Ausgabe auf
   Warnungen achten: Tags ohne Rätsel, weniger als 150 Rätsel.
```
