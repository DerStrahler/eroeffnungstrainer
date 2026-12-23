// Fragt den Lichess-Zugangsschlüssel verdeckt ab, prüft ihn bei Lichess und speichert ihn in .env.local.
// .env.local steht in .gitignore und kommt nie in Git oder in die App.
// Aufruf: node scripts/lichess-token.mjs
import { writeFileSync } from 'node:fs';

process.stdout.write('Lichess-Schlüssel einfügen und Enter drücken (die Eingabe bleibt unsichtbar): ');
process.stdin.setRawMode(true);
process.stdin.setEncoding('utf8');
process.stdin.resume();
let raw = '';
process.stdin.on('data', async (chunk) => {
  for (const c of chunk) {
    if (c === '\u0003') (process.stdout.write('\nAbgebrochen.\n'), process.exit(1));
    if (c === '\b' || c === '\x7f') raw = raw.slice(0, -1);
    else if (c === '\r' || c === '\n') return finish();
    else raw += c;
  }
});
async function finish() {
  process.stdin.setRawMode(false);
  process.stdin.pause();
  process.stdout.write('\n');
  const token = raw.replace(/\x1b\[20[01]~/g, '').replace(/[^A-Za-z0-9_]/g, '');
  if (token.length < 10) (console.log('Das sieht nicht nach einem Schlüssel aus. Nichts gespeichert.'), process.exit(1));
  const fen = 'rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq - 0 1';
  const r = await fetch(`https://explorer.lichess.org/lichess?variant=standard&speeds=rapid&ratings=1200&fen=${encodeURIComponent(fen)}&moves=1&topGames=0&recentGames=0`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
  if (!r) (console.log('Lichess ist gerade nicht erreichbar. Nichts gespeichert, bitte später noch einmal.'), process.exit(1));
  if (!r.ok) (console.log(`Lichess lehnt den Schlüssel ab (HTTP ${r.status}). Nichts gespeichert.`), process.exit(1));
  writeFileSync('.env.local', `LICHESS_TOKEN=${token}\n`);
  console.log('Der Schlüssel funktioniert und ist gespeichert. Du kannst dieses Fenster schließen.');
  process.exit(0);
}
