# Gestaltung: „Pergament und Holz“

Der Eröffnungstrainer soll sich anfühlen wie ein gutes Schachbuch auf dem Holztisch: warm, ruhig, freundlich.
Lernen wird belohnt mit einem wachsenden, leuchtenden Baum, Medaillen und einer Tagesrunde.
Diese Datei beschreibt Farben, Schrift, Formen und alle Bausteine. Alles steht in `src/styles.css`.

**Vorschau:** Im Entwicklungsserver `/design.html` öffnen (z. B. `npx vite --port 5181`, dann
`http://localhost:5181/design.html`). Sie zeigt jeden Baustein in jedem Zustand, schaltet zwischen Hell und Dunkel
und berechnet die Kontraste live. `?theme=dark` und `?toast=1` in der Adresse sind für Screenshots gedacht.
Die Vorschau gehört nicht zur App: `vite build` baut nur `index.html`.

## Grundsätze

- **Warm statt kühl.** Pergament (`--bg`), cremeweiße Karten (`--surface`), Terrakotta als Akzent, Blattgrün für
  Wachstum und Erfolg. Im dunklen Schema Espresso und dunkles Holz, nie Blauschwarz.
- **Eine Hauptaktion je Bereich.** Genau ein `button.primary` (Terrakotta), alles andere normal oder `ghost`.
- **Weich und greifbar.** Große Rundungen, weiche Schatten, Knöpfe mit kleiner Kante, die sich beim Darüberfahren
  heben und beim Klicken eindrücken.
- **Belohnung sichtbar machen.** Gold, Leuchten und Blüten nur für echte Erfolge: Medaillen, gesammelte Fallen,
  Aufstieg einer Variante. Sonst sparsam.
- **Barrierefrei.** Text mindestens 4,5 : 1, große Schrift und Ränder von Bedienelementen 3 : 1. Fokusring immer
  sichtbar. Bewegung entfällt bei `prefers-reduced-motion`. Kein Zustand nur über Farbe (Häkchen, Text, Form dazu).
  Ab 375 px Breite ohne waagerechtes Scrollen.

### Bitte so

- Farben nur über Variablen (`var(--leaf)`), nie Hex-Werte in Komponenten. Andere Agenten nutzen Variablen mit
  Rückfallwert: `var(--leaf, #5c9e3f)`.
- Zurückgenommenen Text mit `.muted` bzw. `var(--muted)`, nie mit `opacity` (sonst sinkt der Kontrast unter AA).
- Text auf Flächen nur in den geprüften Paaren (Tabelle unten). Für grünen Text `--good`, nicht `--leaf`.
- Neue Karten-Bausteine bekommen `background: var(--surface); border: 1px solid var(--line);
  border-radius: var(--radius-lg); box-shadow: var(--shadow-1)`.
- JavaScript-Animationen (z. B. der wachsende Baum) prüfen `matchMedia('(prefers-reduced-motion: reduce)')`.
  CSS-Animationen und Übergänge schaltet `styles.css` dort selbst ab.

### Bitte nicht

- Kein Text direkt auf `--leaf`, `--glow`, `--gold`, `--bloom`: Diese Farben sind für Flächen, Linien und
  Zeichnungen gedacht, nicht für Schrift oder Schrifthintergründe.
- `--leaf-deep` ist eine Zeichenfarbe (Schattenseite der Blätter). Im dunklen Schema ist sie dunkel; Text in Grün
  immer mit `--good`.
- Keine zweite Primärfarbe, keine kalten Blau- oder Grautöne für Flächen. Blau gibt es nur bei Ergebnisbalken
  (`--win`), Gegnerpfeilen und Frostschutz (`--frost`).
- Keine Schrift von fremden Servern. Beide Schriften liegen im Paket (siehe unten).

## Farben

Hell ist der Standard. Dunkel greift bei `data-theme="dark"` oder bei `data-theme` fehlend und dunklem System.

