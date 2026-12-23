// Vereinsstatistik für Wissenspakete: Was spielen Gegner auf Vereinsniveau in den Stellungen des Pakets?
// Fragt die Lichess-Spielerdatenbank (explorer.lichess.org/lichess) für jede Stellung, in der der Gegner am Zug
// ist (entlang aller Varianten, dazu die Endstellungen: dort zeigt die Statistik die Gegnerzüge einen Zug weiter),
// und schreibt src/data/club/<id>.json. Beschreibung: docs/research/club-stats.md
//
// Aufruf: node scripts/club-stats.mjs <id|datei ...> [--write-shares] [--ratings 1200,1400,1600,1800]
//         [--speeds blitz,rapid] [--min-share 8] [--min-games 100] [--out src/data/club] [--packs src/data/packs]
//   --write-shares  trägt den Anteil des Gegnerzugs am Abzweig jeder Variante als share ins Paket ein
//                   (nur diese Zahlen ändern sich, der Rest der Datei bleibt Zeichen für Zeichen gleich)
// Braucht LICHESS_TOKEN (Umgebung oder .env.local im aktuellen Ordner). Höchstens eine Anfrage pro Sekunde,
// bei HTTP 429 eine Minute Pause; Antworten liegen in .cache/explorer/ (löschen, um neu zu laden).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { Chess, normalizeMove } from 'chessops/chess';
import { makeFen, parseFen } from 'chessops/fen';
import { makeSan, parseSan } from 'chessops/san';
import { makeUci, parseUci } from 'chessops/util';

export const DEFAULTS = { ratings: [1200, 1400, 1600, 1800], speeds: ['blitz', 'rapid'], minShare: 8, minGames: 100, interval: 1100, pause429: 60_000 };
const RATING_GROUPS = [0, 1000, 1200, 1400, 1600, 1800, 2000, 2200, 2500];
const SPEEDS = ['ultraBullet', 'bullet', 'blitz', 'rapid', 'classical', 'correspondence'];

// ---------- Zugang ----------

/** LICHESS_TOKEN aus der Umgebung oder aus .env.local; wird nie ausgegeben */
export function loadToken(env = process.env, file = '.env.local') {
  if (env.LICHESS_TOKEN?.trim()) return env.LICHESS_TOKEN.trim();
  if (!existsSync(file)) return undefined;
  return /^LICHESS_TOKEN=(.+)$/m.exec(readFileSync(file, 'utf8'))?.[1]?.trim() || undefined;
}

export const explorerQuery = (fen, { ratings, speeds }) =>
  `lichess?variant=standard&speeds=${speeds.join(',')}&ratings=${ratings.join(',')}&fen=${encodeURIComponent(fen)}&moves=15&topGames=0&recentGames=0`;

/**
 * Holt Statistiken mit Zwischenspeicher, Abstand zwischen Anfragen und Pause bei 429.
 * fetch, sleep und now sind austauschbar, damit sich das ohne Netz testen lässt.
 */
