// Wählt Eröffnungsrätsel aus der Lichess-Rätseldatenbank (CC0) für Wissenspakete aus und schreibt
// src/data/puzzles/<id>.json. Format, Auswahlregeln und Lizenz: docs/research/puzzles.md
//
// Aufruf:
//   node scripts/build-puzzles.mjs <id|datei ...> [--db <datei>] [--tags A,B] [--side white|black] [--prefer A,B|none]
//        [--max 150] [--min-rating 600] [--max-rating 2000] [--min-popularity 80] [--min-plays 100] [--out <ordner>]
//   node scripts/build-puzzles.mjs --list-tags <Text> [--db <datei>]
//
//   <id>        Paket src/data/packs/<id>.json; nutzt dessen puzzleTags und side. Gibt es das Paket nicht,
//               gelten --tags und --side.
//   --db        Rätseldatenbank, .csv.zst (wird beim Lesen entpackt, nie auf die Platte) oder .csv.
//               Standard: $LICHESS_PUZZLE_DB oder .cache/lichess_db_puzzle.csv.zst
//               Herunterladen: https://database.lichess.org/lichess_db_puzzle.csv.zst (rund 300 MB)
//   --prefer    Tags, deren Rätsel zuerst gewählt werden. Standard: die Varianten, in denen die Linien des Pakets
//               enden (über src/data/openings.json); "none" schaltet den Vorrang ab.
//   --list-tags zeigt alle OpeningTags, die den Text enthalten, mit Anzahl (zum Ausarbeiten neuer Pakete).
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import readline from 'node:readline';
import zlib from 'node:zlib';
import { Chess, normalizeMove } from 'chessops/chess';
import { makeFen, parseFen } from 'chessops/fen';
import { parseSan } from 'chessops/san';
import { makeUci, parseUci } from 'chessops/util';

export const DEFAULTS = { max: 150, minRating: 600, maxRating: 2000, minPopularity: 80, minPlays: 100 };
/** Breite der Wertungsstufen, über die die Auswahl verteilt wird */
export const BUCKET = 200;
/** So viele der besten Rätsel einer Stufe kommen für die Themenvielfalt in Frage */
export const WINDOW = 40;
/** Themen, die Länge, Phase oder Ergebnis beschreiben, aber kein taktisches Motiv */
export const META_THEMES = new Set(['short', 'long', 'veryLong', 'oneMove', 'opening', 'middlegame', 'endgame', 'master', 'masterVsMaster', 'superGM', 'crushing', 'advantage', 'equality', 'mate']);
const COLUMNS = ['PuzzleId', 'FEN', 'Moves', 'Rating', 'RatingDeviation', 'Popularity', 'NbPlays', 'Themes', 'GameUrl', 'OpeningTags'];
const TAG_RE = /^[A-Za-z0-9_-]+$/;

// ---------- CSV ----------

/** Zerlegt eine CSV-Zeile (RFC 4180; die Lichess-Datei hat keine Anführungszeichen, das ist nur Absicherung). */
export function splitCsvLine(line) {
  if (!line.includes('"')) return line.split(',');
  const out = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c !== '"') cur += c;
      else if (line[i + 1] === '"') (cur += '"'), i++;
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') out.push(cur), (cur = '');
    else cur += c;
  }
  out.push(cur);
  return out;
}

/** Spaltennummern aus der Kopfzeile; Lichess hat schon Spalten angehängt (DailyDate), deshalb nach Namen. */
export function columnIndex(headerLine) {
  const head = splitCsvLine(headerLine.replace(/^\uFEFF/, '').trim());
  const idx = {};
  for (const c of COLUMNS) {
    const i = head.indexOf(c);
    if (i < 0) throw new Error(`Spalte ${c} fehlt in der Kopfzeile der Rätseldatenbank`);
    idx[c] = i;
  }
  return idx;
}

const words = (s) => (s ?? '').trim().split(/\s+/).filter(Boolean);