| Variable | Hell | Dunkel | Wofür |
| --- | --- | --- | --- |
| `--bg` | `#f7f0e3` | `#1d1611` | Seitenhintergrund (Pergament / Espresso) |
| `--surface` | `#fffbf3` | `#2a2019` | Karten, Tabellen, Eingaben |
| `--sunken` | `#f0e6d3` | `#362a21` | Vertiefte Flächen: Segmentschalter, Balkenspur, neutrale Hinweise |
| `--raised` | `#fffbf3` | `#47382b` | Gewähltes Segment (im Dunkeln heller als die Spur) |
| `--ink` | `#2b2118` | `#f5ebdc` | Text |
| `--muted` | `#6b5a48` | `#c4b199` | Zweitrangiger Text |
| `--line` | `#e6d8c1` | `#45362a` | Trennlinien, Kartenränder |
| `--line-strong` | `#9c8462` | `#8e7860` | Ränder von Eingaben und Chips (3 : 1) |
| `--edge` | `#e3d2b6` | `#130d09` | Untere Kante normaler Knöpfe |
| `--accent` | `#a8471d` | `#f0a05a` | Terrakotta: Primärknopf, Links, Fokusring, Zähler |
| `--accent-top` | `#b24f20` | `#f6b578` | Oberer Ton im Verlauf des Primärknopfs |
| `--accent-edge` | `#7a3112` | `#a8642a` | Kante und Rand des Primärknopfs |
| `--accent-ink` | `#ffffff` | `#2a1608` | Text auf `--accent` |
| `--accent-soft` | `#fbe3d2` | `#4b2f1d` | Gewählt, aktiv, Statuszeile |
| `--good` / `--good-soft` | `#2f6f3a` / `#e2efd5` | `#9bd17f` / `#263a1f` | Richtig, gut, gelernt |
| `--warn` / `--warn-soft` | `#8a5300` / `#fbebc8` | `#f3c46b` / `#403017` | Ungenauigkeit, Hinweis |
| `--bad` / `--bad-soft` | `#a3242d` / `#f9dfdc` | `#f59a8f` / `#4a2420` | Fehler, Löschen |
| `--win` `--draw` `--loss` | `#3b82c4` `#c8bba5` `#d4553f` | `#5a9ee0` `#7d7062` `#e86a5e` | Ergebnisbalken |
| `--book-w` `--book-d` `--book-b` | `#ffffff` `#a89a86` `#2b2118` | `#f2e8da` `#8a7b6a` `#0e0a07` | Meisterpartien, Bewertungsbalken |
| `--sq-light` / `--sq-dark` | `#f0d9b5` / `#b58863` | `#dcc39d` / `#a0744f` | Brettfelder (Holz) |
| `--board-frame` | `#8a5f3c` | `#5a3e28` | Holzrahmen ums Brett |

### Garten und Belohnung

| Variable | Hell | Dunkel | Wofür |
| --- | --- | --- | --- |
| `--bark` | `#7a5232` | `#c49a6c` | Stamm und Äste |
| `--leaf` | `#5c9e3f` | `#7cc35a` | Blätter, Fortschritt, Wachstum |
| `--leaf-deep` | `#2f6f3a` | `#4e9a3a` | Schattenseite der Blätter, Verlaufsanfang |
| `--leaf-soft` | `#e2efd5` | `#263a1f` | Heller Blatthintergrund, Hero |
| `--bloom` | `#e07a9a` | `#f29ab4` | Blüten (z. B. an Gold-Ästen), Funken |
| `--glow` | `#ffcf5c` | `#ffd772` | Leuchten, Sonne, Glanz |
| `--wilt` | `#a8916a` | `#8c7a5a` | Welke Äste mit fälligen Wiederholungen |
| `--sky` | `#e8f0e1` | `#241d28` | Hintergrund hinter dem Baum (Morgen / Abenddämmerung) |
| `--frost` / `--frost-soft` | `#2f6f9f` / `#e1eef7` | `#8cc4ec` / `#1d2f3d` | Frostschutz der Tagesserie |
| `--gold` `--silver` `--bronze` | `#d4a017` `#a7adb4` `#b87333` | `#e6b93a` `#c3cad1` `#cd8a4f` | Medaillen |

Hilfswerte: `--tint` (20 % / 9 %) und `--tint-strong` (34 % / 15 %) steuern, wie stark `--glow` in Hero,
Tagesrunde, Serie und Aufstiegsmeldung eingemischt wird; `--deco` (1 / 0,45) dämpft Deko-Leuchten im Dunkeln.

