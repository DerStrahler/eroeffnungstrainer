// Zugbaum der eigenen chess.com-Partien ab einer Zugfolge: Was spielen die Gegner auf deinem Niveau wirklich,
// was spielst du, und wie gehen die Partien aus? Nur zum Recherchieren, die Partien bleiben auf dem Rechner.
//
// Aufruf: node scripts/my-games.mjs <games.json> <user> <white|black> [Züge ...] [--depth 8] [--min 3]
//   games.json: Liste von Partien im Format der chess.com-API (Felder pgn, time_class, end_time)
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? Number(args.splice(i, 2)[1]) : d; };
const DEPTH = opt('--depth', 8);
const MIN = opt('--min', 3);
const [file, user, side, ...start] = args;
const games = JSON.parse(readFileSync(file, 'utf8'));
const tree = new Map();
let n = 0;
for (const g of games) {
  const white = (/\[White "([^"]*)"\]/.exec(g.pgn) ?? [])[1]?.toLowerCase() === user.toLowerCase();
  if ((side === 'white') !== white) continue;
  const res = (/\[Result "([^"]*)"\]/.exec(g.pgn) ?? [])[1];
  const score = res === '1/2-1/2' ? 0.5 : (res === '1-0') === white ? 1 : 0;
  const moves = (g.pgn.split('\n\n')[1] ?? '').replace(/\{[^}]*\}/g, '').replace(/\d+\.(\.\.)?/g, '').replace(/(1-0|0-1|1\/2-1\/2|\*)\s*$/, '').trim().split(/\s+/).map((m) => m.replace(/[!?]+$/, ''));
  if (start.some((s, i) => moves[i] !== s)) continue;
  n++;
  for (let i = start.length; i < Math.min(moves.length, start.length + DEPTH); i++) {
    const key = moves.slice(0, i).join(' ');
    if (!tree.has(key)) tree.set(key, new Map());
    const m = tree.get(key);
    const e = m.get(moves[i]) ?? { n: 0, s: 0 };
    e.n++;
    e.s += score;
    m.set(moves[i], e);
  }
}
console.log(`${n} Partien als ${side === 'white' ? 'Weiß' : 'Schwarz'} ab ${start.join(' ') || 'Grundstellung'}`);
const me = side === 'white' ? 0 : 1;
function show(path, indent) {
  const m = tree.get(path.join(' '));
  if (!m) return;
  const total = [...m.values()].reduce((s, e) => s + e.n, 0);
  for (const [san, e] of [...m.entries()].sort((a, b) => b[1].n - a[1].n)) {
    if (e.n < MIN) continue;
    const ply = path.length;
    const label = `${Math.floor(ply / 2) + 1}.${ply % 2 ? '..' : ''}${san}`;
    console.log(`${'  '.repeat(indent)}${ply % 2 === me ? 'du ' : 'geg'} ${label.padEnd(10)} ${String(e.n).padStart(4)} (${((100 * e.n) / total).toFixed(0).padStart(3)} %)  Punkte ${((100 * e.s) / e.n).toFixed(0)} %`);
    show([...path, san], indent + 1);
  }
}
show(start, 0);
