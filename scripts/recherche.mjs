// Werkzeug für den Befehl „recherche“: macht alles, wofür man kein Sprachmodell braucht.
// Ablauf und Rollen: .claude/skills/recherche/SKILL.md, Regeln für den Inhalt: docs/wissenspaket.md
//
//   node scripts/recherche.mjs geruest <id ...>        Zuggerüst aus .recherche/<id>/auftrag.json: Varianten, Antworten,
//                                                      Fallenkandidaten aus Lichess-Datenbanken und Stockfish
//   node scripts/recherche.mjs stellung <id> "<Züge>"  eine Stellung nachschlagen (Vereinsspieler, Meister, Stockfish)
//   node scripts/recherche.mjs bauen <id> [teil]       kurs*.txt + Gerüst → .recherche/<id>/<id>.json, mit Prüfung
//   node scripts/recherche.mjs einbauen <id>           fertigen Kurs in die App übernehmen: bauen, Vereinsstatistik, Aufbau-Pfeile
//                                                      prüfen und fehlende Antworten ergänzen (zusatz.json), Gesamtprüfung
//   node scripts/recherche.mjs ersetzen <id>           Korrekturen aus abnahme.txt („- alt“, darunter „+ neu“) in kurs*.txt
//   node scripts/recherche.mjs videosuche "<Text>"     YouTube durchsuchen (kurze Liste)
//   node scripts/recherche.mjs video <Adresse ...>     Titel, Kanal, Länge, Kapitel und Anfang der Beschreibung
//   node scripts/recherche.mjs untertitel <Kennung> [von-bis]  gesprochener Text mit Zeitmarken; von und bis in Minuten.
//                                                      Liest wie ein Mensch das Feld „Transkript anzeigen“ der Videoseite
//
// auftrag.json: { id, side, start: "e4 e5 Nc3", nameEn, eco: "C25 C26", varianten: 40, puzzleTags: [...],
//                 haupt: "e4 e5 Nc3 Nf6 f4 d5",
//                 wahl: { "e4 e5 Nc3 Nf6": "f4" }, teile: { "a": ["a6"], "b": ["*"] } }
//   haupt Zugfolge, der die erste Variante folgt (sonst dem häufigsten Gegnerzug)
//   wahl  legt eigene Züge fest (sonst wählt das Gerüst den bei Meistern üblichsten, den Stockfish gutheißt)
//   teile verteilt die Varianten nach dem ersten Gegnerzug hinter start auf mehrere Leiter
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Chess, normalizeMove } from 'chessops/chess';
import { makeFen, parseFen } from 'chessops/fen';
import { makeSan, makeSanAndPlay, parseSan } from 'chessops/san';
import { makeUci, parseSquare, parseUci } from 'chessops/util';
import { createExplorer, loadToken, moveNo, seq, summarize } from './club-stats.mjs';
import { launch } from './e2e/browser.mjs';

const [cmd, ...args] = process.argv.slice(2);
const DEPTH = 16;
/** Für einzelne Züge genügt eine Variante in dieser Tiefe, das geht um ein Vielfaches schneller */
const QUICK = 14;
const CORES = 4;
const dir = (id) => join('.recherche', id);
const wp = (cp) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * Math.max(-1000, Math.min(1000, cp)))) - 1);
const pct = (x) => (x >= 10 ? Math.round(x) : Math.round(x * 10) / 10);
const fenOf = (pos) => makeFen(pos.toSetup());
const epdOf = (pos) => makeFen(pos.toSetup(), { epd: true });
const posOf = (sans) => {
  const pos = Chess.default();
  for (const [i, s] of sans.entries()) {
    const m = parseSan(pos, s);
    if (!m) throw new Error(`ungültiger Zug ${moveNo(i, s)} in „${sans.join(' ')}“`);
    pos.play(m);
  }
  return pos;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const die = (t) => { console.error(`Fehler: ${t}`); process.exit(1); };

/** Nur ein Teil der Rechenkerne: Tests und Recherche sollen den PC nie auslasten. Kindprozesse erben die Grenze. */
function limitCpu() {
  if (process.platform !== 'win32') return;
  const n = Math.max(1, Math.floor(Number(process.env.NUMBER_OF_PROCESSORS) / 2) - 1);
  execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${process.pid}).ProcessorAffinity = [IntPtr]${2 ** n - 1}`]);
}

// ---------- Stockfish ----------
const EVALS = `.cache/recherche-d${DEPTH}.json`;
class Engine {
  constructor() {
    this.p = spawn(process.execPath, ['node_modules/stockfish/bin/stockfish-19-lite-single.js'], { stdio: ['pipe', 'pipe', 'ignore'] });
    let buf = '';
    this.p.stdout.on('data', (d) => {
      buf += d;
      for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) {
        const l = buf.slice(0, i).trim();
        const m = /multipv (\d+) .*score (cp|mate) (-?\d+).* pv (.+)$/.exec(l);
        if (m) this.found[m[1]] = [m[4].split(' ', 1)[0], m[2] === 'mate' ? (Number(m[3]) > 0 ? 1000 : -1000) : Number(m[3])];
        if (m?.[1] === '1') this.pv = m[4];
        if (l.startsWith('bestmove')) this.done(Object.values(this.found));
      }
    });
    this.p.stdin.write('uci\nsetoption name Hash value 64\n');
  }
  go(fen, one, depth = one ? QUICK : DEPTH) {
    this.found = {};
    return new Promise((ok) => ((this.done = ok), this.p.stdin.write(`setoption name MultiPV value ${one ? 1 : 5}\nposition fen ${fen}\ngo depth ${depth}\n`)));
  }
}
function makeEngines() {
  const evals = existsSync(EVALS) ? JSON.parse(readFileSync(EVALS, 'utf8')) : {};
  const free = [];
  const waiting = [];
  const all = [];
  /** Wie Stockfish weiterspielen würde, als Züge mit Nummern; from = Halbzüge bis zur Stellung */
  const line = async (pos, from, count = 9) => {
    if (pos.isEnd()) return '';
    const fen = fenOf(pos);
    const key = `pv|${fen}`;
    if (!evals[key]) {
      const e = await take();
      await e.go(fen, true, DEPTH);
      evals[key] = e.pv;
      give(e);
    }
    const p = pos.clone();
    return evals[key].split(' ').slice(0, count).map((u, i) => {
      const san = makeSanAndPlay(p, normalizeMove(p, parseUci(u)));
      return (from + i) % 2 === 0 || !i ? moveNo(from + i, san) : san;
    }).join(' ');
  };
  const running = new Map();
  /** Die fünf besten Züge [{ san, cp }] aus Sicht der Seite am Zug; one: nur der beste, dafür schnell */
  const best = async (pos, one = false) => {
    if (pos.isEnd()) return [];
    const fen = fenOf(pos);
    const key = one && !evals[fen] ? `1|${fen}` : fen;
    if (!evals[key]) {
      if (!running.has(key)) running.set(key, solve(fen, key, one));
      await running.get(key);
    }
    return evals[key].map(([uci, cp]) => ({ san: makeSan(pos, normalizeMove(pos, parseUci(uci))), cp }));
  };
  const take = async () => {
    const e = free.pop();
    if (e) return e;
    if (all.length < CORES) return all[all.push(new Engine()) - 1];
    return new Promise((r) => waiting.push(r));
  };
  const give = (e) => (waiting.length ? waiting.shift()(e) : free.push(e));
  const solve = async (fen, key, one) => {
    const e = await take();
    evals[key] = await e.go(fen, one);
    give(e);
  };
  const save = () => {
    // Ein anderer Lauf kann inzwischen gespeichert haben
    const now = existsSync(EVALS) ? JSON.parse(readFileSync(EVALS, 'utf8')) : {};
    // Erst daneben schreiben, dann umbenennen: Ein anderer Lauf liest nie eine halbe Datei
    writeFileSync(`${EVALS}.${process.pid}`, JSON.stringify({ ...now, ...evals }));
    try { renameSync(`${EVALS}.${process.pid}`, EVALS); } catch { rmSync(`${EVALS}.${process.pid}`, { force: true }); }
  };
  // Zwischendurch sichern, damit ein Abbruch keine Rechenzeit kostet
  const timer = setInterval(save, 30_000);
  const close = () => {
    clearInterval(timer);
    all.forEach((e) => e.p.kill());
    save();
  };
  return { best, line, close };
}

// ---------- Lichess ----------
/** Lichess möchte nur eine Anfrage zugleich, und ein Testbrowser genügt: Mehrere Läufe stellen sich hier an. Liefert die Freigabe */
const held = new Set();
const drop = (l) => { try { rmSync(l, { force: true }); } catch { /* Windows gibt die Datei gleich frei */ } };
process.on('exit', () => held.forEach(drop));
async function lock(name) {
  const LOCK = `.cache/${name}.sperre`;
  mkdirSync('.cache', { recursive: true });
  for (let since = Date.now(); ; ) {
    try {
      writeFileSync(LOCK, String(process.pid), { flag: 'wx' });
      held.add(LOCK);
      return () => (held.delete(LOCK), drop(LOCK));
    } catch {
      // Besetzt. Nur wenn der Besitzer nicht mehr läuft, räumen wir auf
      let pid = 0;
      try { pid = Number(readFileSync(LOCK, 'utf8')); } catch { since = Date.now(); }
      if (pid && Date.now() - since > 2000) {
        try { process.kill(pid, 0); } catch { drop(LOCK); }
        since = Date.now();
      }
      await sleep(100 + Math.random() * 100);
    }
  }
}
function makeBooks(side) {
  // Lichess verträgt etwa eine Anfrage je Sekunde, über beide Datenbanken und alle Läufe zusammen; sonst eine Minute Pause
  const LAST = '.cache/lichess.zeit';
  const pace = async () => {
    const free = await lock('lichess');
    const last = existsSync(LAST) ? Number(readFileSync(LAST, 'utf8')) : 0;
    const w = Math.min(1100, last + 1100 - Date.now());
    if (w > 0) await sleep(w);
    writeFileSync(LAST, String(Date.now()));
    free();
  };
  const club = createExplorer({ token: loadToken(), interval: 0, fetch: async (url, o) => { await pace(); return fetch(url, { ...o, signal: AbortSignal.timeout(20_000) }); } });
  let tail = Promise.resolve();
  const queue = (fn) => (tail = tail.catch(() => {}).then(fn));
  const masters = async (fen) => {
    const q = `masters?fen=${encodeURIComponent(fen)}&moves=15&topGames=0`;
    const file = `.cache/explorer/${createHash('sha1').update(q).digest('hex')}.json`;
    if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
    for (let t = 0; t < 4; t++) {
      await pace();
      const r = await fetch(`https://explorer.lichess.org/${q}`, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
      if (r?.status === 429) { await sleep(61_000); continue; }
      if (!r?.ok) { await sleep(3000); continue; }
      const j = await r.json();
      mkdirSync('.cache/explorer', { recursive: true });
      writeFileSync(file, JSON.stringify(j));
      return j;
    }
    throw new Error('Meisterdatenbank antwortet nicht');
  };
  const get = (db) => (pos) => queue(async () => {
    const fen = fenOf(pos);
    if (db === 'masters') return summarize(fen, await masters(fen), side);
    return summarize(fen, await club.get(fen), side);
  });
  return { club: get('club'), masters: get('masters'), stats: club.stats };
}