### Kontrast (WCAG 2.1, gemessen)

| Paar | Hell | Dunkel |
| --- | --- | --- |
| `--ink` auf `--bg` / `--surface` / `--sunken` | 13,9 / 15,3 / 12,7 | 15,2 / 13,5 / 11,8 |
| `--muted` auf `--bg` / `--surface` / `--sunken` | 5,8 / 6,4 / 5,3 | 8,6 / 7,7 / 6,7 |
| `--accent` auf `--bg` / `--surface` (Links) | 5,2 / 5,7 | 8,4 / 7,5 |
| `--accent` auf `--accent-soft` | 4,75 | 5,7 |
| `--accent-ink` auf `--accent` / `--accent-top` (Primärknopf) | 5,9 / 5,2 | 8,1 / 9,7 |
| `--ink` auf `--accent-soft` | 12,8 | 10,3 |
| `--good` auf `--bg` / `--good-soft` | 5,4 / 5,1 | 10,1 / 6,9 |
| `--warn` auf `--warn-soft` | 5,4 | 7,8 |
| `--bad` auf `--bad-soft` / `--surface` | 5,8 / 7,1 | 6,3 / 7,5 |
| `--ink` auf `--frost-soft` | 13,3 | 11,7 |
| `--line-strong` auf `--surface` (Ränder, 3 : 1) | 3,45 | 3,8 |
| Fokusring `--accent` auf `--bg` (3 : 1) | 5,2 | 8,4 |

Zusätzlich prüft ein Skript jede sichtbare Textstelle der Vorschau und der App gegen ihren echten Hintergrund
(auch Verläufe, jeweils der ungünstigste Ton): keine Stelle unter AA.

## Schrift

- **Text:** Nunito (variabel, Gewicht 200 bis 1000): rund, freundlich, gut lesbar. `--font-body`.
- **Überschriften und große Zahlen:** Fraunces mit der Achse „SOFT“ auf 100: eine weiche Buchschrift mit
  abgerundeten Serifen. `--font-display`, immer mit `font-variation-settings: 'SOFT' 100` (die Klasse `.display`
  setzt beides). Für `h1`, `h2`, Namen auf Karten, Zahlen in `.stat`, `.tiles`, `.streak`.
- **Züge:** `.mv` bzw. `--font-moves`: Nunito für Buchstaben und Ziffern, Figuren (♘ ♗ …) aus Segoe UI Symbol
  bzw. Noto Sans Symbols 2, damit sie als Text und nicht als Emoji erscheinen.
- Beide Schriften kommen aus npm (`@fontsource-variable/nunito`, `@fontsource-variable/fraunces`, Lizenz SIL OFL 1.1)
  und werden mit der App ausgeliefert. Es geht keine Anfrage an fremde Server. Geladen wird nur die Teilmenge, die
  eine Seite braucht (für Deutsch „latin“: Nunito 39 KB, Fraunces 62 KB).
- Größen: `h1` 1,75 bis 2,15 rem (flüssig), `h2` 1,4 rem, `h3` 1,05 rem fett, Text 16 px mit Zeilenhöhe 1,55.

## Formen, Schatten, Bewegung

- Rundungen: `--radius-sm` 8 px (Zugliste), `--radius` 12 px (Knöpfe, Eingaben, Hinweise), `--radius-lg` 20 px
  (Karten, Hero, Tabellenrahmen). Chips, Marken und Medaillen sind Pillen.
- Schatten: `--shadow-1` für ruhende Karten, `--shadow-2` beim Darüberfahren und für hervorgehobene Bereiche.
  Beide warm getönt (braun statt grau), im Dunkeln schwarz.
- Bewegung: Karten heben sich beim Darüberfahren um 2 px, Knöpfe um 1 px und drücken sich beim Klicken ein.
  Die Flamme flackert leicht, die Aufstiegsmeldung springt herein und glänzt einmal. Bei
  `prefers-reduced-motion: reduce` entfallen alle Animationen, Übergänge und Verschiebungen.

## Brett