export function createExplorer({ token, ratings = DEFAULTS.ratings, speeds = DEFAULTS.speeds, cacheDir = '.cache/explorer', fetch = globalThis.fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now, log = console.log, interval = DEFAULTS.interval, pause429 = DEFAULTS.pause429, tries = 4 }) {
  if (!token) throw new Error('LICHESS_TOKEN fehlt (Umgebung oder .env.local). Die Spielerdatenbank von Lichess braucht seit 2025 einen Zugangsschlüssel.');
  let last = -Infinity;
  const stats = { network: 0, cached: 0 };
  async function get(fen) {
    const q = explorerQuery(fen, { ratings, speeds });
    const file = join(cacheDir, `${createHash('sha1').update(q).digest('hex')}.json`);
    if (existsSync(file)) {
      stats.cached++;
      return JSON.parse(readFileSync(file, 'utf8'));
    }
    for (let t = 0; t < tries; t++) {
      const wait = last + interval - now();
      if (wait > 0) await sleep(wait);
      last = now();
      stats.network++;
      const r = await fetch(`https://explorer.lichess.org/${q}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'User-Agent': 'eroeffnungstrainer club-stats' } });
      if (r.status === 429) {
        log(`Lichess bittet um eine Pause (HTTP 429), warte ${pause429 / 1000} s …`);
        await sleep(pause429);
        last = now();
        continue;
      }
      if (r.status === 401 || r.status === 403) throw new Error(`Lichess lehnt den Zugangsschlüssel ab (HTTP ${r.status}); neuen Schlüssel mit node scripts/lichess-token.mjs speichern`);
      if (!r.ok) throw new Error(`Lichess-Spielerdatenbank: HTTP ${r.status} für ${fen}`);
      const j = await r.json();
      mkdirSync(cacheDir, { recursive: true });
      writeFileSync(file, JSON.stringify(j));
      return j;
    }
    throw new Error(`Lichess-Spielerdatenbank: nach ${tries} Versuchen keine Antwort für ${fen}`);
  }
  return { get, stats };
}

// ---------- Stellungen des Pakets ----------

const epdOf = (pos) => makeFen(pos.toSetup(), { epd: true });
const fenOf = (pos) => makeFen(pos.toSetup());
export const moveNo = (i, san) => `${Math.floor(i / 2) + 1}.${i % 2 ? '..' : ''}${san}`;
export const seq = (sans) => sans.map((s, i) => (i % 2 ? s : `${i / 2 + 1}.${s}`)).join(' ') || 'Grundstellung';

/** Spielt die Züge einer Variante; liefert Stellungen vor jedem Zug und nach dem letzten */
function walk(sans) {
  const pos = Chess.default();
  const fens = [fenOf(pos)];
  const epds = [epdOf(pos)];
  for (const [i, s] of sans.entries()) {
    const m = parseSan(pos, s);
    if (!m) throw new Error(`ungültiger Zug ${moveNo(i, s)}`);
    pos.play(m);
    fens.push(fenOf(pos));
    epds.push(epdOf(pos));
  }
  return { fens, epds };
}

/**
 * Alle Stellungen, in denen der Gegner am Zug ist, ab dem Ende von start.
 * covered: Gegnerzüge, die das Paket dort behandelt; leer = Endstellung einer Variante.
 */
export function collectPositions(pack) {
  const me = pack.side === 'black' ? 1 : 0;
  const start = pack.start?.length ?? 0;
  const positions = new Map();
  const walks = new Map();
  for (const l of pack.lines) {
    let w;
    try {
      w = walk(l.sans);
    } catch (e) {
      throw new Error(`${pack.id} / ${l.id}: ${e.message}`);
    }
    walks.set(l.id, w);
    for (let i = start; i <= l.sans.length; i++) {
      if (i % 2 === me) continue;
      const epd = w.epds[i];
      if (!positions.has(epd)) positions.set(epd, { epd, fen: w.fens[i], sans: l.sans.slice(0, i), ply: i, covered: new Set(), lines: new Set() });
      const p = positions.get(epd);
      p.lines.add(l.id);
      if (i < l.sans.length) p.covered.add(l.sans[i]);
    }
  }
  return { positions, walks, me };
}

/** Kompakte Statistik einer Stellung aus Sicht des Pakets; uci wie in der App (Rochade König-auf-Turm) */
export function summarize(fen, j, side) {
  const total = (j.white ?? 0) + (j.draws ?? 0) + (j.black ?? 0);
  const pos = Chess.fromSetup(parseFen(fen).unwrap()).unwrap();
  const moves = [];
  for (const m of j.moves ?? []) {
    const n = m.white + m.draws + m.black;
    const mv = parseSan(pos, m.san ?? '') ?? (m.uci ? parseUci(m.uci) : undefined);
    const norm = mv && normalizeMove(pos, mv);
    if (!norm || !pos.isLegal(norm)) continue;
    const mine = side === 'white' ? m.white : m.black;
    moves.push({ san: makeSan(pos, norm), uci: makeUci(norm), share: total ? round1((100 * n) / total) : 0, score: n ? round1((100 * (mine + m.draws / 2)) / n) : 0, n });
  }
  return { total, moves };
}
const round1 = (x) => Math.round(x * 10) / 10;

/** Halbzug, an dem eine Variante von ihrer Elternvariante abweicht */
export function forkPly(line, parent) {
  let i = 0;
  while (i < line.sans.length && i < parent.sans.length && line.sans[i] === parent.sans[i]) i++;
  return i;
}

/**
 * Wertet die Statistik für ein Paket aus: Anteil des Gegnerzugs am Abzweig jeder Variante, Wahrscheinlichkeit,
 * dass die ganze Variante aufs Brett kommt, häufige Gegnerzüge ohne Antwort und Gegnerzüge nach dem Ende.
 */
export function analyse(pack, collected, statsByEpd, { minShare = DEFAULTS.minShare, minGames = DEFAULTS.minGames } = {}) {
  const { positions, walks, me } = collected;
  const start = pack.start?.length ?? 0;
  const ids = new Map(pack.lines.map((l) => [l.id, l]));
  const shareOf = (epd, san) => statsByEpd.get(epd)?.moves.find((m) => m.san === san);
  const lines = [];
  for (const l of pack.lines) {
    const w = walks.get(l.id);
    const parent = l.parent ? ids.get(l.parent) : undefined;
    const row = { id: l.id, name: l.name, parent: l.parent ?? null, old: l.share };
    if (parent) {
      const f = forkPly(l, parent);
      row.fork = f;
      row.forkMove = f < l.sans.length ? moveNo(f, l.sans[f]) : undefined;
      if (f < start) row.note = 'zweigt innerhalb von start ab';
      else if (f >= l.sans.length) row.note = 'hat keine eigenen Züge';
      else if (f % 2 === me) row.note = 'zweigt mit einem eigenen Zug ab; kein Gegneranteil';
      else {
        const st = statsByEpd.get(w.epds[f]);
        const m = shareOf(w.epds[f], l.sans[f]);
        row.games = st?.total ?? 0;
        if (!st) row.note = 'keine Statistik';
        else if (st.total < minGames) row.note = `nur ${st.total} Partien`;
        else row.share = m ? m.share : 0;
      }
    }
    // Wie oft kommt die ganze Variante (ab start) aufs Brett? Produkt der Gegneranteile
    let reach = 1;
    for (let i = start; i < l.sans.length; i++) {
      if (i % 2 === me) continue;
      const m = shareOf(w.epds[i], l.sans[i]);
      if (!statsByEpd.get(w.epds[i])) { reach = undefined; break; }
      reach *= (m?.share ?? 0) / 100;
    }
    row.reach = reach === undefined ? undefined : round1(100 * reach);
    lines.push(row);
  }
  const gaps = [];
  const after = [];
  for (const p of positions.values()) {
    const st = statsByEpd.get(p.epd);
    if (!st || st.total < minGames) continue;
    for (const m of st.moves) {
      if (m.share < minShare || p.covered.has(m.san)) continue;
      (p.covered.size ? gaps : after).push({ sans: p.sans, ply: p.ply, san: m.san, share: m.share, score: m.score, games: m.n, total: st.total, lines: [...p.lines] });
    }
  }
  gaps.sort((a, b) => b.share * b.total - a.share * a.total);
  after.sort((a, b) => b.share * b.total - a.share * a.total);
  return { lines, gaps, after };
}

// ---------- share ins Paket schreiben ----------

/** Minimaler JSON-Leser, der sich die Stellen im Text merkt (für Änderungen ohne Umformatieren) */
export function spanParse(text) {
  let i = 0;
  const ws = () => {
    while (i < text.length && /\s/.test(text[i])) i++;
  };
  const fail = (msg) => {
    throw new Error(`JSON an Stelle ${i}: ${msg}`);
  };
  const str = () => {
    if (text[i] !== '"') fail('Anführungszeichen erwartet');
    const s = i++;
    while (text[i] !== '"') {
      if (i >= text.length) fail('Zeichenkette endet nicht');
      i += text[i] === '\\' ? 2 : 1;
    }
    i++;
    return JSON.parse(text.slice(s, i));
  };
  const value = () => {
    ws();
    const start = i;
    if (text[i] === '{') {
      i++;
      const props = [];
      ws();
      if (text[i] === '}') return (i++, { type: 'object', start, end: i, props });
      for (;;) {
        ws();
        const keyStart = i;
        const key = str();
        ws();
        if (text[i++] !== ':') fail('Doppelpunkt erwartet');
        const v = value();
        props.push({ key, keyStart, value: v });
        ws();
        if (text[i] === ',') { i++; continue; }
        if (text[i++] !== '}') fail('} erwartet');
        return { type: 'object', start, end: i, props };
      }
    }
    if (text[i] === '[') {
      i++;
      const items = [];
      ws();
      if (text[i] === ']') return (i++, { type: 'array', start, end: i, items });
      for (;;) {
        items.push(value());
        ws();
        if (text[i] === ',') { i++; continue; }
        if (text[i++] !== ']') fail('] erwartet');
        return { type: 'array', start, end: i, items };
      }
    }
    if (text[i] === '"') {
      const v = str();
      return { type: 'string', start, end: i, value: v };
    }
    const m = /^(-?\d+(\.\d+)?([eE][+-]?\d+)?|true|false|null)/.exec(text.slice(i, i + 64));
    if (!m) fail('Wert erwartet');
    i += m[0].length;
    return { type: 'literal', start, end: i };
  };
  const root = value();
  ws();
  if (i !== text.length) fail('Text nach dem Ende');
  return root;
}

/**
 * Setzt share-Werte (Map lineId → Zahl) in den Text eines Pakets. Vorhandene share-Werte werden ersetzt,
 * fehlende nach priority eingefügt, im Stil der Variante (einzeilig oder mehrzeilig). Alles andere bleibt gleich.
 */
export function writeShares(text, shares) {
  const root = spanParse(text);
  const linesProp = root.type === 'object' && root.props.find((p) => p.key === 'lines');
  if (!linesProp || linesProp.value.type !== 'array') throw new Error('Paket ohne lines');
  const edits = [];
  for (const obj of linesProp.value.items) {
    if (obj.type !== 'object') continue;
    const idp = obj.props.find((p) => p.key === 'id');
    const id = idp?.value.type === 'string' ? idp.value.value : undefined;
    if (!shares.has(id)) continue;
    const v = String(shares.get(id));
    const sp = obj.props.find((p) => p.key === 'share');
    if (sp) {
      edits.push({ at: sp.value.start, end: sp.value.end, text: v });
      continue;
    }
    const anchor = obj.props.find((p) => p.key === 'priority') ?? obj.props.at(-1);
    const multiline = text.slice(obj.start, obj.end).includes('\n');
    let ins = `, "share": ${v}`;
    if (multiline) {
      const lineStart = text.lastIndexOf('\n', anchor.keyStart) + 1;
      ins = `,\n${text.slice(lineStart, anchor.keyStart)}"share": ${v}`;
    }
    edits.push({ at: anchor.value.end, end: anchor.value.end, text: ins });
  }
  let out = text;
  for (const e of edits.sort((a, b) => b.at - a.at)) out = out.slice(0, e.at) + e.text + out.slice(e.end);
  // Gegenprobe: gleiches Paket, nur die share-Werte anders
  const want = JSON.parse(text);
  for (const l of want.lines) if (shares.has(l.id)) l.share = shares.get(l.id);
  if (!isDeepStrictEqual(JSON.parse(out), want)) throw new Error('share-Werte ließen sich nicht sicher eintragen; Paket unverändert');
  return out;
}

// ---------- Programm ----------

export function parseArgs(argv) {
  const o = { ids: [], writeShares: false };
  const VALUE = { '--ratings': 'ratings', '--speeds': 'speeds', '--min-share': 'minShare', '--min-games': 'minGames', '--out': 'out', '--packs': 'packs', '--cache': 'cache' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--write-shares') o.writeShares = true;
    else if (a.startsWith('--')) {
      if (!VALUE[a]) throw new Error(`unbekannte Option ${a}`);
      if (i + 1 >= argv.length) throw new Error(`${a} braucht einen Wert`);
      o[VALUE[a]] = argv[++i];
    } else o.ids.push(a);
  }
  o.ratings = o.ratings ? o.ratings.split(',').map(Number) : DEFAULTS.ratings;
  o.speeds = o.speeds ? o.speeds.split(',') : DEFAULTS.speeds;
  for (const r of o.ratings) if (!RATING_GROUPS.includes(r)) throw new Error(`--ratings: ${r} ist keine Lichess-Wertungsgruppe (${RATING_GROUPS.join(', ')})`);
  for (const s of o.speeds) if (!SPEEDS.includes(s)) throw new Error(`--speeds: ${s} unbekannt`);
  o.minShare = o.minShare === undefined ? DEFAULTS.minShare : Number(o.minShare);
  o.minGames = o.minGames === undefined ? DEFAULTS.minGames : Number(o.minGames);
  if (!Number.isFinite(o.minShare) || !Number.isFinite(o.minGames)) throw new Error('--min-share und --min-games brauchen Zahlen');
  o.out ??= 'src/data/club';
  o.packs ??= 'src/data/packs';
  o.cache ??= '.cache/explorer';
  return o;
}

export function formatClubFile(meta, positions) {
  const head = Object.entries(meta).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n');
  const body = [...positions].map(([epd, s]) => `    ${JSON.stringify(epd)}: ${JSON.stringify(s)}`).join(',\n');
  return `{\n${head},\n  "positions": {\n${body}\n  }\n}\n`;
}

/** Hauptprogramm; deps ersetzt Netz, Wartezeiten und Ausgabe in Tests */
export async function run(argv, deps = {}) {
  const log = deps.log ?? console.log;
  const o = parseArgs(argv);
  if (!o.ids.length) {
    log('Aufruf: node scripts/club-stats.mjs <id|datei ...> [--write-shares]; Hilfe am Anfang der Datei.');
    return 1;
  }
  const explorer = createExplorer({ token: deps.token ?? loadToken(deps.env ?? process.env, deps.envFile), ratings: o.ratings, speeds: o.speeds, cacheDir: o.cache, fetch: deps.fetch, sleep: deps.sleep, now: deps.now, log, interval: deps.interval, pause429: deps.pause429 });
  for (const arg of o.ids) {
    const file = arg.endsWith('.json') ? arg : join(o.packs, `${arg}.json`);
    if (!existsSync(file)) throw new Error(`Paket ${file} gibt es nicht`);
    const text = readFileSync(file, 'utf8');
    const pack = JSON.parse(text);
    const id = pack.id ?? basename(file, '.json');
    const collected = collectPositions(pack);
    log(`\n${id} (${pack.side}): ${collected.positions.size} Stellungen mit dem Gegner am Zug; Lichess ${o.ratings[0]}–${o.ratings.at(-1) + 199} (Durchschnitt beider Spieler), ${o.speeds.join(' und ')}`);
    const statsByEpd = new Map();
    for (const p of collected.positions.values()) statsByEpd.set(p.epd, summarize(p.fen, await explorer.get(p.fen), pack.side));
    const res = analyse(pack, collected, statsByEpd, o);

    const keep = [...statsByEpd].map(([epd, s]) => [epd, { n: s.total, moves: s.moves.filter((m) => m.share >= 1).slice(0, 12).map((m) => [m.san, m.uci, m.share, m.score]) }]);
    const meta = {
      schema: 1,
      pack: id,
      side: pack.side,
      source: 'Lichess-Spielerdatenbank, https://explorer.lichess.org/lichess',
      ratings: o.ratings,
      speeds: o.speeds,
      moveFields: ['san', 'uci', 'share', 'score'],
      note: 'n = Partien in der Stellung; share = Anteil des Zugs an diesen Partien in %; score = Punkte für die Seite des Pakets nach diesem Zug in %; uci mit Rochade als König-auf-Turm (e1h1); Züge unter 1 % fehlen',
      fetched: new Date().toISOString().slice(0, 10),
    };
    mkdirSync(o.out, { recursive: true });
    const outFile = join(o.out, `${id}.json`);
    writeFileSync(outFile, formatClubFile(meta, keep));
    log(`→ ${outFile} (${(Buffer.byteLength(readFileSync(outFile)) / 1024).toFixed(1)} KB)`);

    log('\nAnteil des Gegnerzugs am Abzweig (für share) und wie oft die ganze Variante vorkommt:');
    for (const r of res.lines) {
      const what = r.parent === null ? 'Stamm' : r.share !== undefined ? `${r.forkMove}: ${r.share} % von ${r.games.toLocaleString('de-DE')} Partien` : `${r.forkMove ?? '-'}: ${r.note}`;
      log(`  ${r.id.padEnd(24)} ${what}${r.reach !== undefined ? `; ganze Variante in ${r.reach} % der Partien ab start` : ''}${r.old !== undefined && r.share !== undefined && r.old !== r.share ? ` (bisher share ${r.old})` : ''}`);
    }
    log(`\nHäufige Gegnerzüge (≥ ${o.minShare} %, ab ${o.minGames} Partien) ohne Antwort im Paket:`);
    for (const g of res.gaps) log(`  nach ${seq(g.sans)}: ${moveNo(g.ply, g.san)} in ${g.share} % von ${g.total.toLocaleString('de-DE')} Partien (du holst ${g.score} %)`);
    if (!res.gaps.length) log('  keine');
    log(`\nNach dem Ende einer Variante spielt der Gegner meist (≥ ${o.minShare} %):`);
    for (const g of res.after) log(`  nach ${seq(g.sans)}: ${moveNo(g.ply, g.san)} in ${g.share} % (Variante ${g.lines.join(', ')})`);
    if (!res.after.length) log('  nichts Häufiges');

    if (o.writeShares) {
      const shares = new Map(res.lines.filter((r) => r.share !== undefined).map((r) => [r.id, r.share >= 10 ? Math.round(r.share) : r.share]));
      if (shares.size) {
        writeFileSync(file, writeShares(text, shares));
        log(`\nshare in ${file} eingetragen für ${shares.size} Varianten.`);
      } else log('\nKeine share-Werte zum Eintragen.');
    }
  }
  log(`\nAnfragen an Lichess: ${explorer.stats.network}, aus dem Zwischenspeicher: ${explorer.stats.cached}`);
  return 0;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) run(process.argv.slice(2)).then((c) => process.exit(c), (e) => (console.error(`Fehler: ${e.message}`), process.exit(1)));