// ---------- Gerüst ----------
const readJob = (id) => {
  const f = join(dir(id), 'auftrag.json');
  if (!existsSync(f)) die(`${f} fehlt`);
  const j = JSON.parse(readFileSync(f, 'utf8'));
  return { varianten: 40, wahl: {}, teile: { a: ['*'] }, puzzleTags: [], ...j, start: j.start.split(' ') };
};

async function scaffold(id) {
  const t0 = Date.now();
  const job = readJob(id);
  const sf = makeEngines();
  const book = makeBooks(job.side);
  const wahl = new Map(Object.entries(job.wahl).map(([k, v]) => [epdOf(posOf(k.split(' ').filter(Boolean))), v]));
  const chosen = new Map(); // epd → eigener Zug, damit jede Stellung genau einen Zug hat
  const seen = new Set(); // Gegnerstellungen, die schon eine Variante behandelt
  const picks = [];
  const traps = [];

  /** Eigener Zug: Vorgabe, sonst der üblichste unter denen, die laut Stockfish höchstens 3 Prozentpunkte kosten */
  async function own(sans, weight, quick = false) {
    const pos = posOf(sans);
    const epd = epdOf(pos);
    if (chosen.has(epd)) return chosen.get(epd);
    const [best, m] = await Promise.all([sf.best(pos, quick), quick ? { total: 0, moves: [] } : book.masters(pos)]);
    if (!best.length) return null;
    // Während des Wartens kann dieselbe Stellung auf anderem Weg entschieden worden sein
    if (chosen.has(epd)) return chosen.get(epd);
    const top = wp(best[0].cp);
    const c = !quick && (m.total < 100 || weight >= 2) ? await book.club(pos) : { total: 0, moves: [] };
    const cost = async (san) => {
      const b = best.find((x) => x.san === san);
      if (b) return { cp: b.cp, loss: top - wp(b.cp) };
      const p = pos.clone();
      p.play(parseSan(p, san));
      const r = await sf.best(p, true);
      const cp = r.length ? -r[0].cp : p.isCheckmate() ? 1000 : 0;
      return { cp, loss: top - wp(cp) };
    };
    const share = (s, san) => s.moves.find((x) => x.san === san)?.share ?? 0;
    const names = new Set([...best.map((b) => b.san), ...m.moves.filter((x) => m.total >= 50 && x.share >= 8).map((x) => x.san), ...c.moves.filter((x) => c.total >= 200 && x.share >= 6).map((x) => x.san)]);
    const forced = wahl.get(epd);
    if (forced) names.add(forced);
    const rows = await Promise.all([...names].map(async (san) => ({ san, ...(await cost(san)), m: share(m, san), c: share(c, san) })));
    if (chosen.has(epd)) return chosen.get(epd);
    const good = rows.filter((r) => r.loss <= 3);
    const rank = (r) => (m.total >= 50 ? r.m : r.c) + (r.san === best[0].san ? 3 : 0) - r.loss;
    good.sort((a, b) => rank(b) - rank(a));
    const pick = rows.find((r) => r.san === forced) ?? (quick ? rows[0] : good[0]);
    chosen.set(epd, pick);
    if (!quick) {
      const others = good.filter((r) => r !== pick && (r.m >= 12 || r.c >= 12)).slice(0, 3);
      if (weight >= 1.5 && others.length) picks.push({ sans, weight, rows: [pick, ...others], forced: !!forced });
      for (const r of rows) if (r.c >= 6 && r.loss >= 9 && weight >= 0.7) traps.push({ side: 'against', sans: [...sans, r.san], mistake: sans.length, answer: pick.san, share: r.c, loss: r.loss, weight });
    }
    return pick;
  }

  const root = { sans: job.start, w: 100, club: 100, mas: 100, kids: null };
  let open = [root];
  let leaves = 1;
  /** Übliche Gegnerzüge einer Stellung mit deiner Antwort */
  async function answers(node, minClub, minMas) {
    const pos = posOf(node.sans);
    if (pos.isEnd()) return [];
    const [c, m] = await Promise.all([book.club(pos), book.masters(pos)]);
    node.stat = c.moves.filter((x) => x.share >= 3).slice(0, 8).map((x) => `${x.san} ${pct(x.share)}`);
    const map = new Map();
    if (c.total >= 100) for (const x of c.moves) if (x.share >= minClub) map.set(x.san, { san: x.san, c: x.share, m: 0 });
    if (m.total >= 50) for (const x of m.moves) {
      const e = map.get(x.san);
      if (e) e.m = x.share;
      else if (x.share >= minMas) map.set(x.san, { san: x.san, c: c.moves.find((y) => y.san === x.san)?.share ?? 0, m: x.share });
    }
    if (!map.size) for (const x of (await sf.best(pos)).slice(0, 2)) map.set(x.san, { san: x.san, c: 0, m: 0 });
    // Beliebte Gegnerfehler sind Kandidaten für Fallen
    if (c.total >= 200) {
      const usual = node.w >= 0.7 ? c.moves.filter((x) => x.share >= 4).slice(0, 7) : [];
      const [best, ...after] = await Promise.all([pos, ...usual.map((x) => { const p = pos.clone(); p.play(parseSan(p, x.san)); return p; })].map((p) => (usual.length ? sf.best(p, true) : [])));
      for (const [i, x] of usual.entries()) {
        const r = after[i];
        if (!r.length) continue;
        const loss = wp(best[0].cp) - wp(-r[0].cp);
        if (loss >= 9) traps.push({ side: 'for', sans: [...node.sans, x.san, r[0].san], mistake: node.sans.length, share: x.share, loss, weight: node.w });
      }
    }
    return [...map.values()].sort((a, b) => Math.max(b.c, 0.4 * b.m) - Math.max(a.c, 0.4 * a.m)).slice(0, 6);
  }
  async function expand(node) {
    node.kids = [];
    let kids = await answers(node, 8, 12);
    const strong = kids.filter((k) => k.c || k.m);
    if (strong.length) kids = strong; else kids = kids.slice(0, 1);
    const rows = await Promise.all(kids.map(async (k) => {
      const club = (node.club * k.c) / 100;
      const mas = (node.mas * k.m) / 100;
      const w = Math.max(club, 0.4 * mas);
      return { k, club, mas, w, mine: await own([...node.sans, k.san], w) };
    }));
    for (const { k, club, mas, w, mine } of rows) {
      if (!mine) continue;
      const sans = [...node.sans, k.san, mine.san];
      const epd = epdOf(posOf(sans));
      const kid = { sans, w, club, mas, share: k.c, mshare: k.m, cp: mine.cp, kids: null, again: seen.has(epd) };
      seen.add(epd);
      node.kids.push(kid);
      if (!kid.again && sans.length < job.start.length + 20) open.push(kid);
    }
    if (node.kids.length) leaves += node.kids.length - 1;
    else node.kids = null;
  }
  while (open.length && leaves < job.varianten) {
    open.sort((a, b) => b.w - a.w);
    // Mehrere Stellungen zugleich, solange noch reichlich Platz ist; am Ende einzeln, damit die Zahl der Varianten stimmt
    const batch = open.splice(0, job.varianten - leaves > 12 ? 4 : 1).filter((n) => n.w >= 0.3);
    if (!batch.length) break;
    await Promise.all(batch.map(expand));
  }

  // Baum in Varianten zerlegen: Der gewichtigste Gegnerzug führt die Variante fort, die anderen zweigen ab
  const lines = [];
  const visit = (node, line) => {
    if (!node.kids) { line.end = node; return; }
    const main = (k) => (job.haupt && `${job.haupt} `.startsWith(`${k.sans.slice(0, -1).join(' ')} `) ? 1000 : 0);
    const kids = [...node.kids].sort((a, b) => main(b) + b.w - main(a) - a.w);
    const branches = kids.slice(1).map((k) => {
      const l = { parent: line, fork: node.sans.length, share: k.share, mshare: k.mshare, w: k.w, moves: [...line.moves, `${Math.floor(node.sans.length / 2) + 1}${k.sans[node.sans.length]}`] };
      return [k, l];
    });
    visit(kids[0], line);
    for (const [k, l] of branches) (lines.push(l), visit(k, l));
  };
  const main = { parent: null, fork: job.start.length, w: 100, moves: [] };
  lines.push(main);
  visit(root, main);

  // Zu kurze Varianten mit dem häufigsten Gegnerzug verlängern; was daneben üblich ist, wird eine Antwort „statt“
  await Promise.all(lines.map(async (l) => {
    l.sans = l.end.sans;
    l.instead = [];
    // Die Hauptvariante folgt der Vorgabe bis zum Ende, sonst dem häufigsten Gegnerzug
    const lead = () => (`${job.haupt ?? ''} `.startsWith(`${l.sans.join(' ')} `) ? job.haupt.split(' ')[l.sans.length] : undefined);
    for (let i = 0; !l.end.again && (lead() || (i < 3 && (l.sans.length < 14 || l.sans.length - l.fork < 5))); i++) {
      const node = { sans: l.sans, w: l.w / (i + 2) };
      const kids = await answers(node, 8, 15);
      const first = kids.findIndex((k) => k.san === lead());
      if (first > 0) kids.unshift(...kids.splice(first, 1));
      if (!kids.length || !(kids[0].c || kids[0].m)) break;
      const mine = await own([...l.sans, kids[0].san], Math.min(node.w, 1.4));
      if (!mine) break;
      const next = [...l.sans, kids[0].san, mine.san];
      for (const k of kids.slice(1)) {
        const a = await own([...l.sans, k.san], node.w, true);
        if (a) l.instead.push({ at: l.sans.length, on: k.san, play: a.san });
      }
      l.sans = next;
      l.end = { ...l.end, sans: next, cp: mine.cp };
    }
    const kids = l.end.again ? [] : await answers(l.end, 5, 12);
    l.replies = [];
    const mine = await Promise.all(kids.map((k) => own([...l.sans, k.san], 0, true)));
    kids.forEach((k, i) => mine[i] && l.replies.push({ on: k.san, play: mine[i].san }));
    l.stat = l.end.stat ?? [];
  }));
  await Promise.all(lines.map(async (l) => { l.next = l.end.again ? '' : await sf.line(posOf(l.sans), l.sans.length); }));
  sf.close();
  console.log(`  ${id}: fertig gerechnet nach ${Math.round((Date.now() - t0) / 1000)} s`);

  const ids = new Set();
  const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
  lines.forEach((l, i) => {
    l.no = `L${i + 1}`;
    let s = l.parent ? l.moves.map(slug).join('-') : 'hauptvariante';
    for (let n = 2; ids.has(s); n++) s = `${s.replace(/-\d+$/, '')}-${n}`;
    ids.add((l.id = s));
    l.prio = l.w >= 10 ? 1 : l.w >= 3 ? 2 : 3;
  });
  const part = (l) => {
    const first = l.sans[job.start.length];
    const e = Object.entries(job.teile);
    return (e.find(([, v]) => v.includes(first)) ?? e.find(([, v]) => v.includes('*')) ?? e[0])[0];
  };
  const uniq = [...new Map(traps.sort((a, b) => b.weight * b.share - a.weight * a.share).map((t) => [epdOf(posOf(t.sans.slice(0, t.mistake + 1))), t])).values()]
    .filter((t, _, all) => all.filter((x) => part(x) === part(t)).indexOf(t) < (Object.keys(job.teile).length > 1 ? 14 : 24));
  const out = {
    id,
    lines: lines.map((l) => ({ no: l.no, id: l.id, parent: l.parent?.no ?? null, teil: part(l), sans: l.sans, fork: l.fork, share: l.parent ? pct(l.share) : undefined, mshare: l.mshare && pct(l.mshare), reach: pct(l.w), prio: l.prio, cp: l.end.cp, again: l.end.again || undefined, next: l.next, instead: l.instead, replies: l.replies, stat: l.stat })),
    traps: uniq.map((t, i) => ({ no: `F${i + 1}`, teil: part({ sans: t.sans }), ...t, share: pct(t.share), loss: Math.round(t.loss) })),
    picks,
  };
  writeFileSync(join(dir(id), 'geruest.json'), JSON.stringify(out));
  const group = (rs) => [...Map.groupBy(rs, (r) => r.play)].map(([p, xs]) => `${xs.map((x) => x.on).join(',')} > ${p}`).join(' | ');
  const cp = (x) => `${x >= 0 ? '+' : ''}${(x / 100).toFixed(1)}`;
  for (const t of Object.keys(job.teile)) {
    const rows = [
      `# ${id}, Teil ${t}: Zuggerüst (Lichess 1200–1999 Blitz/Schnellschach, Meister, Stockfish Tiefe ${DEPTH}; Bewertung aus deiner Sicht)`,
      `Start: ${seq(job.start)}`,
      '',
      '## Eigene Züge mit üblicher Alternative (gewählt steht vorn; M = Meister, V = Verein)',
      ...picks.filter((p) => part({ sans: [...p.sans] }) === t || p.sans.length <= job.start.length).sort((a, b) => b.weight - a.weight).slice(0, 25).map((p) => `${seq(p.sans)}: ${p.rows.map((r) => `${r.san} (M ${pct(r.m)}, V ${pct(r.c)}, ${cp(r.cp)})`).join(' | ')}`),
      '',
      '## Varianten: Nr. ←Eltern | Anteil am Abzweig (V/M) | ganze Variante in % | Priorität | ab Abzweig | Bewertung',
      ...out.lines.filter((l) => l.teil === t || l.no === 'L1').flatMap((l) => [
        `${l.no}${l.parent ? ` ←${l.parent}` : ''} | ${l.parent ? `${l.share}/${l.mshare ?? 0}` : 'Stamm'} | ${l.reach} | P${l.prio} | ${l.sans.slice(l.fork).map((s, i) => (((l.fork + i) % 2 === 0 || !i) ? moveNo(l.fork + i, s) : s)).join(' ')}${l.again ? ' → geht in eine andere Variante über' : ''} | ${cp(l.cp)}`,
        ...(l.instead.length ? [`   unterwegs: ${l.instead.map((r) => `${moveNo(r.at, r.on)} > ${r.play}`).join(' | ')}`] : []),
        ...(l.replies.length ? [`   danach: ${l.stat.join(', ')} | Antworten: ${group(l.replies)}`] : []),
        ...(l.next ? [`   Stockfish weiter: ${l.next}`] : []),
      ]),
      '',
      '## Fallenkandidaten (for = Gegner macht den Fehler, against = du; Anteil im Verein, Verlust in Prozentpunkten)',
      ...out.traps.filter((x) => x.teil === t).map((x) => `${x.no} ${x.side} ${x.share} % −${x.loss}: ${seq(x.sans.slice(0, x.mistake))} ${moveNo(x.mistake, x.sans[x.mistake])}?${x.side === 'for' ? ` ${x.sans[x.mistake + 1]}` : ` richtig: ${x.answer}`}`),
    ];
    writeFileSync(join(dir(id), `geruest-${t}.txt`), rows.join('\n') + '\n');
  }
  console.log(`${id}: ${lines.length} Varianten, ${uniq.length} Fallenkandidaten, ${book.stats.network} neue Vereinsanfragen; ${Object.keys(job.teile).map((t) => join(dir(id), `geruest-${t}.txt`)).join(', ')}`);
}