- Felder in Holz: `--sq-light` / `--sq-dark` (die bewährten Lichess-Holztöne; im Dunkeln etwas gedämpft).
- Andere Brettfarben (Nussbaum, Wald, Meer, Stein, Flieder) stehen in `src/ui/look.ts`. Sie setzen `--b-light`, `--b-dark` und
  `--b-frame` auf der Seite, dazu bei Bedarf `--sq-last` (letzter Zug) und `--arrows` (Deckkraft der Pfeile). Der Kontrast
  der Felder ist überall mindestens so hoch wie beim Holz (geprüft in `tests/look.test.ts`).
- Figurensätze: je ein Ordner in `src/assets/pieces` mit zwölf SVG-Dateien und `index.ts`. Ein neuer Satz braucht dazu
  einen Eintrag in `PIECE_SETS`, den Typ `PieceSetId` und eine Zeile in `public/figuren-lizenzen.txt`. Nur Sätze mit
  offener Lizenz aufnehmen, nichts mit „NC“ (nicht kommerziell): Das verträgt sich nicht mit der GPL dieser App.
- Ein Holzrahmen (`--board-frame`) und ein weicher Schatten umgeben das Brett; kleine Bretter in Karten haben einen
  schmaleren Rahmen.
- Letzter Zug: Gelbgrün (`rgb(155 199 0 / .41)`), gewählte Figur und Zielpunkte: dunkles Grün, Schach: roter Schein.
- Pfeile sind etwas kräftiger (Deckkraft 0,72). Rot (dein Zug) und Blau (Gegnerzüge) sind in `styles.css` auf
  `#c0331f` und `#1f5fa8` umgefärbt, weil die Vorgaben der Bibliothek auf Holz zu dunkel sind. Grün bleibt.
  Die Umfärbung hängt an den Farbwerten, die chessground in die SVG schreibt; ändert die Bibliothek sie, fallen die
  Pfeile einfach auf ihre eigenen Farben zurück.

## Bausteine

Jeder Baustein ist in `/design.html` zu sehen. Klassen in Klammern sind optionale Hilfsklassen.

### Knöpfe

```html
<button class="primary">Partien laden</button>
<button class="primary big">Runde starten</button>
<button>Später</button>
<button class="ghost">Partie ansehen</button>
<button class="danger">Alle Daten löschen</button>
<button class="link">Alle 24 zeigen</button>
<a class="button primary" href="#/tagesrunde">Üben</a>
```

- `button.primary`: Terrakotta-Verlauf mit dunkler Kante; einmal je Bereich.
- `button.big`: größer und runder (16 px) für die eine Hauptaktion einer Seite.
- `button.ghost`: ohne Rahmen, Text in Akzentfarbe; Nebenaktionen in Karten und Meldungen.
- `aria-pressed="true"` und `aria-expanded="true"` färben jeden Knopf in `--accent-soft` mit Akzentrand.
- Gesperrt: halb durchsichtig, ohne Schatten.

### Eingaben, Umschalter, Chips

```html
<input id="u" placeholder="z. B. MaxMuster" />
<input class="search" type="search" placeholder="Name, ECO-Code oder Züge" aria-label="Eröffnung suchen" />
<select aria-label="Zeitraum">…</select>
<div class="seg" role="group" aria-label="Farbe">
  <button aria-pressed="true">Weiß</button><button aria-pressed="false">Schwarz</button>
</div>
<div class="chips" role="group" aria-label="Filter">
  <button class="chip on" aria-pressed="true">Fällig</button>
  <button class="chip" aria-pressed="false">Fallen</button>
</div>
```

- `.chip.on` (oder `aria-pressed="true"`) zeigt ein Häkchen, also nicht nur Farbe. Immer `aria-pressed` mitsetzen.
- `.search` hat eine Lupe links.

### Kopfbereich `.hero`

```html
<section class="hero">
  <div>
    <h1>Schön, dass du da bist</h1>
    <p>Heute warten 12 Stellungen aus deinem Repertoire.</p>
  </div>
  <a class="button primary big" href="#/tagesrunde">Üben</a> <!-- optional -->
</section>
```

