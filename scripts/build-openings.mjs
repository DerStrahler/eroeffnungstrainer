// Baut src/data/openings.json aus der gemeinfreien (CC0) Liste lichess-org/chess-openings.
import { writeFileSync } from 'node:fs';
import { Chess } from 'chessops/chess';
import { parseSan } from 'chessops/san';
import { makeFen } from 'chessops/fen';
const out = [];
for (const f of 'abcde') {
  const r = await fetch(`https://raw.githubusercontent.com/lichess-org/chess-openings/master/${f}.tsv`);
  if (!r.ok) throw new Error(`${f}.tsv: HTTP ${r.status}`);
  for (const row of (await r.text()).trim().split('\n').slice(1)) {
    const [eco, name, pgn] = row.split('\t');
    const sans = pgn.trim().split(/\s+/).filter((t) => !/^\d+\.+$/.test(t)).map((t) => t.replace(/^\d+\.+/, ''));
    const pos = Chess.default();
    for (const s of sans) {
      const m = parseSan(pos, s);
      if (!m) throw new Error(`Ungültiger Zug ${s} in ${name}`);
      pos.play(m);
    }
    out.push([eco, name, sans.join(' '), makeFen(pos.toSetup(), { epd: true })]);
  }
}
writeFileSync('src/data/openings.json', '[\n' + out.map((o) => JSON.stringify(o)).join(',\n') + '\n]\n');
console.log(`${out.length} Eröffnungen geschrieben`);
