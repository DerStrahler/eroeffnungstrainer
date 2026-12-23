# Die App für Freunde online stellen

GitHub Pages liefert die App kostenlos aus. Weil Brett, Schachregeln und Stockfish unter der GPL stehen, wird dabei auch der Quellcode öffentlich. Lernstand und Partien sind nie dabei, die liegen nur im Browser.

## Einmalig einrichten

1. **Konto anlegen:** https://github.com/signup. Der Kontoname ist öffentlich und steht später im Link: `https://<konto>.github.io/eroeffnungstrainer/`.
2. **Projekt anlegen:** https://github.com/new, Name `eroeffnungstrainer`, „Public“ wählen. README, .gitignore und Lizenz **nicht** ankreuzen, das Projekt muss leer sein. Dann „Create repository“.
3. **Vorbereiten:** `node scripts/publish.mjs <konto>`. Das Skript baut alles in `.online/`, sucht nach privaten Wörtern und lädt nichts hoch.
4. **Hochladen:** die beiden Befehle ausführen, die das Skript am Ende nennt. Beim ersten Mal öffnet sich ein Anmeldefenster von GitHub.
5. **Seite einschalten:** im Projekt auf „Settings“, dann „Pages“. Unter „Branch“ `gh-pages` und `/ (root)` wählen, „Save“. Nach ein paar Minuten ist der Link erreichbar.

## Neue Fassung veröffentlichen

Änderungen committen, dann Schritt 3 und 4 wiederholen. Freunde bekommen die neue Fassung beim nächsten Öffnen; ihr Lernstand bleibt erhalten, solange der Link gleich bleibt.

## Wieder vom Netz nehmen

„Settings“, „Pages“, „Unpublish site“. Den Quellcode entfernt „Settings“, „General“, „Delete this repository“. Was andere schon kopiert haben, lässt sich nicht zurückholen.

## Was nicht mit hinausgeht

- die Vorgeschichte dieses Projekts: Öffentlich ist je Fassung ein einziger Commit mit neutralem Absender
- die Dateien aus der Liste `PRIVATE` in `scripts/publish.mjs` (Notizen mit Statistik aus eigenen Partien, die Liste offener Punkte)
- alles, was in `.gitignore` steht, darunter der Lichess-Schlüssel

In `.privat` steht je Zeile ein Wort, das nie öffentlich werden darf. Findet das Skript eines davon, bricht es ab.
