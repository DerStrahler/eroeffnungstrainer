// Prüft Wissenspakete (src/data/packs/*.json): Aufbau, Regelkonformität, Stimmigkeit des Repertoires,
// Stockfish-Bewertung der eigenen Züge und Fallen, auf Wunsch Lücken gegenüber der Lichess-Datenbank.
//
// Aufruf: node scripts/check-pack.mjs [id|datei ...] [--depth 18] [--engines 4] [--coverage] [--strict]
//   --coverage  fragt die Lichess-Meisterdatenbank (und mit LICHESS_TOKEN in .env.local die Spielerdatenbank)
//               nach häufigen Gegnerzügen, die das Paket nicht abdeckt
//   --strict    Warnungen zählen als Fehler
// Beschreibung der Regeln: docs/wissenspaket.md
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { Chess } from 'chessops/chess';
import { parseSan, makeSan } from 'chessops/san';
import { parseUci } from 'chessops/util';
import { makeFen, parseFen } from 'chessops/fen';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : d; };
const flag = (k) => { const i = args.indexOf(k); return i >= 0 ? (args.splice(i, 1), true) : false; };
const DEPTH = Number(opt('--depth', 18));
const ENGINES = Number(opt('--engines', 4));
const COVERAGE = flag('--coverage');
const STRICT = flag('--strict');
const DIR = 'src/data/packs';

// Grenzen in Prozentpunkten Gewinnwahrscheinlichkeit (wie src/lib/analysis.ts)
export const LIMIT = { own: 5, accepted: 10, trapMistake: 8, endBad: -150, endWarn: -90 };
const wp = (cp) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * Math.max(-1000, Math.min(1000, cp)))) - 1);
const SAN_RE = /^(O-O(-O)?|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h](x[a-h])?[1-8](=[QRBN])?)[+#]?$/;
const YT_RE = /^https:\/\/(www\.youtube\.com\/watch\?v=[\w-]{11}(&t=\d+s?)?|youtu\.be\/[\w-]{11}(\?t=\d+)?)$/;

const files = (args.length ? args : readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5))).map((a) => (a.endsWith('.json') ? a : join(DIR, `${a}.json`)));
if (!files.length) (console.log('Keine Pakete gefunden.'), process.exit(1));

let errors = 0;
let warnings = 0;
const err = (p, msg) => (errors++, console.log(`✗ ${p}: ${msg}`));
const warn = (p, msg) => (warnings++, console.log(`! ${p}: ${msg}`));
const info = (p, msg) => console.log(`· ${p}: ${msg}`);

const epdOf = (pos) => makeFen(pos.toSetup(), { epd: true });
const fenOf = (pos) => makeFen(pos.toSetup());
/** Spielt SAN-Züge; liefert Stellungen (FEN) vor jedem Zug und danach, oder den Index des ersten ungültigen Zugs */
function walk(sans) {
  const pos = Chess.default();
  const fens = [fenOf(pos)];
  const epds = [epdOf(pos)];
  for (let i = 0; i < sans.length; i++) {
    const m = typeof sans[i] === 'string' ? parseSan(pos, sans[i]) : undefined;
    if (!m) return { bad: i };
    if (makeSan(pos, m) !== sans[i]) return { bad: i, want: makeSan(pos, m) };
    pos.play(m);
    fens.push(fenOf(pos));
    epds.push(epdOf(pos));
  }
  return { fens, epds };
}
const moveNo = (i, sans) => `${Math.floor(i / 2) + 1}.${i % 2 ? '..' : ''}${sans[i]}`;
const str = (x) => typeof x === 'string' && x.trim().length > 0;