Grün-goldener Verlauf mit Leuchten oben rechts und einem Keimling als Deko. Statt `h1` geht auch `h2`.
Auf schmalen Bildschirmen wird der Knopf volle Breite.

### Tagesrunde `.daily` und Serie `.streak`

```html
<section class="daily">
  <div class="daily-head">
    <div>
      <h2>Deine Tagesrunde</h2>
      <p>12 Stellungen · etwa 6 Minuten</p>
    </div>
    <span class="streak"><span class="flame" aria-hidden="true"></span><b>7</b> Tage in Folge</span>
  </div>
  <div class="progress" role="progressbar" aria-label="Tagesrunde" aria-valuemin="0" aria-valuemax="100" aria-valuenow="40">
    <span style="width: 40%"></span>
  </div>
  <button class="primary big">Runde starten</button>
</section>
```

- `.daily`: Sonnenaufgang aus Bernstein und Pfirsich mit Sonne oben rechts, größerer Schatten. Der große Knopf hat
  mindestens 15 rem, auf dem Handy volle Breite.
- `.streak`: Pille mit Flamme und großer Zahl. Ein **leeres** `span.flame` zeichnet eine flackernde Flamme; ein
  Emoji darin geht auch.
- `.streak.frozen`: Frostschutz aktiv, Eisblau mit blauer Flamme und Schneeflocke. Den Zustand zusätzlich in Worten
  nennen („Frostschutz aktiv“).
- `.streak.cold`: noch keine Serie, graue Flamme.

### Fortschritt `.progress`

Zwei Formen, die sich nicht stören:

```html
<!-- neu: Balken mit innerem span -->
<div class="progress" role="progressbar" aria-label="Caro-Kann" aria-valuemin="0" aria-valuemax="100" aria-valuenow="35">
  <span style="width: 35%"></span>
</div>
<!-- bisher: Beschriftung und progress-Element (Progress in ui/bits.tsx) -->
<div class="progress"><div class="progress-label">Monat 3 von 12</div><progress value="3" max="12"></progress></div>
```

Varianten für den neuen Balken: `.progress.thick`, `.progress.accent` (Terrakotta), `.progress.gold`
(nächste Medaille), `.progress.wilt` (welk). `<progress>` ohne Wert zeigt laufende Streifen.

### Wissenspakete `.pack-grid` und `.pack-card`

```html
<ul class="pack-grid">
  <li>
    <a class="pack-card" href="#/paket/london">        <!-- oder button mit aria-pressed in einer Auswahl -->
      <span class="pack-card-head">
        <span class="side white">Weiß</span>
        <span class="badge curated">ausgearbeitet</span>
      </span>
      <h3>Londoner System</h3>
      <span class="mv">1. d4 d5 2. ♗f4</span>
      <span class="progress" role="progressbar" aria-label="64 % gelernt" aria-valuenow="64"><span style="width: 64%"></span></span>
      <span class="medals"><span class="medal gold">Gold</span><span class="medal silver">Silber</span></span>
    </a>
  </li>
</ul>
```

- `.pack-card` kann `a`, `button`, `label` oder `article` sein; als Link oder Knopf hebt sie sich beim Darüberfahren.
- `.pack-card.selected` (oder `aria-pressed`/`aria-checked="true"`, oder ein angehaktes `input` darin): Akzentrahmen
  und Häkchen oben rechts.
- `.side` mit `.white` oder `.black` zeigt einen Kreis in der Figurenfarbe; ohne Zusatz halb und halb.
- `.badge.curated`: grüne Marke mit Blatt für ausgearbeitete Pakete.

### Medaillen `.medal`

```html
<span class="medal none">Knospe</span>
<span class="medal bronze">Bronze</span>
<span class="medal silver">Silber</span>
<span class="medal gold">Gold</span>
<span class="medal gold lg">Gold</span>                     <!-- groß -->
<span class="medal silver" role="img" aria-label="Silber"></span> <!-- nur die Münze -->
```

Runde Münze mit Glanzlicht und getönter Pille. Immer mit Text oder `aria-label`.

### Kennzahlen `.stat-row` und `.stat`

```html
<div class="stat-row">
  <div class="stat"><b>42</b><span>Varianten gelernt</span></div>
  <div class="stat good"><b>87 %</b><span>auf Anhieb richtig</span></div>
  <div class="stat accent"><b>12</b><span>heute fällig</span></div>
</div>
```