/** Eine Datenzeile als Objekt. side = Farbe des Lösers: Der erste Zug in Moves ist der Zug des Gegners. */
export function parseRow(fields, idx) {
  const fen = fields[idx.FEN] ?? '';
  const turn = fen.split(' ')[1];
  return {
    id: fields[idx.PuzzleId] ?? '',
    fen,
    moves: words(fields[idx.Moves]),
    rating: Number(fields[idx.Rating]),
    rd: Number(fields[idx.RatingDeviation]),
    popularity: Number(fields[idx.Popularity]),
    plays: Number(fields[idx.NbPlays]),
    themes: words(fields[idx.Themes]),
    game: fields[idx.GameUrl] ?? '',
    tags: words(fields[idx.OpeningTags]),
    side: turn === 'w' ? 'black' : turn === 'b' ? 'white' : undefined,
  };
}

/** Liest die Datenbank Zeile für Zeile; .zst wird im Speicher entpackt. keep(zeile) filtert vor dem Zerlegen. */
export async function* readPuzzles(path, keep = () => true) {
  const file = createReadStream(path);
  let input = file;
  if (path.endsWith('.zst')) {
    if (typeof zlib.createZstdDecompress !== 'function') throw new Error(`Node ${process.version} kann zstd nicht entpacken; nötig ist Node 22.15 oder neuer`);
    input = zlib.createZstdDecompress();
    file.on('error', (e) => input.destroy(e));
    file.pipe(input);
  }
  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  let idx;
  try {
    for await (const raw of rl) {
      const line = raw.trimEnd();
      if (!line) continue;
      if (!idx) {
        idx = columnIndex(line);
        continue;
      }
      if (keep(line)) yield parseRow(splitCsvLine(line), idx);
    }
  } finally {
    rl.close();
    file.destroy();
  }
  if (!idx) throw new Error(`${path} ist leer oder keine Rätseldatenbank`);
}

// ---------- Prüfung und Filter ----------

/**
 * Prüft ein Rätsel mit chessops: gültige FEN, gerade Zahl von Zügen (Gegnerzug, dann abwechselnd bis zum
 * letzten Zug des Lösers), jeder Zug legal. Liefert die Züge in der Schreibweise der App (Rochade als
 * König-auf-Turm, e1h1; wie canonical() in src/lib/chess.ts).
 */
export function validatePuzzle(p) {
  if (!/^[A-Za-z0-9]+$/.test(p.id ?? '')) return { ok: false, why: 'PuzzleId ungültig' };
  const setup = parseFen(p.fen ?? '');
  if (setup.isErr) return { ok: false, why: `FEN ungültig (${setup.error.message})` };
  const res = Chess.fromSetup(setup.value);
  if (res.isErr) return { ok: false, why: `Stellung unmöglich (${res.error.message})` };
  const pos = res.value;
  if (!Array.isArray(p.moves) || p.moves.length < 2 || p.moves.length % 2) return { ok: false, why: `${p.moves?.length ?? 0} Züge; nötig ist eine gerade Zahl ab 2` };
  const side = pos.turn === 'white' ? 'black' : 'white';
  const moves = [];
  for (const [i, u] of p.moves.entries()) {
    const m = parseUci(u);
    const n = m && normalizeMove(pos, m);
    if (!n || !pos.isLegal(n)) return { ok: false, why: `Zug ${i + 1} (${u}) ist nicht legal` };
    moves.push(makeUci(n));
    pos.play(n);
  }
  return { ok: true, side, moves };
}

/** Passt das Rätsel zu den Tags und Qualitätsgrenzen? */
export function matches(p, opt) {
  return (
    p.tags.some((t) => opt.tags.has(t)) &&
    p.rating >= opt.minRating &&
    p.rating <= opt.maxRating &&
    p.popularity >= opt.minPopularity &&
    p.plays >= opt.minPlays
  );
}