// ---------- Stockfish ----------
mkdirSync('.cache', { recursive: true });
const CACHE = `.cache/evals-d${DEPTH}.json`;
const evals = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, 'utf8')) : {};
const want = new Set();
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
    this.p.stdin.write('uci\nsetoption name Hash value 64\n');
  }
  go(fen) {
    return new Promise((r) => {
      this.last = undefined;
      this.res = r;
      this.p.stdin.write(`position fen ${fen}\ngo depth ${DEPTH}\n`);
    });
  }
}
async function runEngines() {
  const jobs = [...want].filter((f) => !evals[f] && !Chess.fromSetup(parseFen(f).unwrap()).unwrap().isEnd());
  if (!jobs.length) return;
  console.log(`Stockfish: ${jobs.length} neue Stellungen, Tiefe ${DEPTH}, ${ENGINES} Rechenkerne …`);
  let done = 0;
  await Promise.all(
    Array.from({ length: Math.min(ENGINES, jobs.length) }, () => new Engine()).map(async (e) => {
      while (jobs.length) {
        const f = jobs.shift();
        evals[f] = await e.go(f);
        if (++done % 50 === 0) writeFileSync(CACHE, JSON.stringify(evals));
      }
      e.p.kill();
    }),
  );
  writeFileSync(CACHE, JSON.stringify(evals));
}
/** Bewertung aus Sicht der Seite am Zug; Matt/Patt am Ende berücksichtigt */
function score(fen) {
  const pos = Chess.fromSetup(parseFen(fen).unwrap()).unwrap();
  if (pos.isCheckmate()) return -1000;
  if (pos.isEnd()) return 0;
  return evals[fen][0];
}
// Verlust des Zugs mit Index i in Gewinnprozentpunkten. Ist er Stockfishs eigener bester Zug, kostet er nichts:
// Zwei getrennte Rechnungen (vor und nach dem Zug) weichen in scharfen Stellungen sonst um ein paar Punkte ab.
const lossOf = (fens, i, san) => (san && evals[fens[i]]?.[1] && bestSan(fens[i]) === san ? 0 : wp(score(fens[i])) - wp(-score(fens[i + 1])));
const bestSan = (fen) => {
  const p = Chess.fromSetup(parseFen(fen).unwrap()).unwrap();
  return makeSan(p, parseUci(evals[fen][1]));
};

// ---------- Lichess-Datenbank ----------
const TOKEN = process.env.LICHESS_TOKEN ?? (existsSync('.env.local') ? (/^LICHESS_TOKEN=(.+)$/m.exec(readFileSync('.env.local', 'utf8')) ?? [])[1]?.trim() : undefined);
async function explorer(db, fen) {
  const q = db === 'masters' ? `masters?fen=${encodeURIComponent(fen)}&moves=15&topGames=0` : `lichess?variant=standard&speeds=blitz,rapid&ratings=1000,1200,1400,1600,1800&fen=${encodeURIComponent(fen)}&moves=15&topGames=0&recentGames=0`;
  const file = `.cache/explorer/${createHash('sha1').update(q).digest('hex')}.json`;
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  mkdirSync('.cache/explorer', { recursive: true });
  for (let tries = 0; tries < 4; tries++) {
    await new Promise((r) => setTimeout(r, 1100));
    const r = await fetch(`https://explorer.lichess.org/${q}`, { headers: db === 'lichess' && TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {} });
    if (r.status === 429) { console.log('Lichess bittet um eine Pause, warte 60 s …'); await new Promise((res) => setTimeout(res, 61000)); continue; }
    if (!r.ok) throw new Error(`Lichess ${db}: HTTP ${r.status}`);
    const j = await r.json();
    writeFileSync(file, JSON.stringify(j));
    return j;
  }
  throw new Error(`Lichess ${db}: keine Antwort`);
}