Große Zahl in Fraunces, Beschriftung gedämpft. Die bisherige Leiste `.tiles` sieht passend aus.

### Partie-Echo `.echo` und `.echo-item`

```html
<ul class="echo">
  <li class="echo-item good new">
    <b>Caro-Kann sitzt <span class="tag new">Neu</span></b>
    <p>Gestern hast du die Vorstoßvariante bis Zug 9 genau nach Plan gespielt.</p>
    <small>vor 2 Stunden · Blitz</small>
  </li>
  <li class="echo-item warn">
    <b>Hier bist du abgewichen</b>
    <p>Nach <span class="mv">1. d4 f5 2. c4</span> hast du e6 gespielt.</p>
    <small>gestern</small>
    <div class="actions"><button class="primary">Stellung üben</button><button class="ghost">Partie ansehen</button></div>
  </li>
</ul>
```

Rundes Zeichen links: Sprechblase (neutral), Häkchen (`.good`), Ausrufezeichen (`.warn`). `.new` färbt die Karte
leicht und setzt einen Akzentstreifen links; zusätzlich `<span class="tag new">Neu</span>` für Screenreader und
Farbenblinde.

In der App trägt jede Karte zuerst das Ergebnis als Schild: „Im Repertoire“ (`.tag.ok`), „Du bist abgewichen“
(`.tag.inaccuracy`) oder „Neuer Gegnerzug“ (`.tag.fresh`). Was sie bedeuten, erklärt das Fragezeichen neben der
Überschrift. „Neu“ steht nur, bis die Karte einmal im Bild war und die Seite neu geöffnet wird.

### Einstellungen des Partie-Echos `.echo-options` (src/ui/EchoOptions.tsx)

Auf der Startseite unter der Überschrift und auf der Seite Daten: `.chips` für die Bedenkzeiten (mehrere möglich,
`aria-pressed`) und `.switch` für die automatische Aufnahme. Darunter steht während der Arbeit ein `<Progress>`, danach
die Zahl der neuen Äste. Die Liste `.own-branches` auf der Seite einer Eröffnung zeigt je Ast Name und Zugfolge mit
„Ansehen“ und „Entfernen“; Entfernen fragt vorher nach.

### Fragezeichen `.help` (src/ui/Help.tsx)

`<Help about="Partie-Echo">…</Help>` neben einer Überschrift, beide in `.with-help`. Der Text erscheint beim
Darüberfahren, mit der Tab-Taste und beim Antippen; Anklicken hält ihn offen, Escape oder ein Klick daneben schließt
ihn. Erklärungen zu Übungen stehen gesammelt in src/ui/ModeInfo.tsx (`<ModeHelp id="quiz" />`). Keine aufklappbaren
Kästen und keine Hinweisbanner für Erklärungen.

### Antworten auf Gegnerzüge `.replies` (src/ui/Replies.tsx)

`usePlan(variante, stellung)` liefert Pfeile für das Brett, `<PlanList v={…} />` die Liste dazu. Je Antwort eine Farbe:

| Nr. | Farbe | Wert |
| --- | --- | --- |
| 1 | Blau | `#1722a3` |
| 2 | Orange | `#fd5b0b` |
| 3 | Pink | `#ca44c3` |
| 4 | Petrol | `#116c63` |
| Aufbau | Braun | `#453a30` |

Die Werte sind so gewählt, dass sie sich auch bei Farbsehschwäche und auf allen sechs Brettern unterscheiden. Sie
stehen zweimal: als `TONE_COLORS` in Board.tsx und als `--tone` in styles.css. Dünner Pfeil = Gegnerzug, dicker
Pfeil = deine Antwort. Die Pfeile sind zu 60 % deckend; die Nummer steht durchscheinend in der Pfeilspitze (auf dem
Handy nur in den dicken Pfeilen) und in der Liste.

### Fallensammlung `.trap-card`

