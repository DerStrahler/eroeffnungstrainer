// Prüft den ersten Aufbauzug (`setup`) der Wissenspakete: Ist er gegen jeden üblichen Gegnerzug gut, auf den es
// keine eigene Antwort (`replies`) gibt? Sonst zeigt ein Aufbau-Pfeil einen Zug, der eine Figur kostet (etwa wenn
// `h3` den Läufer g4 angreift). Üblich heißt: mindestens 2 % der Partien laut src/data/club/<paket>.json
// (club-stats.mjs); fehlt die Stellung dort, die besten Züge von Stockfish.
//
// Aufruf: node scripts/check-setup.mjs [paket ...]
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { Chess } from 'chessops/chess';
import { makeFen } from 'chessops/fen';
import { makeSan, parseSan } from 'chessops/san';
import { makeUci, parseUci } from 'chessops/util';

const DIR = 'src/data/packs';
/** Höchster Verlust in Prozentpunkten Gewinnwahrscheinlichkeit */
const LIMIT = 8;
/** Mindestanteil eines Gegnerzugs in Prozent der Vereinspartien */
const SHARE = 2;
/** ohne Statistik: Gegnerzüge bis zu diesem Abstand zum besten */
const PLAUSIBLE = 12;
const wp = (cp) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * Math.max(-1000, Math.min(1000, cp)))) - 1);
const fen = (pos) => makeFen(pos.toSetup());
/** Zugfolge in Kurzschreibweise */
const text = (pos, pv) => {
  const p = pos.clone();
  return pv.map((u) => { const m = parseUci(u); const s = makeSan(p, m); p.play(m); return s; }).join(' ');
};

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
        const m = /multipv (\d+) .*score (cp|mate) (-?\d+).* pv (.+)/.exec(l);
        if (m) this.found[m[1]] = { cp: m[2] === 'mate' ? (Number(m[3]) > 0 ? 1000 : -1000) : Number(m[3]), uci: m[4].split(' ')[0], pv: m[4].split(' ').slice(0, 5) };
        if (l.startsWith('bestmove')) this.done(Object.values(this.found));
      }
    });
    this.p.stdin.write('uci\n');
  }
  go(f, depth, lines = 1, only = '') {
    this.found = {};
    return new Promise((ok) => {
      this.done = ok;
      this.p.stdin.write(`ucinewgame\nsetoption name MultiPV value ${lines}\nposition fen ${f}\ngo depth ${depth}${only && ` searchmoves ${only}`}\n`);
    });
  }
}

const ids = process.argv.length > 2 ? process.argv.slice(2) : readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
const jobs = [];
for (const id of ids) {
  const club = `src/data/club/${id}.json`;
  const stats = new Map(existsSync(club) ? Object.entries(JSON.parse(readFileSync(club, 'utf8')).positions) : []);
  for (const l of JSON.parse(readFileSync(`${DIR}/${id}.json`, 'utf8')).lines) {
    if (!l.setup?.length) continue;
    const pos = Chess.default();
    for (const s of l.sans) pos.play(parseSan(pos, s));
    jobs.push({ id, l, pos, played: stats.get(makeFen(pos.toSetup(), { epd: true }))?.moves });
  }
}
const bad = [];
/** Vier Antwortfarben je Stellung sind das Höchste; was dann noch fehlt, gehört in remember */
const full = [];
let n = 0;
await Promise.all(
  Array.from({ length: 6 }, async () => {
    const e = new Engine();
    for (let j; (j = jobs.shift()); ) {
      const { id, l, pos, played } = j;
      const answered = new Set((l.replies ?? []).filter((r) => r.at === undefined && !r.after).flatMap((r) => r.on));
      let theirs = played?.filter((m) => m[2] >= SHARE).map((m) => ({ on: m[0], often: ` (${m[2]} %)` }));
      if (!theirs?.length) {
        const best = await e.go(fen(pos), 12, 8);
        theirs = best.filter((x) => wp(best[0].cp) - wp(x.cp) < PLAUSIBLE).map((x) => ({ on: makeSan(pos, parseUci(x.uci)), often: '' }));
      }
      for (const { on, often } of theirs) {
        if (answered.has(on)) continue;
        const p = pos.clone();
        p.play(parseSan(p, on));
        n++;
        const [best] = await e.go(fen(p), 15);
        let mine = null;
        for (const s of l.setup[0].split('/')) {
          const m = parseSan(p, s);
          if (!m) continue;
          // chessops schreibt die Rochade als König schlägt Turm
          const uci = s.startsWith('O-O') ? makeUci(m).replace(/^(e[18])h[18]$/, (_, k) => k + 'g' + k[1]).replace(/^(e[18])a[18]$/, (_, k) => k + 'c' + k[1]) : makeUci(m);
          const [r] = await e.go(fen(p), 15, 1, uci);
          if (!mine || r.cp > mine.cp) mine = { s, cp: r.cp };
        }
        const loss = mine && wp(best.cp) - wp(mine.cp);
        if (!mine || loss > LIMIT) {
          const better = (await e.go(fen(p), 17, 3)).map((x) => `${x.cp} ${text(p, x.pv)}`).join(' | ');
          const tones = new Set((l.replies ?? []).filter((r) => r.at === undefined && !r.after).map((r) => r.play[0])).size;
          (tones < 4 ? bad : full).push(`✗ ${id} / ${l.id}: Nach ${on}${often} ${mine ? `verliert ${mine.s} ${loss.toFixed(1)} Prozentpunkte` : `geht ${l.setup[0]} nicht`}; besser: ${better}`);
        }
      }
    }
    e.p.kill();
  }),
);
console.log(`${n} Stellungen geprüft, ${bad.length} Fehler${bad.length ? '; Antwort jeweils in replies ergänzen' : ''}`);
for (const b of bad.sort()) console.log(b);
for (const b of full.sort()) console.log(`${b.replace('✗', '·')} (schon vier Farben, gehört in remember)`);
process.exit(bad.length ? 1 : 0);