// ---------- Prüfung ----------
const packs = [];
for (const file of files) {
  const P = basename(file, '.json');
  let p;
  try {
    p = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    err(P, `kein gültiges JSON: ${e.message}`);
    continue;
  }
  if (p.schema !== 1) err(P, 'schema muss 1 sein');
  if (p.id !== P) err(P, `id "${p.id}" passt nicht zum Dateinamen`);
  if (!/^[a-z0-9-]+$/.test(p.id ?? '')) err(P, 'id: nur Kleinbuchstaben, Ziffern und Bindestrich');
  if (!['white', 'black'].includes(p.side)) err(P, 'side muss white oder black sein');
  if (!['kuratiert', 'automatisch'].includes(p.origin)) err(P, 'origin muss kuratiert oder automatisch sein');
  for (const k of ['name', 'nameEn', 'summary', 'updated']) if (!str(p[k])) err(P, `${k} fehlt`);
  if (str(p.updated) && !/^\d{4}-\d\d-\d\d$/.test(p.updated)) err(P, 'updated als JJJJ-MM-TT');
  for (const k of ['start', 'eco', 'puzzleTags', 'ideas', 'lines', 'traps', 'videos', 'sources']) if (!Array.isArray(p[k])) (err(P, `${k} muss eine Liste sein`), (p[k] = []));
  for (const e of p.eco) if (!/^[A-E]\d\d$/.test(e)) err(P, `ECO-Code ${e} ungültig`);
  for (const t of p.puzzleTags) if (!/^[A-Za-z0-9_-]+$/.test(t)) err(P, `puzzleTag ${t} ungültig`);
  if (p.ideas.length < 3) warn(P, 'weniger als 3 Ideen');
  for (const [i, d] of p.ideas.entries()) if (!str(d?.title) || !str(d?.text)) err(P, `Idee ${i + 1}: title und text nötig`);
  for (const [i, s] of p.sources.entries()) if (!str(s?.title) || !/^https?:\/\//.test(s?.url ?? '')) err(P, `Quelle ${i + 1}: title und url nötig`);
  if (!p.sources.length) warn(P, 'keine Quellen angegeben');
  const me = p.side === 'black' ? 1 : 0;
  const startW = walk(p.start);
  if (startW.bad !== undefined) err(P, `start: ungültiger Zug ${p.start[startW.bad]}${startW.want ? ` (richtig: ${startW.want})` : ''}`);

  // Varianten
  const ids = new Map();
  const mine = new Map(); // epd am eigenen Zug -> { san, line }
  const theirs = new Map(); // epd am Gegnerzug -> Set(san), ohne Endstellungen
  const seen = new Map();
  for (const l of p.lines) {
    const L = `${P} / ${l?.id ?? '?'}`;
    if (!/^[a-z0-9-]+$/.test(l?.id ?? '')) err(L, 'id fehlt oder ungültig');
    if (ids.has(l.id)) err(L, 'id doppelt');
    ids.set(l.id, l);
    if (!str(l.name)) err(L, 'name fehlt');
    if (!str(l.plan)) err(L, 'plan fehlt');
    if (![1, 2, 3].includes(l.priority)) err(L, 'priority muss 1, 2 oder 3 sein');
    if (l.share !== undefined && !(typeof l.share === 'number' && l.share >= 0 && l.share <= 100)) err(L, 'share muss zwischen 0 und 100 liegen');
    if (l.danger !== undefined && typeof l.danger !== 'boolean') err(L, 'danger muss true oder false sein');
    if (!Array.isArray(l.sans) || !l.sans.length) { err(L, 'sans fehlt'); l.sans = []; continue; }
    if (p.start.some((s, i) => l.sans[i] !== s)) err(L, 'beginnt nicht mit start');
    const w = walk(l.sans);
    if (w.bad !== undefined) { err(L, `ungültiger Zug ${moveNo(w.bad, l.sans)}${w.want ? ` (richtig geschrieben: ${w.want})` : ''}`); continue; }
    l._w = w;
    if ((l.sans.length - 1) % 2 !== me) err(L, 'endet mit einem Gegnerzug; jede Variante endet mit deinem Zug');
    const key = l.sans.join(' ');
    if (seen.has(key)) err(L, `gleiche Züge wie ${seen.get(key)}`);
    seen.set(key, l.id);
    if (!Array.isArray(l.notes)) l.notes = [];
    for (const n of l.notes) {
      if (!Number.isInteger(n?.ply) || n.ply < 0 || n.ply >= l.sans.length) err(L, `Notiz mit ply ${n?.ply} liegt außerhalb der Variante`);
      if (!str(n?.text)) err(L, 'leere Notiz');
    }
    for (const a of l.accept ?? []) if (!Number.isInteger(a?.ply) || !str(a?.why)) err(L, 'accept braucht ply und why');
    for (let i = 0; i < l.sans.length; i++) {
      const epd = w.epds[i];
      if (i % 2 === me) {
        const m = mine.get(epd);
        if (m && m.san !== l.sans[i]) err(L, `${moveNo(i, l.sans)}: In derselben Stellung spielt ${m.line} ${m.san}. Das Repertoire braucht einen Zug je Stellung.`);
        else if (!m) mine.set(epd, { san: l.sans[i], line: l.id });
      } else if (i >= p.start.length) {
        // Gegnerzüge innerhalb von start legen die Eröffnung fest und gelten nicht als Lücke
        if (!theirs.has(epd)) theirs.set(epd, { set: new Set(), fen: w.fens[i], sans: l.sans.slice(0, i) });
        theirs.get(epd).set.add(l.sans[i]);
      }
    }
    for (let i = 0; i < l.sans.length; i++) if (i % 2 === me || i === l.sans.length - 1) want.add(w.fens[i]);
    want.add(w.fens.at(-1));
    // Antworten auf Gegnerzüge: jeder Zug spielbar, eine Antwort je Gegnerzug, Bewertung jeder Antwort
    l._r = [];
    const answered = new Set();
    for (const r of l.replies ?? []) {
      if (!Array.isArray(r?.on) || !r.on.length || !Array.isArray(r?.play) || !r.play.length) { err(L, 'replies braucht on und play'); continue; }
      if (r.why !== undefined && !str(r.why)) err(L, 'replies: leeres why');
      if (r.at !== undefined && (!Number.isInteger(r.at) || r.at < p.start.length || r.at >= l.sans.length || r.at % 2 === me)) { err(L, `replies: at ${r.at} ist kein Gegnerzug der Variante`); continue; }
      const base = [...l.sans.slice(0, r.at ?? l.sans.length), ...(r.after ?? [])];
      if (base.length % 2 === me) { err(L, 'replies: nach after muss der Gegner am Zug sein'); continue; }
      for (const o of r.on) {
        const key = `${base.join(' ')} ${o}`;
        if (answered.has(key)) err(L, `replies: zwei Antworten auf ${o}`);
        answered.add(key);
        if (r.at !== undefined && !r.after && o === l.sans[r.at]) err(L, `replies: ${o} steht schon in der Variante`);
        for (const a of r.play) {
          const x = walk([...base, o, a]);
          if (x.bad !== undefined) { err(L, `replies: ${o} ${a} geht nicht${x.want ? ` (richtig: ${x.want})` : ''}`); continue; }
          l._r.push({ o, a, play: r.play, fens: x.fens.slice(-2), epd: x.epds.at(-2), name: `${r.at !== undefined ? `statt ${l.sans[r.at]} ` : ''}${(r.after ?? []).join(' ')} ${o} → ${a}`.trim() });
          for (const f of x.fens.slice(-2)) want.add(f);
        }
      }
    }
    if (l.setup !== undefined && (!Array.isArray(l.setup) || !l.setup.length || l.setup.some((s) => s.split('/').some((x) => !SAN_RE.test(x))))) err(L, 'setup: Liste eigener Züge, z. B. ["Nf6", "Bd6/Be7"]');
    if (l.remember !== undefined && !str(l.remember)) err(L, 'remember ist leer');
    if (p.origin === 'kuratiert' && !l.replies && !l.setup) warn(L, 'weder replies noch setup: Der Plan zeigt keine Pfeile');
    for (let i = me; i < l.sans.length; i += 2) want.add(w.fens[i + 1]);
  }
  for (const l of p.lines) for (const r of l._r ?? []) {
    const m = mine.get(r.epd);
    if (m && !r.play.includes(m.san)) err(`${P} / ${l.id}`, `Antwort ${r.name}: In derselben Stellung spielt die Variante ${m.line} ${m.san}`);
  }
  // Endstellungen (nach dem letzten eigenen Zug) sind Gegnerzüge, die nicht mehr abgedeckt werden müssen
  for (const l of p.lines) if (l._w) theirs.delete(l._w.epds.at(-1));
  // Baumstruktur
  const roots = p.lines.filter((l) => l.parent === null);
  if (!roots.length) err(P, 'keine Stammvariante (parent: null)');
  for (const l of p.lines) {
    if (l.parent === null || !l._w) continue;
    const par = ids.get(l.parent);
    if (!par) { err(`${P} / ${l.id}`, `parent ${l.parent} gibt es nicht`); continue; }
    if (par === l) err(`${P} / ${l.id}`, 'ist ihr eigener parent');
    let fork = 0;
    while (fork < l.sans.length && fork < par.sans.length && l.sans[fork] === par.sans[fork]) fork++;
    if (fork < p.start.length) err(`${P} / ${l.id}`, `zweigt schon vor dem Ende von start von ${par.id} ab`);
    if (fork === l.sans.length) err(`${P} / ${l.id}`, `ist ein Teil von ${par.id}; eine Abzweigung braucht eigene Züge`);
    l._fork = fork;
  }
  for (const l of p.lines) {
    const path = new Set();
    for (let x = l; x && x.parent !== null; x = ids.get(x.parent)) {
      if (path.has(x.id)) { err(`${P} / ${l.id}`, 'parent-Kette bildet einen Kreis'); break; }
      path.add(x.id);
    }
  }
  // Fallen
  const tids = new Set();
  for (const t of p.traps) {
    const T = `${P} / Falle ${t?.id ?? '?'}`;
    if (!/^[a-z0-9-]+$/.test(t?.id ?? '') || tids.has(t.id)) err(T, 'id fehlt, ungültig oder doppelt');
    tids.add(t.id);
    if (!str(t.name) || !str(t.text)) err(T, 'name und text nötig');
    if (!['for', 'against'].includes(t.side)) err(T, 'side muss for oder against sein');
    const w = Array.isArray(t.sans) ? walk(t.sans) : { bad: 0 };
    if (w.bad !== undefined) { err(T, `ungültiger Zug ${t.sans?.[w.bad]}`); continue; }
    if (!Number.isInteger(t.mistake) || t.mistake < 0 || t.mistake >= t.sans.length) { err(T, 'mistake liegt außerhalb der Züge'); continue; }
    const mineAt = t.mistake % 2 === me;
    if (t.side === 'for' && mineAt) err(T, 'bei side "for" macht der Gegner den Fehler: mistake muss ein Gegnerzug sein');
    if (t.side === 'against' && !mineAt) err(T, 'bei side "against" ist mistake dein Zug');
    if (t.side === 'for' && t.mistake + 1 >= t.sans.length) err(T, 'nach dem Fehler fehlt dein bestrafender Zug');
    if (t.side === 'against') {
      const pos = Chess.fromSetup(parseFen(w.fens[t.mistake]).unwrap()).unwrap();
      const m = str(t.answer) ? parseSan(pos, t.answer) : undefined;
      if (!m) err(T, `answer "${t.answer}" ist dort kein gültiger Zug`);
      else { const c = pos.clone(); c.play(m); t._answerFen = fenOf(c); want.add(t._answerFen); }
    }
    t._w = w;
    want.add(w.fens[t.mistake]);
    want.add(w.fens[t.mistake + 1]);
    if (t.mistake + 2 < w.fens.length) want.add(w.fens[t.mistake + 2]);
  }
  // Videos
  for (const v of p.videos) {
    const V = `${P} / Video ${v?.title ?? '?'}`;
    if (!YT_RE.test(v?.url ?? '')) err(V, `Adresse ${v?.url} ist kein YouTube-Link der Form https://www.youtube.com/watch?v=… oder https://youtu.be/…`);
    for (const k of ['title', 'channel', 'about']) if (!str(v?.[k])) err(V, `${k} fehlt`);
    if (!['de', 'en'].includes(v?.lang)) err(V, 'lang muss de oder en sein');
    for (const id of v?.lines ?? []) if (!ids.has(id)) err(V, `Variante ${id} gibt es nicht`);
  }
  // Schreibweise von Zügen in Texten
  const texts = [p.summary, ...p.ideas.map((d) => d.text), ...p.lines.flatMap((l) => [l.plan, l.remember, ...(l.replies ?? []).map((r) => r.why), ...l.notes.map((n) => n.text)]), ...p.traps.map((t) => t.text)];
  for (const t of texts) for (const m of String(t ?? '').matchAll(/`([^`]+)`/g)) for (const tok of m[1].split(/\s+/)) {
    const bare = tok.replace(/^\d+\.(\.\.)?/, '').replace(/^\.\.\./, '');
    if (bare && !SAN_RE.test(bare)) warn(P, `In Backticks steht "${tok}"; dort gehören nur Züge in englischer Schreibweise hin (z. B. \`Nf3\`)`);
  }
  packs.push({ P, p, me, theirs });
}