```html
<ul class="trap-grid">
  <li><article class="trap-card collected"><h3>Die Fischfalle</h3><p class="mv">1. e4 c6 …</p><p>…</p></article></li>
  <li><article class="trap-card"><h3>Elefantenfalle</h3>…</article></li>
  <li><article class="trap-card locked" aria-label="Gesperrte Falle"><h3>Noch verborgen</h3><p>Wird frei, wenn …</p></article></li>
</ul>
```

Sammelkarte mit Band oben. `.collected`: goldenes Band, goldener Schein, Stern. `.locked`: gestreift, gestrichelter
Rand, Schloss, gedämpfter Text (Kontrast bleibt über 4,5). `.trap-grid` ist dasselbe Raster wie `.pack-grid`.

### Eröffnungswahl `.picker`, `.picker-side`, `.picker-bar`, `.option-card`

```html
<div class="picker">
  <div class="picker-sides">
    <section class="picker-side white" aria-label="Mit Weiß">
      <header>
        <span class="cg-wrap side-king" aria-hidden="true"><piece class="king white"></piece></span>
        <div><h2>Mit Weiß</h2><p class="muted">Du machst den ersten Zug.</p></div>
        <span class="side-count some">1 gewählt</span>
      </header>
      <div class="seg" role="group" aria-label="Mit Weiß: Rubrik">
        <button aria-pressed="false">1.e4 <span class="seg-tip">Tipp</span></button>
        <button aria-pressed="true">1.d4 <span class="seg-n" aria-label="1 gewählt">1</span></button>
      </div>
      <div class="pack-grid">
        <button class="option-card selected" aria-pressed="true"><b>London-System</b>…</button>
        <button class="option-card" aria-pressed="false"><b>Damengambit</b>…</button>
      </div>
    </section>
    <section class="picker-side black" aria-label="Mit Schwarz">…</section>
  </div>
  <div class="picker-bar some">
    <div class="note warn" role="status">…</div>
    <div class="row between"><ul class="picker-chosen">…</ul><div class="row end"><button class="primary big">Mit 1 Eröffnung loslegen</button></div></div>
  </div>
</div>
```

Zwei Felder nebeneinander, unter 900 px untereinander. `.picker-side.white` nutzt immer die hellen, `.picker-side.black`
immer die dunklen Farbvariablen, egal welches Farbschema eingestellt ist: So bleibt klar, welche Farbe man spielt. In der
Rubrik zeigt `.seg-n` die Zahl der gewählten Eröffnungen, `.seg-tip` einen Vorschlag. `.option-card` ist eine Wahlkachel;
gewählt mit `.selected` und `aria-pressed`. `.picker-bar` zeigt die Auswahl und klebt mit `.some` am unteren Rand.

### Schalter `.switch`

`<button class="switch" role="switch" aria-checked="true">In der Tagesrunde</button>` auf den Karten im Repertoire.
Ausgeschaltete Eröffnungen bekommen `.pack-card.paused` (blasser Baum) und das Schild `.badge.pause`.

### Aufstieg `.celebrate`

```html
<div class="celebrate" role="status">                 <!-- im Seitenfluss -->
  <span class="medal gold">Gold</span>
  <div><b>Londoner System: Hauptvariante</b><span>ist jetzt Gold. Dein Ast leuchtet!</span></div>
  <button class="ghost">Schließen</button>
</div>
<div class="celebrate toast" role="status">…</div>  <!-- als Meldung unten in der Mitte, fest -->
```

Gold-grüner Verlauf, Funken, ein Glanz läuft einmal durch. `.toast` heftet die Meldung unten mittig an.

### Leerer Zustand `.empty`

```html
<p class="empty">Im Moment gibt es hier nichts zu üben. <a href="#/analyse">Zurück: Analyse</a></p>
<div class="empty">
  <h3>Dein Baum ist noch ein Samen</h3>
  <p class="muted">Wähle eine Eröffnung, dann wächst hier der erste Ast.</p>
  <button class="primary">Eröffnung wählen</button>
</div>
```

Gestrichelte Karte, mittig, mit Keimling.

### Bestehende Bausteine

