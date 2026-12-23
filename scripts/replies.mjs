// Liest die Antworten auf Gegnerzüge aus einer kurzen Textdatei in ein Wissenspaket ein und prüft jeden Zug.
//
// Aufruf: node scripts/replies.mjs <paket> <textdatei> [--write]
// Aufbau der Textdatei (Züge englisch wie in `sans`):
//   varianten-id
//   e3,Nf3 > Bg7 : warum            Gegnerzüge in der Endstellung > deine Antwort (a/b = beides möglich)
//   @h3 d4,Be2 > e6                 statt des Gegnerzugs h3 früher in der Variante
//   [e4 d6] exf5 > Bxf5             nach weiteren Zügen hinter der Endstellung
//   + Nf6 Bd6/Be7 O-O               dein weiterer Aufbau
//   ! Text                          was du dir merkst
import { readFileSync, writeFileSync } from 'node:fs';
import { Chess } from 'chessops/chess';
import { makeSan, parseSan } from 'chessops/san';

const [id, file, ...flags] = process.argv.slice(2);
const path = `src/data/packs/${id}.json`;
const src = readFileSync(path, 'utf8');
const pack = JSON.parse(src);
const byId = new Map(pack.lines.map((l) => [l.id, l]));
const out = new Map();
const bad = [];
let cur = null;

const play = (pos, san) => {
  const m = parseSan(pos, san);
  if (!m) return null;
  const s = makeSan(pos, m);
  pos.play(m);
  return s;
};
/** Stellung nach diesen Zügen, oder null */
const at = (sans) => {
  const pos = Chess.default();
  for (const s of sans) if (!play(pos, s)) return null;
  return pos;
};

for (const [no, raw] of readFileSync(file, 'utf8').split(/\r?\n/).entries()) {
  const t = raw.trim();
  if (!t) continue;
  const fail = (m) => bad.push(`${file.split(/[\\/]/).pop()}:${no + 1} [${cur?.id}] ${m}: ${t}`);
  if (byId.has(t)) {
    cur = { id: t, line: byId.get(t), replies: [] };
    if (out.has(t)) fail('Variante doppelt');
    out.set(t, cur);
    continue;
  }
  if (!cur) { fail('keine Variante'); continue; }
  if (t.startsWith('! ')) { cur.remember = t.slice(2); continue; }
  if (t.startsWith('+ ')) { cur.setup = t.slice(2).split(/\s+/); continue; }
  const m = /^(?:@(\S+) |\[([^\]]+)\] )?(\S+) > (\S+)(?: : (.+))?$/.exec(t);
  if (!m) { fail('nicht lesbar'); continue; }
  const [, instead, further, on, answer, why] = m;
  const r = {};
  let base = cur.line.sans;
  if (instead) {
    // der letzte passende Gegnerzug der Variante
    const me = pack.side === 'white' ? 0 : 1;
    const ply = base.findLastIndex((s, i) => s === instead && i % 2 !== me);
    if (ply < 0) { fail(`${instead} ist kein Gegnerzug der Variante`); continue; }
    r.at = ply;
    base = base.slice(0, ply);
  }
  if (further) base = [...base, ...(r.after = further.split(' '))];
  r.on = [];
  r.play = [];
  for (const o of on.split(',')) {
    const pos = at(base);
    if (!pos) { fail('Vorzüge nicht spielbar'); break; }
    const s = play(pos, o);
    if (!s) { fail(`Gegnerzug ${o} nicht möglich`); continue; }
    if (instead && s === instead) fail('gleicher Zug wie in der Variante');
    r.on.push(s);
    for (const a of answer.split('/')) {
      const p = pos.clone();
      const x = play(p, a);
      if (!x) fail(`Antwort ${a} nach ${o} nicht möglich`);
      else if (!r.play.includes(x)) r.play.push(x);
    }
  }
  if (why) r.why = why;
  cur.replies.push(r);
}
for (const l of pack.lines) if (!out.has(l.id)) bad.push(`${id}: Variante ${l.id} fehlt`);

let same = 0;
let most = 0;
for (const { line, replies, setup, remember } of out.values()) {
  delete line.replies; delete line.setup; delete line.remember;
  if (replies.length) line.replies = replies;
  if (setup) line.setup = setup;
  if (remember) line.remember = remember;
  most = Math.max(most, new Set(replies.filter((r) => r.at === undefined && !r.after).map((r) => r.play[0])).size);
  same += replies.length;
}
console.log(`${id}: ${out.size}/${pack.lines.length} Varianten, ${same} Gruppen, höchstens ${most} Antworten in einer Endstellung, ${bad.length} Fehler`);
for (const b of bad) console.log('✗', b);
if (bad.length) process.exit(1);
if (flags.includes('--write')) writeFileSync(path, JSON.stringify(pack, null, 2) + (src.endsWith('\n') ? '\n' : ''));