// ---------- Auswahl ----------

/** Beliebtheit (−100…100, Abstimmung der Löser) plus ein Bonus für viele Versuche (stabilere Wertung) */
export const quality = (p) => p.popularity + 5 * Math.log10(Math.max(1, p.plays));
export const motifs = (p) => {
  const m = p.themes.filter((t) => !META_THEMES.has(t));
  return m.length ? m : ['(ohne Motiv)'];
};
const gameId = (url) => /lichess\.org\/(?:game\/)?([A-Za-z0-9]{8})/.exec(url)?.[1] ?? url;

/**
 * Wählt bis zu max Rätsel:
 * 1. Vorrang in dieser Reihenfolge: Löser spielt die Seite des Pakets und Rätsel aus einer bevorzugten Variante;
 *    Seite des Pakets; dann (nur zum Auffüllen) die Gegenseite.
 * 2. Innerhalb einer Vorrangstufe reihum über Wertungsstufen von 200 Punkten, damit jede Spielstärke etwas findet.
 * 3. In jeder Wertungsstufe aus den WINDOW besten (quality) das Rätsel, dessen Motive bisher am seltensten gewählt wurden.
 * Höchstens ein Rätsel je Partie. Ergebnis nach Wertung sortiert.
 */
export function selectPuzzles(cands, { side, max = DEFAULTS.max, prefer = new Set(), minRating = DEFAULTS.minRating, maxRating = DEFAULTS.maxRating }) {
  const tier = (p) => (p.side === side ? 0 : 2) + (prefer.size && !p.tags.some((t) => prefer.has(t)) ? 1 : 0);
  const sorted = [...cands].sort((a, b) => tier(a) - tier(b) || quality(b) - quality(a) || (a.id < b.id ? -1 : 1));
  const nBuckets = Math.max(1, Math.ceil((maxRating - minRating) / BUCKET));
  const bucketOf = (r) => Math.max(0, Math.min(nBuckets - 1, Math.floor((r - minRating) / BUCKET)));
  const usage = new Map();
  const cost = (p) => {
    const m = motifs(p);
    return m.reduce((s, t) => s + (usage.get(t) ?? 0), 0) / m.length;
  };
  const chosen = [];
  const games = new Set();
  for (let t = 0; t < 4 && chosen.length < max; t++) {
    const buckets = Array.from({ length: nBuckets }, () => []);
    for (const p of sorted) if (tier(p) === t) buckets[bucketOf(p.rating)].push(p);
    let picked = true;
    while (picked && chosen.length < max) {
      picked = false;
      for (const b of buckets) {
        if (chosen.length >= max) break;
        while (b.length && games.has(gameId(b[0].game))) b.shift();
        if (!b.length) continue;
        let best = -1;
        let bestCost = Infinity;
        for (let i = 0; i < Math.min(WINDOW, b.length); i++) {
          if (games.has(gameId(b[i].game))) continue;
          const c = cost(b[i]);
          if (c < bestCost) (bestCost = c), (best = i);
        }
        if (best < 0) continue;
        const [p] = b.splice(best, 1);
        chosen.push(p);
        games.add(gameId(p.game));
        for (const m of motifs(p)) usage.set(m, (usage.get(m) ?? 0) + 1);
        picked = true;
      }
    }
  }
  return chosen.sort((a, b) => a.rating - b.rating || (a.id < b.id ? -1 : 1));
}

// ---------- Varianten des Pakets → Tags ----------

/** Lichess-Tag aus einem Eröffnungsnamen: "Caro-Kann Defense: Advance Variation, Short" → Familie und Variante */
export function tagsOfName(name) {
  const norm = (s) => s.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ /g, '_').replace(/[^A-Za-z0-9_-]/g, '');
  const i = name.indexOf(':');
  const family = norm(i < 0 ? name : name.slice(0, i));
  const variation = i < 0 ? 'Other variations' : name.slice(i + 1).split(',')[0];
  return [family, `${family}_${norm(variation)}`];
}