await runEngines();

for (const { P, p, me, theirs } of packs) {
  let worst = 0;
  for (const l of p.lines) {
    if (!l._w) continue;
    const L = `${P} / ${l.id}`;
    const { fens } = l._w;
    for (let i = me; i < l.sans.length; i += 2) {
      if (i < p.start.length) continue; // Die Wahl der Eröffnung selbst wird nicht bewertet
      const loss = lossOf(fens, i, l.sans[i]);
      worst = Math.max(worst, loss);
      if (loss <= LIMIT.own) continue;
      const ok = (l.accept ?? []).find((a) => a.ply === i);
      const msg = `${moveNo(i, l.sans)} kostet ${loss.toFixed(1)} Prozentpunkte, Stockfish: ${bestSan(fens[i])}`;
      if (ok && loss <= LIMIT.accepted) info(L, `${msg} (akzeptiert: ${ok.why})`);
      else err(L, ok ? `${msg}; zu viel, auch mit Begründung` : msg);
    }
    for (const r of l._r ?? []) {
      const loss = lossOf(r.fens, 0, r.a);
      if (loss <= LIMIT.own) continue;
      const msg = `Antwort ${r.name} kostet ${loss.toFixed(1)} Prozentpunkte, Stockfish: ${bestSan(r.fens[0])}`;
      if (loss <= LIMIT.accepted) warn(L, msg);
      else err(L, msg);
    }
    const end = -score(fens.at(-1));
    if (end < LIMIT.endBad) err(L, `Endstellung ist mit ${(end / 100).toFixed(2)} schlecht für dich`);
    else if (end < LIMIT.endWarn) warn(L, `Endstellung ist mit ${(end / 100).toFixed(2)} unangenehm für dich`);
  }
  for (const t of p.traps) {
    if (!t._w || !Number.isInteger(t.mistake)) continue;
    const T = `${P} / Falle ${t.id}`;
    const { fens } = t._w;
    const bad = lossOf(fens, t.mistake, t.sans[t.mistake]);
    if (bad < LIMIT.trapMistake) err(T, `${moveNo(t.mistake, t.sans)} ist laut Stockfish kein echter Fehler (nur ${bad.toFixed(1)} Prozentpunkte)`);
    if (t.side === 'for' && t.mistake + 1 < t.sans.length) {
      const l2 = lossOf(fens, t.mistake + 1, t.sans[t.mistake + 1]);
      if (l2 > LIMIT.own) err(T, `dein Zug ${moveNo(t.mistake + 1, t.sans)} bestraft den Fehler nicht richtig (${l2.toFixed(1)} Prozentpunkte), Stockfish: ${bestSan(fens[t.mistake + 1])}`);
    }
    if (t.side === 'against' && t._answerFen) {
      const l2 = wp(score(fens[t.mistake])) - wp(-score(t._answerFen));
      if (l2 > LIMIT.own) err(T, `answer ${t.answer} kostet ${l2.toFixed(1)} Prozentpunkte, Stockfish: ${bestSan(fens[t.mistake])}`);
    }
  }
  // Lücken gegenüber der Datenbank
  if (COVERAGE) {
    const dbs = TOKEN ? ['masters', 'lichess'] : ['masters'];
    if (!TOKEN) info(P, 'Spielerdatenbank übersprungen: LICHESS_TOKEN fehlt in .env.local');
    console.log(`${P}: ${theirs.size} Gegnerstellungen in ${dbs.join(' und ')} nachschlagen …`);
    for (const { set, fen, sans } of theirs.values()) {
      for (const db of dbs) {
        const j = await explorer(db, fen);
        const total = j.moves.reduce((s, m) => s + m.white + m.draws + m.black, 0);
        if (total < (db === 'masters' ? 50 : 300)) continue;
        for (const m of j.moves) {
          const share = (100 * (m.white + m.draws + m.black)) / total;
          if (share >= (db === 'masters' ? 10 : 8) && !set.has(m.san)) warn(P, `Lücke (${db === 'masters' ? 'Meister' : 'Spieler 1000–1800'}): nach ${sans.map((s, i) => (i % 2 ? s : `${i / 2 + 1}.${s}`)).join(' ')} spielt der Gegner ${m.san} in ${share.toFixed(0)} % der Partien`);
        }
      }
    }
  }
  const pr = [1, 2, 3].map((k) => p.lines.filter((l) => l.priority === k).length);
  const depth = Math.max(0, ...p.lines.map((l) => Math.ceil(l.sans.length / 2)));
  info(P, `${p.lines.length} Varianten (Pflicht ${pr[0]}, Wichtig ${pr[1]}, Vertiefung ${pr[2]}), bis Zug ${depth}, ${p.traps.length} Fallen, ${p.videos.length} Videos, schlechtester eigener Zug ${worst.toFixed(1)} Prozentpunkte`);
}

const fail = errors + (STRICT ? warnings : 0);
console.log(fail ? `${errors} Fehler, ${warnings} Warnungen` : `Alles in Ordnung${warnings ? ` (${warnings} Warnungen)` : ''}`);
process.exit(fail ? 1 : 0);