async function lookup(id, text) {
  const job = readJob(id);
  const pos = posOf(text.replace(/\d+\.+\s*/g, '').split(/\s+/).filter(Boolean));
  const book = makeBooks(job.side);
  const sf = makeEngines();
  const sign = (pos.turn === 'white') === (job.side === 'white') ? 1 : -1;
  const [c, m, s, next] = await Promise.all([book.club(pos), book.masters(pos), sf.best(pos), sf.line(pos, (pos.fullmoves - 1) * 2 + (pos.turn === 'white' ? 0 : 1))]);
  sf.close();
  const row = (x) => x.moves.slice(0, 8).map((y) => `${y.san} ${pct(y.share)} %`).join(', ');
  console.log(`Verein (${c.total}): ${row(c)}\nMeister (${m.total}): ${row(m)}\nStockfish, deine Sicht: ${s.map((x) => `${x.san} ${((sign * x.cp) / 100).toFixed(2)}`).join(', ')}\nWeiter: ${next}`);
}

// ---------- Text → Paket ----------
/** Woher Züge und Bewertungen jedes Kurses kommen */
const SOURCES = [
  { title: 'Lichess-Eröffnungsbuch: Spielerdatenbank (Blitz und Schnellschach, Wertung 1200–1999) und Meisterdatenbank', url: 'https://lichess.org/analysis#explorer', license: 'CC0 1.0' },
  { title: 'lichess-org/chess-openings (Namen und ECO-Codes)', url: 'https://github.com/lichess-org/chess-openings', license: 'CC0 1.0' },
  { title: 'Stockfish 19 (Bewertung aller eigenen Züge und Fallen)', url: 'https://stockfishchess.org/', license: 'GPL-3.0' },
];
const ROLES = { N: ['knight', 'Springer'], B: ['bishop', 'Läufer'], R: ['rook', 'Turm'], Q: ['queen', 'Dame'], K: ['king', 'König'] };
const NAMES = { Springer: 'knight', Läufer: 'bishop', Turm: 'rook', Dame: 'queen', König: 'king', Bauer: 'pawn' };
/** Passt eine Erklärung zur Stellung? Prüft nur grob, ob Figur, Bauer und Feld zusammenpassen; liefert Hinweise */
function odd(text, pos, played) {
  const out = [];
  const board = pos.board;
  const at = (sq) => board.get(parseSquare(sq));
  const pieces = (color, role) => [...board.pieces(color, role)];
  const seen = (san) => played.some((x) => x.replace(/[+#]/, '') === san);
  for (const [, code] of text.matchAll(/`([^`]+)`/g)) for (const raw of code.split(/[\s,/]+/)) {
    const m = /^(?:\d+\.)?(\.{2,3}|…)?(O-O-O|O-O|([NBRQK])?([a-h])?([1-8])?(x)?([a-h][1-8])(=[NBRQ])?)[+#!?]*$/.exec(raw);
    if (!m) { if (/\S/.test(raw) && raw !== '…') out.push(`\`${raw}\` ist kein Zug`); continue; }
    const color = m[1] ? 'black' : 'white';
    const san = m[2];
    if (seen(san) || /^\d/.test(raw)) continue; // mit Zugnummer: Rückblick auf eine andere Abzweigung
    const say = (why) => out.push(`\`${raw}\`: ${why}`);
    if (san.startsWith('O-O')) {
      const rook = parseSquare((san === 'O-O' ? 'h' : 'a') + (color === 'white' ? '1' : '8'));
      if (!pos.castles.castlingRights.has(rook)) say('diese Rochade geht nicht (mehr)');
      continue;
    }
    const to = m[7];
    const target = at(to);
    const up = color === 'white' ? 1 : -1;
    if (m[3]) {
      const [role, name] = ROLES[m[3]];
      let own = pieces(color, role);
      if (role === 'bishop') own = own.filter((q) => ((q & 7) + (q >> 3)) % 2 === ((parseSquare(to) & 7) + (parseSquare(to) >> 3)) % 2);
      if (!own.length) say(`${color === 'white' ? 'Weiß' : 'Schwarz'} hat dafür keinen ${name === 'Dame' ? 'Zug, die Dame ist weg' : name}`);
      else if (target?.color === color && target.role === role && own.length === 1) say(`${name} steht schon dort`);
    } else {
      const files = m[6] ? [m[4]] : [to[0]];
      const ok = pieces(color, 'pawn').some((q) => files.includes('abcdefgh'[q & 7]) && ((to[1] - 1) - (q >> 3)) * up > 0);
      if (!ok) say(target?.role === 'pawn' && target.color === color ? 'der Bauer steht schon dort' : 'kein Bauer kann dorthin');
      else if (!m[6] && pieces(color === 'white' ? 'black' : 'white', 'pawn').some((q) => 'abcdefgh'[q & 7] === to[0] && (q >> 3) === to[1] - 1)) say('dort steht ein gegnerischer Bauer');
    }
  }
  for (const [, name, sq] of text.matchAll(/(Springer|Läufer|Turm|Dame|König|Bauer)n?s? (?:auf |von )?([a-h][1-8])\b/g)) if (at(sq)?.role !== NAMES[name]) out.push(`„${name} ${sq}“: dort steht ${at(sq) ? 'etwas anderes' : 'nichts'}`);
  return [...new Set(out)];
}