/** Variantentag der tiefsten benannten Stellung jeder Linie des Pakets (Stellungsvergleich, also mit Zugumstellungen) */
export function packLineTags(pack, openings) {
  const byEpd = new Map(openings.map((o) => [o[3], o[1]]));
  const out = new Map(); // tag -> Linien
  for (const l of pack.lines ?? []) {
    const pos = Chess.default();
    let name;
    for (const s of l.sans ?? []) {
      const m = parseSan(pos, s);
      if (!m) break;
      pos.play(m);
      name = byEpd.get(makeFen(pos.toSetup(), { epd: true })) ?? name;
    }
    if (!name) continue;
    const tag = tagsOfName(name)[1];
    if (!out.has(tag)) out.set(tag, []);
    out.get(tag).push(l.id);
  }
  return out;
}

// ---------- Ausgabe ----------

/** Ein Rätsel je Zeile, damit Änderungen in Git lesbar bleiben */
export function formatPuzzleFile(meta, puzzles) {
  const head = Object.entries(meta).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n');
  return `{\n${head},\n  "puzzles": [\n${puzzles.map((p) => `    ${JSON.stringify(p)}`).join(',\n')}\n  ]\n}\n`;
}

export function toEntry(p, moves) {
  return { id: p.id, fen: p.fen, moves, rating: p.rating, themes: p.themes, side: p.side, opening: p.tags.at(-1), game: p.game };
}

const count = (arr, key) => {
  const m = {};
  for (const x of arr) for (const k of [key(x)].flat()) m[k] = (m[k] ?? 0) + 1;
  return m;
};

// ---------- Programm ----------

export function parseArgs(argv) {
  const opts = { ids: [] };
  const VALUE = { '--db': 'db', '--tags': 'tags', '--side': 'side', '--prefer': 'prefer', '--max': 'max', '--min-rating': 'minRating', '--max-rating': 'maxRating', '--min-popularity': 'minPopularity', '--min-plays': 'minPlays', '--out': 'out', '--list-tags': 'listTags', '--packs': 'packs' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = VALUE[a];
      if (!k) throw new Error(`unbekannte Option ${a}`);
      if (i + 1 >= argv.length) throw new Error(`${a} braucht einen Wert`);
      opts[k] = argv[++i];
    } else opts.ids.push(a);
  }
  for (const k of ['max', 'minRating', 'maxRating', 'minPopularity', 'minPlays']) {
    opts[k] = opts[k] === undefined ? DEFAULTS[k] : Number(opts[k]);
    if (!Number.isFinite(opts[k])) throw new Error(`--${k} muss eine Zahl sein`);
  }
  const list = (s) => (s ?? '').split(',').map((t) => t.trim()).filter(Boolean);
  opts.tags = list(opts.tags);
  opts.prefer = opts.prefer === undefined ? undefined : opts.prefer === 'none' ? [] : list(opts.prefer);
  for (const t of [...opts.tags, ...(opts.prefer ?? [])]) if (!TAG_RE.test(t)) throw new Error(`Tag ${t} ungültig`);
  if (opts.side !== undefined && !['white', 'black'].includes(opts.side)) throw new Error('--side muss white oder black sein');
  opts.db ??= process.env.LICHESS_PUZZLE_DB ?? '.cache/lichess_db_puzzle.csv.zst';
  opts.out ??= 'src/data/puzzles';
  opts.packs ??= 'src/data/packs';
  return opts;
}

