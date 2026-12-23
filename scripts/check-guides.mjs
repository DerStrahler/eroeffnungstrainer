// Prüft alle Übungsvarianten: Sind die Züge regelkonform und die zu lernenden Züge laut Stockfish gut?
// Aufruf: npm run check-guides [-- <Tiefe>]
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { Chess } from 'chessops/chess';
import { parseSan, makeSan } from 'chessops/san';
import { parseUci } from 'chessops/util';
import { makeFen, parseFen } from 'chessops/fen';

const DEPTH = Number(process.argv[2] ?? 17);
const LIMIT = 5; // wie LIMITS.inaccuracy in src/lib/analysis.ts
const guides = JSON.parse(readFileSync('src/data/guides.json', 'utf8'));
const wp = (cp) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * Math.max(-1000, Math.min(1000, cp)))) - 1);

class Engine {
  constructor() {
    this.p = spawn(process.execPath, ['node_modules/stockfish/bin/stockfish-19-lite-single.js'], { stdio: ['pipe', 'pipe', 'ignore'] });
    let buf = '';
    this.p.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const l = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        const s = / score (cp|mate) (-?\d+)/.exec(l);
        if (s && !/bound/.test(l)) this.last = s[1] === 'cp' ? +s[2] : +s[2] > 0 ? 1000 : -1000;
        if (l.startsWith('bestmove')) this.res?.([this.last ?? 0, l.split(' ')[1]]);
      }
    });
    this.p.stdin.write('uci\n');
  }
  go(fen) {
    return new Promise((r) => {
      this.last = undefined;
      this.res = r;
      this.p.stdin.write(`position fen ${fen}\ngo depth ${DEPTH}\n`);
    });
  }
}

const cache = new Map();
const jobs = [];
const lines = [];
let bad = 0;
for (const g of guides) {
  for (const l of g.lines) {
    const pos = Chess.default();
    const sans = l.sans.split(' ');
    const fens = [makeFen(pos.toSetup())];
    for (const s of sans) {
      const m = parseSan(pos, s);
      if (!m) {
        console.log(`✗ ${g.title} / ${l.name}: ungültiger Zug ${s}`);
        bad++;
        break;
      }
      pos.play(m);
      fens.push(makeFen(pos.toSetup()));
    }
    if ((sans.length - 1) % 2 !== (g.side === 'white' ? 0 : 1)) {
      console.log(`✗ ${g.title} / ${l.name}: endet mit einem Gegnerzug`);
      bad++;
    }
    for (const f of fens) if (!cache.has(f)) (cache.set(f, null), jobs.push(f));
    if (fens.length === sans.length + 1) lines.push({ g, l, sans, fens });
  }
}
console.log(`${guides.length} Eröffnungen, ${lines.length} Varianten, ${jobs.length} Stellungen, Tiefe ${DEPTH}`);

await Promise.all(
  Array.from({ length: 8 }, () => new Engine()).map(async (e) => {
    while (jobs.length) {
      const f = jobs.shift();
      cache.set(f, await e.go(f));
    }
    e.p.kill();
  }),
);

for (const { g, l, sans, fens } of lines) {
  const me = g.side === 'white' ? 0 : 1;
  for (let i = me; i < sans.length; i += 2) {
    const [a, best] = cache.get(fens[i]);
    const b = -cache.get(fens[i + 1])[0];
    const loss = wp(a) - wp(b);
    if (loss > (g.gambit ? 11 : LIMIT)) {
      const p = Chess.fromSetup(parseFen(fens[i]).unwrap()).unwrap();
      console.log(`! ${g.title} / ${l.name}: ${Math.floor(i / 2) + 1}.${me ? '..' : ''}${sans[i]} kostet ${loss.toFixed(1)} % (${a} → ${b}), besser ${makeSan(p, parseUci(best))}`);
      bad++;
    }
  }
  const end = -cache.get(fens.at(-1))[0];
  if (end < (g.gambit ? -140 : -90)) {
    console.log(`! ${g.title} / ${l.name}: Endstellung ist mit ${end / 100} schlecht für dich`);
    bad++;
  }
}
console.log(bad ? `${bad} Auffälligkeiten` : 'Alles in Ordnung');
process.exit(bad ? 1 : 0);