const ticked = (t) => t.split(/(`[^`]*`)/).map((x, i) => (i % 2 ? x : x.replace(/(?<![\w.…])((?:\d+\.(?:\.\.)?|\.\.\.)?(?:O-O-O|O-O|[NBRQK][a-h]?[1-8]?x?[a-h][1-8][+#]?|[a-h]x[a-h][1-8][+#]?)|(?:\d+\.(?:\.\.)?|\.\.\.)[a-h][1-8])(?![\w-])/g, '`$1`'))).join('');

/** „Auf `...X` spielst du `Y`“: Geht Y dann überhaupt, und was kostet es laut Stockfish? */
async function claims(text, pos, me, sf) {
  const out = [];
  const turn = pos.turn;
  for (const part of text.split(/(?<=[.;:!?])\s+|,\s+(?=(?:auf|gegen|nach) `)/i)) {
    const toks = [...part.matchAll(/`(\.{3})?([^`.\s]+)`/g)].map((m) => ({ mine: !!m[1] === (me === 'black'), san: m[2], dots: m[1] ?? '' }));
    const k = toks.findIndex((t) => t.mine);
    const theirs = k < 0 ? [] : toks.slice(0, k).filter((t) => !t.mine);
    if (!/^(auf|gegen|nach|spielt|kommt|schlägt|nimmt)\b/i.test(part.trim()) || turn === me) continue;
    for (const t of theirs) {
      const a = parseSan(pos, t.san);
      if (!a) continue;
      const p = pos.clone();
      p.play(a);
      const mine = [toks[k], ...(toks[k + 1]?.mine && / oder /.test(part) ? [toks[k + 1]] : [])];
      for (const y of mine) {
        const b = parseSan(p, y.san);
        if (!b) { out.push(`nach \`${t.dots}${t.san}\` geht \`${y.dots}${y.san}\` nicht`); continue; }
        claims.count = (claims.count ?? 0) + 1;
        const best = await sf.best(p, true);
        if (!best.length) continue;
        const q = p.clone();
        q.play(b);
        const r = await sf.best(q, true);
        const loss = wp(best[0].cp) - wp(r.length ? -r[0].cp : q.isCheckmate() ? 1000 : 0);
        if (loss > 6) out.push(`nach \`${t.dots}${t.san}\` kostet \`${y.dots}${y.san}\` ${Math.round(loss)} Prozentpunkte, besser ${best[0].san}`);
      }
    }
  }
  return out;
}