/** Legt fest, was für ein Paket gesucht wird: aus dem Paket, sonst aus --tags/--side */
export function packConfig(arg, opts, openings) {
  const file = arg.endsWith('.json') ? arg : join(opts.packs, `${arg}.json`);
  const pack = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined;
  const id = pack?.id ?? basename(arg, '.json');
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error(`Paket-id ${id} ungültig`);
  const tags = pack?.puzzleTags?.length ? pack.puzzleTags : opts.tags;
  const side = pack?.side ?? opts.side;
  if (!tags.length) throw new Error(`${id}: keine puzzleTags im Paket und kein --tags`);
  if (!side) throw new Error(`${id}: Seite unbekannt; Paket fehlt, bitte --side white|black angeben`);
  const lineTags = pack && openings ? packLineTags(pack, openings) : new Map();
  const prefer = opts.prefer ?? [...lineTags.keys()];
  return { id, side, tags: new Set(tags), tagList: tags, prefer: new Set(prefer), lineTags, fromPack: Boolean(pack?.puzzleTags?.length), cands: [], invalid: [], seen: 0, tagSeen: new Map() };
}

async function listTags(opts) {
  const needle = opts.listTags.toLowerCase();
  const rows = new Map();
  for await (const p of readPuzzles(opts.db, (l) => l.toLowerCase().includes(needle))) {
    const ok = p.rating >= opts.minRating && p.rating <= opts.maxRating && p.popularity >= opts.minPopularity && p.plays >= opts.minPlays;
    for (const t of p.tags) {
      if (!t.toLowerCase().includes(needle)) continue;
      const r = rows.get(t) ?? { all: 0, white: 0, black: 0, okWhite: 0, okBlack: 0 };
      r.all++;
      r[p.side]++;
      if (ok) r[p.side === 'white' ? 'okWhite' : 'okBlack']++;
      rows.set(t, r);
    }
  }
  console.log(`Tags mit „${opts.listTags}“ (gesamt, Löser Weiß/Schwarz; davon in den Grenzen Wertung ${opts.minRating}–${opts.maxRating}, Beliebtheit ≥ ${opts.minPopularity}, ≥ ${opts.minPlays} Versuche):`);
  for (const [t, r] of [...rows].sort((a, b) => b[1].all - a[1].all)) console.log(`${String(r.all).padStart(7)} ${String(r.white).padStart(6)}/${String(r.black).padEnd(6)} ${String(r.okWhite).padStart(6)}/${String(r.okBlack).padEnd(6)} ${t}`);
  if (!rows.size) console.log('keine');
  return 0;
}