Alle bisherigen Klassen funktionieren unverändert und sehen jetzt passend aus: `nav.top` (Pillen statt Unterstrich,
Logo), `.page-head`, `.note` (mit farbiger Kante links), `.status`, `.tag` (Pillen; neu `.tag.new`, `.tag.danger`),
`.badge`, `.verdict`, `table` und `.scroll` (Tabellen in einer gerundeten Karte), `table.moves`/`table.opts`,
`.seg`, `.mcard`, `.mrow`, `.tiles`, `.lines`, `.courselines`, `.tilesgrid`, `.panel`, `.movelist`, `.study*`,
`.evalbar`, `.rbar`, `.legend`, `.welcome` (mit Logo), `.import`, `.guide`, `.wiki`, `.search`.

## Vorschläge für Markup

Für den Hauptagenten. Nichts davon ist nötig, damit die Gestaltung funktioniert; es macht sie runder.

1. **Farbe der Browserleiste.** `index.html` setzt `theme-color` fest auf `#f7f0e3`. Im Effekt, der in `App.tsx`
   `data-theme` setzt, zusätzlich
   `document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#1d1611' : '#f7f0e3')`,
   wobei `dark` bei `'auto'` aus `matchMedia('(prefers-color-scheme: dark)').matches` kommt.
2. **Reihenfolge im Farbschema-Schalter** (`DataPage.tsx`): Da Hell der Standard wird: `Hell`, `Dunkel`,
   `Wie das System`.
3. **Navigation.** Auf dem Handy brechen die Menüpunkte in eine zweite Zeile um (wie bisher, nichts wird versteckt).
   Bei mehr als sechs Punkten wird es eng; dann lieber zusammenfassen. Den aktiven Punkt erkennt die Gestaltung an
   `aria-current`.
4. **Neuer Fortschrittsbalken.** Für Pakete, Varianten und Tagesrunde die `span`-Form mit
   `role="progressbar"`, `aria-valuemin`, `aria-valuemax`, `aria-valuenow` und `aria-label` nutzen. Die alte Form
   (`Progress` aus `ui/bits.tsx`) bleibt für Ladevorgänge.
5. **Seite einer Eröffnung:** `<span class="side white">Weiß</span>` bzw. `side black`, damit der Farbkreis stimmt.
6. **Flamme:** `<span class="flame" aria-hidden="true" />` leer lassen, dann zeichnet CSS die Flamme (sieht auf
   allen Systemen gleich aus, Emoji nicht).
7. **Neu-Zustand im Partie-Echo** zusätzlich als `<span class="tag new">Neu</span>` ausschreiben.
8. **Medaillen** immer mit Text (`Bronze`, `Silber`, `Gold`, für noch nicht erreicht `Knospe` oder `Wächst`), passend
   zu `STAGE_NAME` in `lib/growth.ts`: `knospe`/`lernend` → `.medal.none`, `bronze` → `.bronze`,
   `silber` → `.silver`, `gold` → `.gold`.
9. **Aufstiegsmeldung** als `.celebrate.toast` mit `role="status"`, nach etwa 6 Sekunden ausblenden, mit
   `button.ghost` „Schließen“. Nicht mehrere gleichzeitig; bei mehreren Aufstiegen eine Meldung „3 Varianten sind
   aufgestiegen“.
10. **Baum-Seite:** Hintergrund der Zeichenfläche `var(--sky)`, Stamm `var(--bark)`, Blätter `var(--leaf)` mit
    Schattenseite `var(--leaf-deep)`, Leuchten bei Gold als weicher Schein in `var(--glow)`, Blüten `var(--bloom)`,
    fällige Äste `var(--wilt)`. Ein Ast mit Medaille kann `.medal` als Beschriftung tragen. Für Wachstum per
    JavaScript `prefers-reduced-motion` beachten.
11. **Wahl der Eröffnungen:** Mehrfachwahl mit `button aria-pressed`, ohne Obergrenze.
12. **Übung abgeschlossen** (`CardSession`, Auswertung): Statt `h2` „8 von 10 auf Anhieb richtig“ allein passt dort
    eine `.stat-row` und, wenn eine Variante aufgestiegen ist, `.celebrate`.
13. **Leere Zustände** wie „Diesen Kurs gibt es nicht“ funktionieren schon als `p.empty`; für Seiten ohne Daten
    lieber die Form mit Überschrift und einem Primärknopf.