async function build(id, only) {
  const job = readJob(id);
  const g = JSON.parse(readFileSync(join(dir(id), 'geruest.json'), 'utf8'));
  const me = job.side === 'black' ? 1 : 0;
  const lines = new Map(g.lines.map((l) => [l.no, { ...l }]));
  const files = readdirSync(dir(id)).filter((f) => /^kurs(-[a-z]+)?\.txt$/.test(f) && (!only || f === `kurs-${only}.txt` || f === 'kurs.txt')).sort();
  if (!files.length) die(`keine kurs*.txt in ${dir(id)}`);
  const head = { idee: [], quelle: [], video: [], falle: [] };
  const drop = new Set();
  const bad = [];
  for (const f of files) {
    let cur = null;
    for (const [n, raw] of readFileSync(join(dir(id), f), 'utf8').split(/\r?\n/).entries()) {
      const t = raw.trim();
      if (!t || t.startsWith('#')) continue;
      const fail = (m) => bad.push(`${f}:${n + 1} ${m}: ${t.slice(0, 80)}`);
      if (t.startsWith('==')) {
        const [no, name, prio, danger] = t.slice(2).split('|').map((x) => x.trim());
        cur = lines.get(no) ?? null;
        if (!cur) { fail('Variante gibt es im Gerüst nicht'); continue; }
        if (cur.name) fail('Variante doppelt');
        Object.assign(cur, { name, notes: [], why: {}, own: null });
        if (!name) fail('Name fehlt');
        if (prio) cur.prio = Number(prio.replace(/^P/, ''));
        if (danger) cur.danger = true;
        continue;
      }
      const m = /^([^:]+?):\s*(.+)$/.exec(t);
      if (!m) { fail('nicht lesbar'); continue; }
      const key = m[1];
      // Züge ohne `…` auszeichnen; bei „falle“, „idee“ und „video“ nur im Text am Ende, nicht in Titel und Zugfolge
      const cut = ['falle', 'idee', 'video'].includes(key) ? m[2].lastIndexOf('|') + 1 : 0;
      const val = /^(plan|merke|kurz|falle|idee|video|\d.*)$/.test(key) ? m[2].slice(0, cut) + ticked(m[2].slice(cut)) : m[2];
      if (key === 'weg') { drop.add(val); continue; }
      if (key === 'neu') {
        const [no, parent, sans] = val.split('|').map((x) => x.trim());
        const mv = (sans ?? '').replace(/\d+\.+\s*/g, '').split(/\s+/).filter(Boolean);
        const p = lines.get(parent);
        if (!/^N\d+$/.test(no) || !p || !mv.length) { fail('Form: neu: N1 | L3 | ganze Zugfolge'); continue; }
        try { posOf(mv); } catch (e) { fail(e.message); continue; }
        let k = 0;
        while (p.sans[k] === mv[k] && k < mv.length) k++;
        lines.set(no, { no, id: `${p.id === 'hauptvariante' ? '' : `${p.id}-`}${mv.slice(k, k + 1).join('').toLowerCase().replace(/[^a-z0-9]/g, '')}-${no.toLowerCase()}`, parent, teil: /^kurs-([a-z]+)\.txt$/.exec(f)?.[1] ?? p.teil, sans: mv, fork: k, prio: 3, instead: [], replies: [] });
        continue;
      }
      if (['name', 'kurz', 'raetsel'].includes(key)) { head[key] = val; continue; }
      if (key in head && Array.isArray(head[key])) { head[key].push({ v: val.split('|').map((x) => x.trim()), fail }); continue; }
      if (!cur) { fail('gehört zu keiner Variante'); continue; }
      if (key === 'plan') cur.plan = val;
      else if (key === 'merke') cur.remember = val;
      else if (key === 'aufbau') cur.setup = val.split(/\s+/);
      else if (key === 'grund') cur.accept = val;
      else if (key === 'warum') {
        const w = /^(\S+)\s*=\s*(.+)$/.exec(val);
        w ? (cur.why[w[1]] = w[2]) : fail('Form: warum: Bg7 = Text');
      } else if (key === 'antwort') {
        const w = /^(?:\[([^\]]+)\] )?(\S+) > (\S+)(?: : (.+))?$/.exec(val);
        if (!w) { fail('Form: antwort: h3,d3 > Bg7 : Text'); continue; }
        (cur.own ??= []).push({ ...(w[1] && { after: w[1].split(' ') }), on: w[2].split(','), play: w[3].split('/'), ...(w[4] && { why: w[4] }) });
      } else {
        const w = /^(\d+)\.(\.\.)?\s*(\S+)$/.exec(key);
        if (!w) { fail('unbekanntes Feld'); continue; }
        const ply = (Number(w[1]) - 1) * 2 + (w[2] ? 1 : 0);
        if (cur.sans[ply] !== w[3]) { fail(`dort steht ${cur.sans[ply] ? moveNo(ply, cur.sans[ply]) : 'kein Zug'}`); continue; }
        cur.notes.push({ ply, text: val });
      }
    }
  }
  const part = [...lines.values()].filter((l) => (!only || l.teil === only || l.no === 'L1') && !drop.has(l.no));
  if (only) {
    for (const l of part) if (l.no === 'L1' && l.teil !== only) { l.name ??= 'Hauptvariante'; l.plan ??= 'Steht im anderen Teil.'; }
    if (Object.keys(job.teile).length > 1) {
      head.name ??= 'Teil';
      head.kurz ??= 'Steht im anderen Teil.';
      while (head.idee.length < 5) head.idee.push({ v: [`Platzhalter ${head.idee.length + 1}`, 'Steht im anderen Teil.'] });
    }
  }
  // Zugumstellungen: Text und Antworten kommen aus der Variante, in die sie übergehen
  const epds = new Map(part.map((l) => [l.no, l.sans.map((_, i) => epdOf(posOf(l.sans.slice(0, i + 1))))]));
  for (const l of part.filter((x) => x.again)) {
    const end = epds.get(l.no).at(-1);
    const same = part.filter((x) => x !== l && !x.again).map((x) => ({ x, i: epds.get(x.no).indexOf(end) })).filter((y) => y.i >= 0);
    if (!same.length) { bad.push(`${l.no}: Umstellung ohne Ziel, plan und antwort selbst schreiben oder weglassen`); continue; }
    l.plan ??= `Zugumstellung: Ab hier spielst du wie in „${same[0].x.name}“.`;
    l.replies = [];
    for (const { x, i } of same) for (const r of [{ on: x.sans[i + 1], play: x.sans[i + 2] }, ...x.instead.filter((r) => r.at === i + 1)]) if (r.on && r.play && !l.replies.some((q) => q.on === r.on)) l.replies.push({ on: r.on, play: r.play });
  }
  for (const l of part) for (const k of ['name', 'plan']) if (!l[k]) bad.push(`${l.no}: ${k} fehlt`);
  const extraFile = join(dir(id), 'zusatz.json');
  const extra = existsSync(extraFile) ? JSON.parse(readFileSync(extraFile, 'utf8')) : {};
  const parentOf = (l) => { let p = l.parent; while (p && drop.has(p)) p = lines.get(p).parent; return p ? lines.get(p).id : null; };
  const replies = (l) => {
    const out = [];
    const add = (r) => {
      const same = out.find((x) => x.at === r.at && String(x.after) === String(r.after) && x.play[0] === r.play[0] && x.why === r.why);
      same ? same.on.push(...r.on) : out.push(r);
    };
    for (const r of l.own ?? l.replies.map((r) => ({ on: [r.on], play: [r.play] }))) add({ ...r, on: [...r.on], ...(!r.why && l.why?.[r.play[0]] && { why: l.why[r.play[0]] }) });
    // Gerüst: höchstens vier verschiedene Antworten (Farben) je Stellung
    const keep = l.own ? [...out] : out.slice(0, 4);
    // Von „einbauen“ ergänzt: seltene Gegnerzüge, gegen die der Aufbauzug schlecht wäre
    for (const x of extra[l.id] ?? []) {
      if (keep.some((r) => r.on.includes(x.on))) continue;
      const same = keep.find((r) => r.play[0] === x.play && !r.why && !r.after);
      same ? same.on.push(x.on) : keep.push({ on: [x.on], play: [x.play] });
    }
    out.length = 0;
    out.push(...keep);
    // Auch unterwegs höchstens vier Farben je Stellung; das Gerüst nennt die häufigsten Gegnerzüge zuerst
    for (const r of l.instead) {
      const tones = new Set(out.filter((x) => x.at === r.at).map((x) => x.play[0]));
      if (tones.size < 4 || tones.has(r.play)) add({ on: [r.on], play: [r.play], at: r.at });
    }
    return out;
  };
  const pack = {
    schema: 1, id, name: head.name ?? '', nameEn: job.nameEn, side: job.side, origin: 'kuratiert', start: job.start, eco: job.eco.split(' '),
    puzzleTags: head.raetsel ? head.raetsel.split(/\s+/) : job.puzzleTags,
    summary: head.kurz ?? '',
    ideas: head.idee.map(({ v: [title, ...x] }) => ({ title, text: x.join('|') })),
    lines: part.map((l) => ({
      id: l.id, name: l.name ?? '', parent: parentOf(l), sans: l.sans, priority: l.prio, ...(l.share !== undefined && { share: l.share }), ...(l.danger && { danger: true }),
      ...(l.accept && { accept: [...Array(l.sans.length).keys()].filter((i) => i % 2 === me && i >= l.fork).map((ply) => ({ ply, why: l.accept })) }),
      notes: (l.notes ?? []).sort((a, b) => a.ply - b.ply), plan: l.plan ?? '', ...((r) => r.length && { replies: r })(replies(l)), ...(l.setup && { setup: l.setup }), ...(l.remember && { remember: l.remember }),
    })),
    traps: [], videos: [], sources: [...SOURCES, ...head.quelle.map(({ v: [title, url] }) => ({ title, url, ...(/wiki(books|pedia)\.org/.test(url) ? { license: 'CC BY-SA 4.0' } : { license: 'nur verlinkt' }) }))], updated: new Date().toISOString().slice(0, 10),
  };
  const tid = (s) => s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  for (const { v, fail } of head.falle) {
    if (/^F\d+$/.test(v[0])) {
      const t = g.traps.find((x) => x.no === v[0]);
      if (!t) { fail('Falle gibt es im Gerüst nicht'); continue; }
      pack.traps.push({ id: tid(v[1]), name: v[1], side: t.side, sans: t.sans, mistake: t.mistake, ...(t.answer && { answer: t.answer }), text: v.slice(2).join('|') });
    } else {
      const sans = (v[2] ?? '').replace(/\d+\.+\s*/g, '').split(/\s+/);
      const mistake = sans.findIndex((s) => s.endsWith('?'));
      if (!['for', 'against'].includes(v[0]) || mistake < 0) { fail('Form: falle: for | Name | Züge mit ? hinter dem Fehler | Text (bei against vor dem Text noch die richtige Antwort)'); continue; }
      const own = v[0] === 'against';
      pack.traps.push({ id: tid(v[1]), name: v[1], side: v[0], sans: sans.map((s) => s.replace('?', '')), mistake, ...(own && { answer: v[3] }), text: v.slice(own ? 4 : 3).join('|') });
    }
  }
  for (const { v: [url, lang, on, ...about], fail } of head.video) {
    const o = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url.replace(/&t=.*/, ''))}`, { signal: AbortSignal.timeout(15_000) }).then((r) => (r.ok ? r.json() : null), () => null);
    if (!o) { fail('Video nicht abrufbar'); continue; }
    const ls = (on ?? '').split(/[\s,]+/).filter(Boolean).map((x) => lines.get(x)?.id ?? fail(`Variante ${x} gibt es nicht`)).filter((x) => typeof x === 'string');
    pack.videos.push({ url, title: o.title, channel: o.author_name, lang, about: about.join('|'), ...(ls.length && { lines: ls }) });
  }
  const file = join(dir(id), `${id}.json`);
  writeFileSync(file, JSON.stringify(pack, null, 2) + '\n');
  for (const b of bad) console.log('✗', b);
  // Vorhandenes Prüfprogramm; Hinweise (·) weglassen, das spart dem Leiter Text
  let odds = 0;
  const sf = makeEngines();
  for (const l of part) for (const [what, text, n] of [['plan', l.plan, l.sans.length], ['merke', l.remember, l.sans.length], ...(l.notes ?? []).map((x) => [`Notiz ${moveNo(x.ply, l.sans[x.ply])}`, x.text, x.ply + 1])]) {
    if (!text) continue;
    const pos = posOf(l.sans.slice(0, n));
    const found = [...odd(text, pos, l.sans), ...(what === 'plan' ? await claims(text, pos, job.side, sf) : [])];
    for (const o of found) (odds++, console.log(`? ${l.no} ${what}: ${o}`));
  }
  // Die App zeigt höchstens vier Farben je Stellung und nach einem Schach keine Aufbau-Pfeile
  for (const [i, l] of part.entries()) {
    const tones = Map.groupBy(pack.lines[i].replies ?? [], (r) => `${r.at ?? ''} ${r.after ?? ''}`);
    for (const rs of tones.values()) if (new Set(rs.map((r) => r.play[0])).size > 4) (odds++, console.log(`? ${l.no} antwort: mehr als vier verschiedene Antworten in einer Stellung`));
    if (l.setup && /[+]$/.test(l.sans.at(-1))) (odds++, console.log(`? ${l.no} aufbau: weglassen, die Variante endet mit Schach`));
  }
  // Aufbau-Pfeile: Steht die Figur schon dort oder kann sie gar nicht hin?
  for (const l of part) for (const raw of (l.setup ?? []).flatMap((x) => x.split('/'))) {
    const mark = `\`${job.side === 'black' ? '...' : ''}${raw}\``;
    const pos = posOf(l.sans);
    const why = l.sans.some((x, i) => i % 2 === (job.side === 'black' ? 1 : 0) && x.replace(/[+#]/, '') === raw) && odd(mark, pos, []).length ? [`${mark}: schon gespielt`] : /^[a-h]?x|^[NBRQK][a-h1-8]?x/.test(raw) ? [] : odd(mark, pos, []);
    for (const o of why) (odds++, console.log(`? ${l.no} aufbau: ${o}`));
  }
  sf.close();
  const r = spawnSync(process.execPath, ['scripts/check-pack.mjs', file, '--engines', String(CORES)], { encoding: 'utf8' });
  const res = (r.stdout + r.stderr).split('\n').filter((x) => x.trim() && !/^(· .*akzeptiert|Stockfish: )/.test(x));
  console.log(res.slice(0, 60).join('\n'));
  const words = part.reduce((s, l) => s + (l.plan ?? '').split(/\s+/).length, 0);
  console.log(`${part.length} Varianten, Plan im Schnitt ${Math.round(words / part.length)} Wörter; ${bad.length} Formfehler, ${odds} Hinweise (?), ${claims.count ?? 0} Antworten in Plänen nachgerechnet; Paket: ${file}`);
  process.exitCode = bad.length || r.status ? 1 : 0;
}

/** Kurs in die App übernehmen. Ergänzt Antworten, bis kein Aufbau-Pfeil mehr einen schlechten Zug zeigt */
async function install(id) {
  const run = (...a) => { const r = spawnSync(process.execPath, a, { encoding: 'utf8', maxBuffer: 1e8 }); return { ok: r.status === 0, text: r.stdout + r.stderr }; };
  const made = join(dir(id), `${id}.json`);
  const target = `src/data/packs/${id}.json`;
  const extraFile = join(dir(id), 'zusatz.json');
  const put = async () => {
    const log = console.log;
    console.log = () => {};
    await build(id);
    console.log = log;
    if (process.exitCode) die(`${id} hat noch Fehler: node scripts/recherche.mjs bauen ${id}`);
    const p = JSON.parse(readFileSync(made, 'utf8'));
    const club = `src/data/club/${id}.json`;
    writeFileSync(target, JSON.stringify(p, null, 2) + '\n');
    // Anteile am Abzweig aus der Vereinsstatistik; alles kommt aus dem Zwischenspeicher, nur neue Stellungen werden gefragt
    const free = await lock('lichess');
    const r = run('scripts/club-stats.mjs', id, '--write-shares');
    free();
    if (!r.ok || !existsSync(club)) die(r.text.slice(-600));
  };
  await put();
  for (let round = 1; round <= 5; round++) {
    const { text } = run('scripts/check-setup.mjs', id);
    const rows = [...text.matchAll(/^✗ \S+ \/ (\S+): Nach (\S+)(?: \(([\d.]+) %\))? .*; besser: (.*)$/gm)].map((m) => ({ line: m[1], on: m[2], often: Number(m[3] ?? 0), best: m[4].split(' | ').map((x) => ({ cp: parseInt(x, 10), play: x.split(' ')[1] })) }));
    console.log(`Runde ${round}: ${text.split('\n')[0]}`);
    if (!rows.length) { for (const l of text.split('\n').filter((x) => x.startsWith('·'))) console.log(l.slice(0, 200)); break; }
    const extra = existsSync(extraFile) ? JSON.parse(readFileSync(extraFile, 'utf8')) : {};
    const pack = JSON.parse(readFileSync(target, 'utf8'));
    for (const r of rows.sort((a, b) => b.often - a.often)) {
      const now = (pack.lines.find((l) => l.id === r.line).replies ?? []).filter((x) => x.at === undefined && !x.after).map((x) => x.play[0]).concat((extra[r.line] ?? []).map((x) => x.play));
      // Lieber eine Antwort, die es dort schon gibt, wenn sie fast so gut ist
      const usual = r.best.find((b) => now.includes(b.play) && wp(r.best[0].cp) - wp(b.cp) <= 4);
      if (!usual && new Set(now).size >= 4) continue;
      (extra[r.line] ??= []).push({ on: r.on, play: (usual ?? r.best[0]).play });
    }
    writeFileSync(extraFile, JSON.stringify(extra, null, 1) + '\n');
    await put();
  }
  const r = run('scripts/check-pack.mjs', id);
  console.log(r.text.trim().split('\n').filter((x) => !/^· .*akzeptiert/.test(x)).slice(0, 30).join('\n'));
  process.exitCode = r.ok ? 0 : 1;
}

/** Korrekturen des Kopfes: je Paar „- alter Text“ und „+ neuer Text“, \n steht für einen Zeilenumbruch. Danach ist die Datei leer */
function replaceAll(id) {
  const files = readdirSync(dir(id)).filter((f) => /^kurs(-[a-z]+)?\.txt$/.test(f)).map((f) => join(dir(id), f));
  const texts = files.map((f) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n'));
  const list = join(dir(id), 'abnahme.txt');
  const open = [];
  let old = null;
  let n = 0;
  for (const l of readFileSync(list, 'utf8').split(/\r?\n/)) {
    if (l.startsWith('- ')) old = l.slice(2).replace(/\\n/g, '\n');
    else if (l.startsWith('+') && old !== null) {
      const hits = texts.map((t) => t.split(old).length - 1);
      const sum = hits.reduce((a, b) => a + b, 0);
      if (sum !== 1) (open.push(`- ${old.replace(/\n/g, '\\n')}`, l), console.log(`${sum}x gefunden: ${old.slice(0, 90)}`));
      else { const i = hits.indexOf(1); texts[i] = texts[i].replace(old, () => l.slice(2).replace(/\\n/g, '\n')); n++; }
      old = null;
    }
  }
  files.forEach((f, i) => writeFileSync(f, texts[i]));
  writeFileSync(list, open.join('\n'));
  console.log(`${n} ersetzt, ${open.length / 2} offen`);
}

// ---------- YouTube ----------
const page = (url) => fetch(url, { headers: { 'Accept-Language': 'en', 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(20_000) }).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`))));
const embedded = (html, name) => {
  const at = html.indexOf(`${name} = {`);
  if (at < 0) return null;
  const from = html.indexOf('{', at);
  let depth = 0;
  let str = false;
  for (let i = from; i < html.length; i++) {
    const c = html[i];
    if (str) { if (c === '\\') i++; else if (c === '"') str = false; continue; }
    if (c === '"') str = true;
    else if (c === '{') depth++;
    else if (c === '}' && !--depth) return JSON.parse(html.slice(from, i + 1));
  }
  return null;
};
async function searchVideos(text) {
  const j = embedded(await page(`https://www.youtube.com/results?search_query=${encodeURIComponent(text)}`), 'ytInitialData');
  const found = [];
  const dig = (x) => {
    if (!x || typeof x !== 'object' || found.length >= 12) return;
    if (x.videoRenderer?.videoId) {
      const v = x.videoRenderer;
      found.push(`${v.videoId} | ${v.title?.runs?.[0]?.text} | ${v.ownerText?.runs?.[0]?.text} | ${v.lengthText?.simpleText ?? '?'} | ${v.shortViewCountText?.simpleText ?? ''}`);
      return;
    }
    for (const y of Object.values(x)) dig(y);
  };
  dig(j);
  console.log(found.length ? found.join('\n') : 'Nichts gefunden (YouTube liefert keine Liste); nimm die Websuche.');
}
async function videoInfo(urls) {
  for (const u of urls) {
    const vid = /([\w-]{11})(?:[?&].*)?$/.exec(u)?.[1];
    try {
      const p = embedded(await page(`https://www.youtube.com/watch?v=${vid}`), 'ytInitialPlayerResponse');
      const d = p?.videoDetails;
      if (!d) { console.log(`${u}: keine Angaben abrufbar`); continue; }
      const text = d.shortDescription.split('\n');
      const marks = text.filter((l) => /\b\d{1,2}:\d{2}\b/.test(l)).slice(0, 25);
      console.log(`https://www.youtube.com/watch?v=${vid} | ${d.title} | ${d.author} | ${Math.round(d.lengthSeconds / 60)} min | ${p.microformat?.playerMicroformatRenderer?.publishDate?.slice(0, 10) ?? ''}\n  ${text.filter((l) => l.trim() && !/https?:|\b\d{1,2}:\d{2}\b/.test(l)).join(' ').slice(0, 350)}${marks.length ? `\n  Kapitel: ${marks.map((m) => m.trim().slice(0, 70)).join(' ; ')}` : ''}`);
    } catch (e) {
      console.log(`${u}: ${e.message}`);
    }
  }
}

/** Gesprochener Text eines Videos, in Blöcken von etwa einer halben Minute; liegt danach in .recherche/videos */
async function transcript(id, range) {
  const file = join('.recherche', 'videos', `${id}.txt`);
  if (!existsSync(file)) {
    limitCpu();
    await lock('youtube');
    const b = await launch({ port: 9700 + (process.pid % 200) });
    let raw = '';
    try {
      await b.goto(`https://www.youtube.com/watch?v=${id}`);
      const click = (re) => `(() => { const x = [...document.querySelectorAll('button')].find((e) => ${re}.test((e.innerText || e.ariaLabel || '').trim())); x?.click(); return !!x; })()`;
      // Cookie-Hinweis: Unnötiges ablehnen
      await b.until(click('/^(Alle ablehnen|Reject all)$/i'), 5000).catch(() => {});
      await b.until(`!!document.querySelector('#description-inline-expander #expand')`, 15000);
      await b.ev(`(document.querySelector('video')?.pause(), document.querySelector('#description-inline-expander #expand').click(), true)`);
      const open = await b.until(click('/^(Transkript anzeigen|Show transcript)$/i'), 6000).catch(() => false);
      if (open) raw = await b.until(`(() => { const p = [...document.querySelectorAll('ytd-engagement-panel-section-list-renderer[visibility="ENGAGEMENT_PANEL_VISIBILITY_EXPANDED"]')].find((x) => /\\d:\\d\\d/.test(x.innerText) && x.innerText.length > 300); return p?.innerText; })()`, 12000).catch(() => '');
    } finally {
      await b.close();
    }
    const blocks = [];
    let at = 0;
    for (const l of raw.split('\n').map((x) => x.trim()).filter(Boolean)) {
      const t = /^(?:(\d+):)?(\d{1,2}):(\d{2})$/.exec(l);
      if (t) { at = (t[1] ?? 0) * 3600 + t[2] * 60 + +t[3]; continue; }
      if (/^(\d+ (Stunden?|Minuten?|Sekunden?|hours?|minutes?|seconds?)[, ]*)+$/i.test(l) || /^(Transkript|Transcript|Im Transkript suchen|Search transcript|Kapitel \d+:.*|Chapter \d+:.*)$/i.test(l)) continue;
      if (!blocks.length || at - blocks.at(-1).at >= 30) blocks.push({ at, text: l });
      else blocks.at(-1).text += ` ${l}`;
    }
    if (!blocks.length) { console.log(`${id}: keine Untertitel abrufbar`); return; }
    mkdirSync(join('.recherche', 'videos'), { recursive: true });
    writeFileSync(file, blocks.map((x) => `${x.at}s ${x.text.replace(/\[[^\]]*\] ?/g, '').replace(/\s+/g, ' ')}`).join('\n') + '\n');
  }
  const rows = readFileSync(file, 'utf8').trim().split('\n');
  const sec = (r) => parseInt(r, 10);
  const [from, to] = range ? range.split('-').map((x) => Number(x) * 60) : [0, Infinity];
  let out = '';
  for (const r of rows.filter((r) => sec(r) >= from - 29 && sec(r) < to)) {
    if (out.length + r.length > 9000) { out += `… weiter mit: untertitel ${id} ${Math.floor(sec(r) / 60)}-${Math.ceil(sec(rows.at(-1)) / 60) + 1}\n`; break; }
    out += `${r}\n`;
  }
  console.log(`${id}, ${Math.round(sec(rows.at(-1)) / 60)} min, automatisch erkannter Text (Züge oft verhört):\n${out.trim()}`);
}

if (cmd === 'geruest' && args.length) { limitCpu(); for (const id of args) await scaffold(id); }
else if (cmd === 'stellung' && args.length === 2) { limitCpu(); await lookup(...args); }
else if (cmd === 'bauen' && args.length) { limitCpu(); await build(...args); }
else if (cmd === 'einbauen' && args.length) { limitCpu(); for (const id of args) await install(id); }
else if (cmd === 'ersetzen' && args.length === 1) replaceAll(args[0]);
else if (cmd === 'videosuche' && args.length) await searchVideos(args.join(' '));
else if (cmd === 'video' && args.length) await videoInfo(args);
else if (cmd === 'untertitel' && /^[\w-]{11}$/.test(args[0] ?? '')) await transcript(...args);
else die('Aufruf: node scripts/recherche.mjs geruest|stellung|bauen|einbauen|ersetzen|videosuche|video|untertitel …; Hilfe am Anfang der Datei');
process.exit();