export async function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  if (!existsSync(opts.db)) {
    console.log(`Rätseldatenbank ${opts.db} fehlt. Herunterladen (rund 300 MB, CC0) von https://database.lichess.org/lichess_db_puzzle.csv.zst und mit --db angeben.`);
    return 1;
  }
  if (opts.listTags) return listTags(opts);
  if (!opts.ids.length) {
    console.log('Aufruf: node scripts/build-puzzles.mjs <id ...> [--tags A,B --side white|black] [--db datei]; Hilfe am Anfang der Datei.');
    return 1;
  }
  const openings = existsSync('src/data/openings.json') ? JSON.parse(readFileSync('src/data/openings.json', 'utf8')) : undefined;
  const packs = opts.ids.map((a) => packConfig(a, opts, openings));
  const allTags = [...new Set(packs.flatMap((p) => p.tagList))];
  console.log(`Lese ${opts.db} (${(statSync(opts.db).size / 1e6).toFixed(0)} MB) …`);
  let total = 0;
  for await (const p of readPuzzles(opts.db, (l) => (total++, allTags.some((t) => l.includes(t))))) {
    for (const k of packs) {
      if (!p.tags.some((t) => k.tags.has(t))) continue;
      k.seen++;
      for (const t of p.tags) if (k.tags.has(t)) k.tagSeen.set(t, (k.tagSeen.get(t) ?? 0) + 1);
      if (!matches(p, { ...opts, tags: k.tags })) continue;
      const v = validatePuzzle(p);
      if (!v.ok) {
        k.invalid.push(`${p.id}: ${v.why}`);
        continue;
      }
      k.cands.push({ ...p, side: v.side, moves: v.moves });
    }
  }
  console.log(`${total.toLocaleString('de-DE')} Rätsel gelesen.`);
  mkdirSync(opts.out, { recursive: true });
  let code = 0;
  for (const k of packs) {
    const own = k.cands.filter((p) => p.side === k.side).length;
    const pref = k.cands.filter((p) => p.side === k.side && p.tags.some((t) => k.prefer.has(t))).length;
    const picked = selectPuzzles(k.cands, { side: k.side, max: opts.max, prefer: k.prefer, minRating: opts.minRating, maxRating: opts.maxRating });
    const unknown = k.tagList.filter((t) => !k.tagSeen.has(t));
    const meta = {
      schema: 1,
      pack: k.id,
      side: k.side,
      tags: k.tagList,
      prefer: [...k.prefer],
      source: 'Lichess-Rätseldatenbank, https://database.lichess.org/#puzzles',
      license: 'CC0-1.0',
      credit: 'Rätsel von lichess.org',
      puzzleUrl: 'https://lichess.org/training/{id}',
      filter: { rating: [opts.minRating, opts.maxRating], minPopularity: opts.minPopularity, minPlays: opts.minPlays },
      candidates: { all: k.cands.length, ownSide: own, preferred: pref },
      generated: new Date().toISOString().slice(0, 10),
    };
    const text = formatPuzzleFile(meta, picked.map((p) => toEntry(p, p.moves)));
    const out = join(opts.out, `${k.id}.json`);
    writeFileSync(out, text);
    const kb = Buffer.byteLength(text) / 1024;
    const buckets = count(picked, (p) => `${opts.minRating + Math.floor((p.rating - opts.minRating) / BUCKET) * BUCKET}`);
    const themes = Object.entries(count(picked, motifs)).sort((a, b) => b[1] - a[1]);
    console.log(`\n${k.id} (${k.side}, Tags ${k.fromPack ? 'aus dem Paket' : 'aus --tags'}): ${k.seen} Rätsel mit passenden Tags, ${k.cands.length} in den Grenzen, davon ${own} mit Löser auf deiner Seite${k.prefer.size ? `, ${pref} aus bevorzugten Varianten` : ''}`);
    if (k.lineTags.size) console.log(`  Linien des Pakets enden in: ${[...k.lineTags].map(([t, ids]) => `${t} (${ids.length} Linien, ${k.cands.filter((p) => p.side === k.side && p.tags.includes(t)).length} Rätsel)`).join('; ')}`);
    console.log(`  → ${out}: ${picked.length} Rätsel, ${kb.toFixed(1)} KB, Wertung ${picked[0]?.rating ?? '-'}–${picked.at(-1)?.rating ?? '-'}, Gegenseite ${picked.filter((p) => p.side !== k.side).length}`);
    console.log(`  Wertungsstufen: ${Object.entries(buckets).map(([b, n]) => `${b}: ${n}`).join(', ')}`);
    console.log(`  Motive: ${themes.slice(0, 14).map(([t, n]) => `${t} ${n}`).join(', ')}`);
    console.log(`  Varianten: ${Object.entries(count(picked, (p) => p.tags.at(-1))).sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t} ${n}`).join(', ')}`);
    if (k.invalid.length) console.log(`  ${k.invalid.length} ungültige Rätsel verworfen, z. B. ${k.invalid.slice(0, 3).join('; ')}`);
    if (unknown.length) console.log(`  ! Tags ohne ein einziges Rätsel: ${unknown.join(', ')} (Schreibweise mit --list-tags prüfen)`);
    if (picked.length < opts.max) console.log(`  ! nur ${picked.length} von ${opts.max} Rätseln gefunden`);
    if (kb > 60) console.log('  ! Datei größer als 60 KB; --max verringern');
    if (!picked.length) code = 1;
  }
  return code;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main().then((c) => process.exit(c), (e) => (console.error(`Fehler: ${e.message}`), process.exit(1)));
