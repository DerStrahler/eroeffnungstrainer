// Oberflächentest der Spielmodi (Sparring, Fallen-Training) auf der Vorführseite modes.html.
//
//   npx vite --port 5183 --strictPort          (in einem zweiten Fenster)
//   node scripts/e2e/modes.mjs [--url http://localhost:5183/modes.html] [--out e2e-out/modes] [--port 9343] [--sizes 1280,375]
//
// Spielt ganze Partien mit richtigen Zügen und absichtlichen Fehlern, beide Arten von Fallen (gelöst und nicht gelöst),
// mit dem weißen und dem schwarzen Testpaket. Prüft dabei in jedem Bild (requestAnimationFrame), dass eine richtig
// gezogene Figur nie zurückspringt, dass abgelehnte Züge sichtbar stehen bleiben, die Brettstellung im Rückblick und
// die Ergebnisse der Rückmeldungen. Bildschirmfotos landen im Ausgabeordner.
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Chess } from 'chessops/chess';
import { makeFen } from 'chessops/fen';
import { parseSan } from 'chessops/san';
import { makeSquare } from 'chessops/util';
import { launch } from './browser.mjs';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const URL = opt('--url', 'http://localhost:5183/modes.html');
const OUT = opt('--out', 'e2e-out/modes');
const PORT = Number(opt('--port', 9343));
const SIZES = opt('--sizes', '1280,375').split(',').map(Number);
/** nur Szenarien, deren Name das enthält (für schnelle Wiederholungen) */
const ONLY = opt('--only', '');
mkdirSync(OUT, { recursive: true });

const PACKS = {
  white: JSON.parse(readFileSync('tests/fixtures/pack-modes.json', 'utf8')),
  black: JSON.parse(readFileSync('tests/fixtures/pack-modes-black.json', 'utf8')),
};

// ---------- Schach im Test ----------
function posAfter(sans) {
  const p = Chess.default();
  for (const s of sans) p.play(parseSan(p, s));
  return p;
}
/** UCI zum Anklicken; Rochade als Königszug */
function clickUci(sans, san) {
  const p = posAfter(sans);
  const m = parseSan(p, san);
  if (!m) throw new Error(`Zug ${san} nach ${sans.join(' ')} ungültig`);
  let to = makeSquare(m.to);
  if (san.startsWith('O-O')) to = `${san === 'O-O-O' ? 'c' : 'g'}${to[1]}`;
  return makeSquare(m.from) + to;
}
const ROLE = { pawn: 'pawn', knight: 'knight', bishop: 'bishop', rook: 'rook', queen: 'queen', king: 'king' };
/** Erwartete Figurenstellung als { e4: 'white pawn' } */
function pieces(sans) {
  const p = posAfter(sans);
  const m = {};
  for (const sq of p.board.occupied) {
    const pc = p.board.get(sq);
    m[makeSquare(sq)] = `${pc.color} ${ROLE[pc.role]}`;
  }
  return m;
}
/** Repertoirezug im Paket; mit Bossvariante bevorzugt aus ihr */
function expectedSan(pack, played, target) {
  const ls = pack.lines.filter((l) => l.sans.length > played.length && played.every((s, i) => l.sans[i] === s));
  const t = ls.find((l) => l.id === target);
  return (t ?? ls.sort((a, b) => a.priority - b.priority)[0])?.sans[played.length];
}

// ---------- Hilfen in der Seite ----------
const HELPERS = `
window.__map = () => {
  const b = document.querySelector('.study-board cg-board'); if (!b) return null;
  const r = b.getBoundingClientRect(), s = r.width / 8;
  const black = !!document.querySelector('.study-board .cg-wrap.orientation-black');
  const m = {};
  for (const p of b.querySelectorAll('piece')) {
    if (p.classList.contains('ghost') || p.classList.contains('fading')) continue;
    const q = p.getBoundingClientRect();
    let f = Math.floor((q.x + q.width / 2 - r.x) / s), k = Math.floor((q.y + q.height / 2 - r.y) / s);
    if (black) { f = 7 - f; k = 7 - k; }
    if (f < 0 || f > 7 || k < 0 || k > 7) continue;
    m['abcdefgh'[f] + (8 - k)] = [...p.classList].filter((c) => ['white','black','pawn','knight','bishop','rook','queen','king'].includes(c)).join(' ');
  }
  return m;
};
window.__state = () => {
  const el = document.querySelector('.study'); if (!el) return null;
  const d = el.dataset;
  return { phase: d.phase, sans: d.sans ? d.sans.split(' ') : [], turn: d.turn, live: d.live, boss: d.boss, at: d.at === undefined ? undefined : +d.at, ok: d.ok,
    head: el.querySelector('.study-info h2')?.textContent, notes: [...el.querySelectorAll('.study-info .note')].map((n) => n.textContent),
    arrows: el.querySelectorAll('.study-board svg.cg-shapes g > *, .study-board svg.cg-custom-svgs g > *').length,
    card: document.querySelector('.trap-card')?.className ?? null };
};
window.__sample = (from, to) => {
  const frames = []; let on = true; const t0 = performance.now();
  const tick = () => {
    if (!on) return;
    const m = window.__map() || {}; const el = document.querySelector('.study');
    const n = el ? (el.classList.contains('traprun') ? +el.dataset.at : (el.dataset.sans ? el.dataset.sans.split(' ').length : 0)) : 0;
    frames.push({ t: performance.now() - t0, from: m[from] || null, to: m[to] || null, n, phase: el?.dataset.phase });
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  window.__stop = () => { on = false; return frames; };
};
true`;

// ---------- Ablauf ----------
const fails = [];
const log = (...a) => console.log(...a);
const check = (cond, msg) => {
  if (!cond) {
    fails.push(msg);
    console.log('  ✗', msg);
  } else console.log('  ✓', msg);
};
let b;
let W = 1280;
let shotNo = 0;
const shot = async (name) => {
  await b.sleep(350);
  const f = join(OUT, `${W}-${String(++shotNo).padStart(2, '0')}-${name}.png`);
  await b.shot(f, true);
  return f;
};
const state = () => b.ev('window.__state()');
/** Echter Tastendruck mit Tastencode, damit der Browser auch Tab und Enter auf Knöpfen ausführt */
const VK = { Enter: 13, Tab: 9, ArrowLeft: 37, ArrowRight: 39, ' ': 32 };
async function realKey(key, shift = false) {
  const base = { key, code: key === ' ' ? 'Space' : key, windowsVirtualKeyCode: VK[key], nativeVirtualKeyCode: VK[key], modifiers: shift ? 8 : 0 };
  const text = key === 'Enter' ? '\r' : key === ' ' ? ' ' : undefined;
  await b.send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...base, ...(text ? { text, unmodifiedText: text } : {}) });
  await b.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
  await b.sleep(150);
}
const focused = () => b.ev(`document.activeElement?.tagName === 'BUTTON' ? document.activeElement.textContent.trim() : '(' + document.activeElement?.tagName + ')'`);
async function open(q) {
  await b.goto(`${URL}?${q}`);
  await b.ev(HELPERS);
  await b.until('!!document.querySelector(".study-board cg-board piece")');
}

/**
 * Brett vorher in die Mitte scrollen: Chessground merkt sich die Lage des Bretts und aktualisiert sie erst beim
 * Scroll-Ereignis. Scrollt b.move und klickt sofort, treffen die Klicks sonst die falschen Felder.
 */
async function steady() {
  await b.ev(`document.querySelector('.study-board cg-board').scrollIntoView({ block: 'center' })`);
  await b.sleep(150);
}

/** Spielt einen Zug und prüft Bild für Bild. kind: right = muss stehen bleiben, wrong = bleibt stehen und gleitet zurück */
async function play(uci, kind, untilN) {
  const from = uci.slice(0, 2), to = uci.slice(2, 4);
  const piece = (await b.ev('window.__map()'))[from];
  await b.ev(`window.__sample(${JSON.stringify(from)}, ${JSON.stringify(to)})`);
  await steady();
  await b.move(uci);
  if (kind === 'right') {
    // bis zum nächsten Gegnerzug, zum Ende oder höchstens 2,5 s
    await b.until(`(() => { const s = window.__state(); return s.phase === 'done' || (s.at ?? s.sans.length) >= ${untilN}; })()`, 2500).catch(() => null);
    await b.sleep(200);
  } else {
    await b.sleep(kind === 'alt' ? 1700 : 1300);
    // Unter Last kann die Seite kurz stehen: dann bis zu 3 s auf die Rückkehr warten. Bleibt sie aus, meldet es die Prüfung unten.
    await b.until(`window.__map()[${JSON.stringify(from)}] === ${JSON.stringify(piece)}`, 3000).catch(() => null);
  }
  // Mindestens zwei weitere Bilder abwarten: Hält die Seite beim ersten Mal kurz an, fehlte sonst das Ende der Bewegung
  await b.ev('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))');
  const frames = await b.ev('window.__stop()');
  const arrive = frames.findIndex((f) => f.to === piece && !f.from);
  if (arrive < 0) {
    // Verlauf zusammengefasst: Zeit, Startfeld, Zielfeld, Halbzug, Phase
    const seen = frames.filter((x, i) => !i || ['from', 'to', 'n', 'phase'].some((k) => x[k] !== frames[i - 1][k])).map((x) => `${Math.round(x.t)}ms ${x.from ?? '–'}/${x.to ?? '–'} ${x.n} ${x.phase}`);
    return `${uci}: Figur ${piece} kam nie auf ${to} an [${seen.join(' | ')}, Ende ${Math.round(frames.at(-1)?.t ?? 0)}ms]`;
  }
  if (kind === 'right') {
    for (const f of frames.slice(arrive)) {
      if (untilN !== null && f.n >= untilN) break;
      if (f.to !== piece || f.from) return `${uci}: Figur sprang bei ${f.t.toFixed(0)} ms (auf ${from}: ${f.from}, auf ${to}: ${f.to})`;
    }
    return null;
  }
  const left = frames.findIndex((f) => !f.from);
  const back = frames.findIndex((f, i) => i > arrive && (f.to !== piece || f.from));
  if (back < 0) return `${uci}: abgelehnter Zug glitt nicht zurück`;
  // gemessen ab dem Verlassen des Startfelds; bei einem Schlagzug steht die geschlagene Figur sofort wieder da,
  // deshalb liegt der Wert etwas unter der Wartezeit von 600 ms (bzw. 1200 ms bei einem gleich guten Zug)
  const stood = frames[back].t - frames[left].t;
  const min = kind === 'alt' ? 1050 : 500;
  if (stood < min) return `${uci}: abgelehnter Zug stand nur ${stood.toFixed(0)} ms`;
  log(`    (${uci} stand ${stood.toFixed(0)} ms, ${frames.length} Bilder)`);
  return null;
}

async function boardIs(sans, what) {
  await b.sleep(450);
  const got = await b.ev('window.__map()');
  const want = pieces(sans);
  const diff = [...new Set([...Object.keys(got), ...Object.keys(want)])].filter((k) => got[k] !== want[k]);
  check(!diff.length, `${what}: Brett zeigt die Stellung nach ${sans.length} Halbzügen${diff.length ? ` (Abweichung ${diff.map((k) => `${k}:${got[k]}≠${want[k]}`).join(', ')})` : ''}`);
}

/**
 * Eine Sparringpartie. mistakes: { [ply]: [falscher UCI, …] } — der erste ist der Fehler, weitere werden in der
 * Korrekturphase gespielt und müssen abgelehnt werden.
 */
async function sparring({ side, mode = 'sparring', line, seed, mistakes = {}, giveUpAfter, name, review, keyboardEnd = false }) {
  if (ONLY && !name.includes(ONLY)) return null;
  log(`\n▶ Sparring ${name} (${W} px)`);
  const pack = PACKS[side];
  await open(`pack=${side}&mode=${mode}&seed=${seed}${line ? `&line=${line}` : ''}`);
  const s0 = await state();
  const target = mode === 'boss' ? pack.lines.find((l) => l.name === s0.boss)?.id : line;
  if (mode === 'boss') {
    check(!!target && pack.lines.find((l) => l.id === target).danger === true, `Boss wird am Start genannt: „${s0.boss}“`);
    await shot(`${side}-boss-start`);
  }
  const done = [];
  let own = 0;
  for (let guard = 0; guard < 60; guard++) {
    const s = await b.until(`(() => { const s = window.__state(); return s && s.live === '1' && (s.phase === 'done' || (s.turn === 'me' && (s.phase === 'play' || s.phase === 'fix'))) ? s : null; })()`, 8000);
    if (s.phase === 'done') break;
    if (giveUpAfter !== undefined && own >= giveUpAfter) {
      await b.press('Aufgeben');
      break;
    }
    const ply = s.sans.length;
    const san = expectedSan(pack, s.sans, target);
    const right = clickUci(s.sans, san);
    if (mistakes[ply] && s.phase === 'play') {
      const [wrong, ...again] = mistakes[ply];
      const e = await play(wrong, 'wrong', null);
      check(!e, `Fehlzug ${wrong} bei Halbzug ${ply} bleibt stehen und gleitet zurück${e ? `: ${e}` : ''}`);
      const f = await b.until(`(() => { const s = window.__state(); return s.phase === 'fix' ? s : null; })()`, 20000);
      const txt = f.notes.join(' | ');
      check(/auch in Ordnung|kostet \d+ Prozentpunkte|nicht dein Repertoirezug/.test(txt), `Meldung zum Fehlzug: „${txt}“`);
      check(f.arrows > 0, 'Pfeil zeigt den Repertoirezug');
      done.push({ ply, wrong, right, txt });
      if (Object.keys(mistakes).length && done.length === 1) await shot(`${side}-${mode}-fehler`);
      for (const w of again) {
        const e2 = await play(w, 'wrong', null);
        check(!e2, `zweiter Fehlzug ${w} in der Korrektur wird abgelehnt${e2 ? `: ${e2}` : ''}`);
        await b.until(`window.__state().phase === 'fix'`, 5000);
      }
    }
    if (review === ply && s.phase === 'play') {
      // Eigener Zug, dann sofort mit der Pfeiltaste zurück: Der Gegner wartet, bis du wieder in der Partie bist
      await steady();
      await b.move(right);
      await realKey('ArrowLeft');
      await b.sleep(1500);
      const r1 = await state();
      check(r1.live === '0' && r1.sans.length === ply + 1 && r1.head === 'Rückblick', `Pfeil links während der Partie: Rückblick, Gegner wartet (${r1.sans.length} Halbzüge, live ${r1.live}, „${r1.head}“)`);
      await boardIs(r1.sans.slice(0, ply), 'Rückblick einen Halbzug zurück');
      await realKey('ArrowLeft');
      await boardIs(r1.sans.slice(0, ply - 1), 'Rückblick zwei Halbzüge zurück');
      await realKey('ArrowRight');
      await realKey('ArrowRight');
      const r2 = await b.until(`(() => { const s = window.__state(); return s.sans.length >= ${ply + 2} || s.phase === 'done' ? s : null; })()`, 3000).catch(() => null);
      check(!!r2 && r2.live === '1', 'nach Pfeil rechts geht die Partie weiter, der Gegner zieht');
      if (r2) await boardIs(r2.sans, 'Brett wieder in der aktuellen Stellung');
      own++;
      continue;
    }
    const e = await play(right, 'right', ply + 2);
    check(!e, `${san} (Halbzug ${ply}) springt nicht zurück${e ? `: ${e}` : ''}`);
    own++;
  }
  const end = await b.until(`(() => { const s = window.__state(); return s.phase === 'done' ? s : null; })()`, 5000);
  await b.sleep(200);
  const res = await b.ev('window.__results');
  check(res.length === 1, `genau eine Rückmeldung (${res.length})`);
  const r = res.at(-1);
  log('    Ergebnis:', JSON.stringify({ ...r, misses: r.misses.map((m) => `${m.playedSan}/${m.expectedSan}@${m.ply}${m.loss !== undefined ? ` ${m.loss.toFixed(1)}` : ''}`) }));
  const ended = pack.lines.find((l) => l.id === r.lineId);
  check(!!ended, `lineId ${r.lineId} gibt es im Paket`);
  if (giveUpAfter === undefined) {
    check(r.finished === true && ended && ended.sans.join(' ') === end.sans.join(' '), 'Partie endet genau am Ende der Variante');
    const plan = await b.ev(`({ text: document.querySelector('.study-info .note.good')?.textContent ?? '', rows: document.querySelectorAll('.study-info .replies li').length, arrows: document.querySelectorAll('.study-board svg.cg-shapes line').length })`);
    if (ended?.replies || ended?.setup) check(plan.rows === (ended.replies?.length ?? 0) && plan.arrows > 0, `Auswertung zeigt die Antworten der Variante (${plan.rows}) mit ${plan.arrows} Pfeilen`);
    else check(!!ended && plan.text === shown(ended.plan), `Plan der Variante steht in der Auswertung: „${plan.text}“`);
  } else check(r.finished === false, 'Aufgeben meldet finished: false');
  if (target) check(r.lineId === target, `lineId ist die gewählte Variante ${target}`);
  check(r.boss === (mode === 'boss'), `boss: ${r.boss}`);
  check(r.misses.length === done.length, `${done.length} Fehler gemeldet`);
  for (const [i, d] of done.entries()) {
    const m = r.misses[i];
    check(m && m.ply === d.ply && m.played === d.wrong && clickUci(m.line, m.expectedSan) === d.right && m.epd === posFen(m.line), `Fehler ${i + 1}: Stellung, erwarteter und gespielter Zug stimmen`);
  }
  const plain = (await b.ev(`document.querySelector('.study-info').innerText`)).replace(/\s+/g, ' ');
  check(/im Repertoire geblieben|aus dem Repertoire gespielt|vom Repertoire abgewichen|keinen eigenen Zug/.test(plain), 'Auswertung nennt, wie lange du im Repertoire geblieben bist');
  await shot(`${side}-${mode}-ende`);
  const n = end.sans.length;
  if (keyboardEnd) {
    // nur Tastatur: Fokus liegt auf „Noch eine Partie“, Pfeiltasten blättern, Enter startet neu
    check((await focused()) === 'Noch eine Partie', `Fokus nach Partieende auf „Noch eine Partie“ (${await focused()})`);
    await realKey('ArrowLeft');
    await realKey('ArrowLeft');
    await boardIs(end.sans.slice(0, n - 2), 'Pfeil links zweimal');
    await realKey('ArrowRight');
    await boardIs(end.sans.slice(0, n - 1), 'Pfeil rechts einmal');
    await realKey('ArrowRight');
    await realKey('ArrowRight');
    await boardIs(end.sans, 'Pfeil rechts bis zum Ende (und nicht darüber hinaus)');
    check((await focused()) === 'Noch eine Partie', 'Pfeiltasten verschieben den Fokus nicht');
    await realKey('Enter');
    await b.sleep(400);
    const s2 = await state();
    check(s2.phase === 'play' && s2.sans.length < 2 && (await b.ev('window.__results.length')) === 1, `Enter startet eine neue Partie (${s2.phase}, ${s2.sans.length} Halbzüge)`);
    // mit Schwarz zieht der Gegner nach etwa 0,7 s; erst danach die Stellung vergleichen
    const s3 = side === 'black' ? await b.until(`(() => { const s = window.__state(); return s.sans.length >= 1 ? s : null; })()`, 3000) : s2;
    await boardIs(s3.sans, 'neue Partie nach Enter');
    return r;
  }
  // Rückblick: zwei Züge zurück, einer vor
  await b.press('← Zug zurück');
  await b.press('← Zug zurück');
  await boardIs(end.sans.slice(0, n - 2), 'Rückblick zwei zurück');
  await b.press('Zug vor →');
  await boardIs(end.sans.slice(0, n - 1), 'Rückblick einen vor');
  await b.key('ArrowRight');
  await boardIs(end.sans, 'Rückblick mit Pfeiltaste ans Ende');
  return r;
}
/** EPD wie in der App: FEN ohne Zugzähler */
const posFen = (sans) => makeFen(posAfter(sans).toSetup(), { epd: true });
const FIG = { K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘' };
/** Text so, wie die App ihn zeigt: Züge in Backticks mit Figurensymbolen */
const shown = (t) => t.replace(/`([^`]+)`/g, (_, m) => m.replace(/[KQRBN]/g, (c) => FIG[c]).replace(/O/g, '0'));

/** Fallen-Training */
async function trapRun({ side, id, moves, expect, name, solution = false }) {
  if (ONLY && !name.includes(ONLY)) return;
  log(`\n▶ Falle ${name} (${W} px)`);
  const pack = PACKS[side];
  const trap = pack.traps.find((t) => t.id === id);
  await open(`pack=${side}&mode=${id}`);
  const task = trap.side === 'for' ? trap.mistake + 1 : trap.mistake;
  // Takt beim Vorspielen messen
  const times = [];
  let last = -1;
  const t0 = Date.now();
  while (Date.now() - t0 < task * 900 + 3000) {
    const s = await state();
    if (s.at !== last) {
      times.push([s.at, Date.now()]);
      last = s.at;
    }
    if (s.phase === 'task') break;
    await b.sleep(40);
  }
  const s = await state();
  check(s.phase === 'task' && s.at === task, `Züge bis zur Aufgabe laufen von selbst ab (Halbzug ${s.at} von ${task})`);
  const gaps = times.slice(1).map(([, t], i) => t - times[i][1]).slice(1);
  const avg = gaps.reduce((a, x) => a + x, 0) / Math.max(1, gaps.length);
  check(avg > 480 && avg < 800, `Takt beim Vorspielen ${avg.toFixed(0)} ms je Zug`);
  check(s.card.includes('locked'), 'Karte ist zu');
  await boardIs(trap.sans.slice(0, task), 'Aufgabenstellung');
  if (W === 1280 || name.includes('gelöst')) await shot(`${side}-${id}-aufgabe`);
  if (solution) {
    await b.press('Lösung zeigen');
    await b.until(`window.__state().phase === 'fix'`, 3000);
  }
  for (const m of moves) {
    const kind = m.kind;
    const e = await play(m.uci, kind, kind === 'right' ? task + 2 : null);
    check(!e, `${m.uci} (${kind}) ${kind === 'right' ? 'springt nicht zurück' : 'wird gezeigt und gleitet zurück'}${e ? `: ${e}` : ''}`);
    if (kind === 'wrong') {
      const f = await b.until(`(() => { const s = window.__state(); return s.phase === 'fix' ? s : null; })()`, 20000);
      check(f.arrows > 0, `Pfeil zeigt den gesuchten Zug; Meldung „${f.notes.join(' | ')}“`);
      if (W === 1280) await shot(`${side}-${id}-korrektur`);
    }
  }
  await b.until(`(() => { const s = window.__state(); return s.phase === 'done' ? s : null; })()`, 20000);
  await b.sleep(250);
  const res = await b.ev('window.__results');
  check(res.length === 1, `genau eine Rückmeldung (${res.length})`);
  const r = res.at(-1);
  check(r && r.trapId === id && r.ok === expect.ok, `Rückmeldung ${JSON.stringify(r)}`);
  const card = await b.ev(`document.querySelector('.trap-card').className`);
  check(card.includes(expect.ok ? 'collected' : 'locked'), `Karte ist ${expect.ok ? 'gesammelt' : 'noch zu'} (${card})`);
  const text = await b.ev(`document.querySelector('.trap-text')?.textContent ?? ''`);
  check(text.length > 20, 'Text der Falle wird gezeigt');
  const note = await b.ev(`document.querySelector('.collect-note')?.textContent ?? ''`);
  check(note === (expect.ok ? 'Neu in deiner Sammlung!' : 'Die Karte bleibt noch zu. Versuch es gleich noch einmal.'), `Hinweis zur Sammlung: „${note}“`);
  if (expect.final) await boardIs(expect.final, 'Endstellung der Falle');
  await shot(`${side}-${id}-${expect.ok ? 'gesammelt' : 'nicht-gesammelt'}`);
  if (expect.demo) {
    await b.press('Was wäre passiert?');
    await b.until(`window.__state().phase === 'done'`, 15000);
    await boardIs(trap.sans, 'Vorführung der Falle endet mit ihrer letzten Stellung');
    const r2 = await b.ev('window.__results');
    check(r2.length === 1, 'Vorführung meldet kein zweites Ergebnis');
  }
  // Rückblick
  await b.press('← Zug zurück');
  const sAfter = await state();
  await boardIs((expect.demo ? trap.sans : (expect.final ?? trap.sans)).slice(0, sAfter.at), 'Rückblick einen Zug zurück');
}

/** against mit einem anderen, fast gleich guten Zug */
async function altAgainst() {
  if (ONLY && !'anderer guter Zug against'.includes(ONLY)) return;
  log(`\n▶ Falle Schwarz against anderer guter Zug (${W} px)`);
  const es = PACKS.black.traps.find((t) => t.id === 'ersticktes-matt');
  await open('pack=black&mode=ersticktes-matt');
  await b.until(`window.__state().phase === 'task'`, 15000);
  await steady();
  await b.move('d8c7');
  const s = await b.until(`(() => { const s = window.__state(); return s.phase === 'done' || s.phase === 'fix' ? s : null; })()`, 20000);
  log(`    Stockfish im Browser: Qc7 ${s.phase === 'done' ? 'angenommen' : 'abgelehnt'} („${s.notes.join(' | ')}“)`);
  if (s.phase === 'done') {
    const r = (await b.ev('window.__results')).at(-1);
    check(r?.ok === true && s.card.includes('collected'), 'gleich guter Zug zählt als gelöst, Karte gesammelt');
    await boardIs([...es.sans.slice(0, 9), 'Qc7'], 'gleich guter Zug bleibt auf dem Brett');
    if (W === 1280) await shot('black-ersticktes-matt-anderer-zug');
  } else {
    check(s.arrows > 0 && /schlechter als/.test(s.notes.join(' ')), 'abgelehnter Zug: Pfeil und Begründung');
  }
}

/** Dieselbe Falle zweimal lösen; Auswertung nur mit der Tastatur bedienen */
async function collectTwice() {
  if (ONLY && !'zweimal sammeln Tastatur'.includes(ONLY)) return;
  log(`\n▶ Falle zweimal sammeln, Tastatur (${W} px)`);
  const t = PACKS.white.traps.find((x) => x.id === 'bf5-falle');
  const qx = clickUci(t.sans.slice(0, 12), 'Qxf5');
  await open('pack=white&mode=bf5-falle');
  const solve = async () => {
    await b.until(`window.__state().phase === 'task'`, 15000);
    const e = await play(qx, 'right', 14);
    check(!e, `Qxf5 springt nicht zurück${e ? `: ${e}` : ''}`);
    return b.until(`(() => { const s = window.__state(); return s.phase === 'done' ? s : null; })()`, 15000);
  };
  await solve();
  await b.sleep(250);
  const note = () => b.ev(`document.querySelector('.collect-note')?.textContent ?? ''`);
  check((await note()) === 'Neu in deiner Sammlung!', `erstes Mal: „${await note()}“`);
  check((await focused()) === 'Nächste Falle', `Fokus auf „Nächste Falle“ (${await focused()})`);
  const len = t.sans.length;
  await realKey('ArrowLeft');
  check((await state()).at === len - 1, 'Pfeil links: ein Zug zurück');
  await boardIs(t.sans.slice(0, len - 1), 'Pfeil links in der Falle');
  await realKey('ArrowRight');
  check((await state()).at === len, 'Pfeil rechts: wieder am Ende');
  await realKey('Tab', true);
  check((await focused()) === 'Noch einmal', `Umschalt+Tab führt zu „Noch einmal“ (${await focused()})`);
  await realKey('Enter');
  await b.sleep(200);
  const s1 = await state();
  check(s1.phase === 'intro' && s1.card.includes('locked'), `Enter startet den nächsten Versuch, Karte wieder zu (${s1.phase})`);
  const back = await b.ev(`document.querySelector('.trap-card-back')?.textContent ?? ''`);
  check(back.includes('Schon gesammelt'), `Rückseite der Karte: „${back}“`);
  await solve();
  await b.sleep(250);
  check((await note()) === 'Diese Falle ist schon in deiner Sammlung.', `zweites Mal: „${await note()}“`);
  const res = await b.ev('window.__results');
  check(res.length === 2 && res.every((r) => r.trapId === 'bf5-falle' && r.ok === true), `zwei Rückmeldungen ${JSON.stringify(res)}`);
  await shot('white-bf5-zweimal');
  check((await focused()) === 'Nächste Falle', 'Fokus wieder auf „Nächste Falle“');
  await realKey('Enter');
  await b.sleep(300);
  const h1 = await b.ev(`document.querySelector('h1')?.textContent ?? ''`);
  const next = PACKS.white.traps[PACKS.white.traps.indexOf(t) + 1];
  check(h1 === next.name && (await state()).phase === 'intro', `Enter öffnet die nächste Falle „${h1}“`);
  // „Lösung zeigen“ mit der Leertaste
  await b.until(`window.__state().phase === 'task'`, 15000);
  await b.ev(`[...document.querySelectorAll('button')].find((e) => e.textContent.startsWith('Lösung zeigen')).focus()`);
  await realKey(' ');
  const f = await b.until(`(() => { const s = window.__state(); return s.phase === 'fix' ? s : null; })()`, 3000).catch(() => null);
  check(!!f && f.arrows > 0, 'Leertaste auf „Lösung zeigen“: Pfeil zum gesuchten Zug');
}

// ---------- Testfälle ----------
async function suite() {
  // Weiß, feste Variante, zwei Fehler (einer laut Stockfish in Ordnung, einer schlecht) und ein zweiter Fehlversuch
  await sparring({ side: 'white', line: 'stamm', seed: 1, name: 'Weiß mit Fehlern, Rückblick während der Partie', mistakes: { 0: ['e2e4'], 2: ['c1h6', 'a2a3'] }, review: 4 });
  // Weiß, freie Wahl, fehlerfrei
  await sparring({ side: 'white', seed: 7, name: 'Weiß fehlerfrei, freie Wahl' });
  // Weiß, Boss, ein Fehler
  await sparring({ side: 'white', mode: 'boss', seed: 3, name: 'Weiß Boss mit Fehler', mistakes: { 6: ['c1g5'] } });
  // Schwarz, feste Variante, Fehler
  await sparring({ side: 'black', line: 'karpov', seed: 2, name: 'Schwarz mit Fehlern', mistakes: { 1: ['e7e5'], 7: ['d8d4'] } });
  // Schwarz, Boss, fehlerfrei
  await sparring({ side: 'black', mode: 'boss', seed: 5, name: 'Schwarz Boss fehlerfrei' });
  await sparring({ side: 'black', mode: 'boss', seed: 11, name: 'Schwarz Boss fehlerfrei (zweiter Boss), Ende nur mit Tastatur', keyboardEnd: true });
  // Aufgeben
  const gaveUp = await sparring({ side: 'white', seed: 9, name: 'Weiß aufgeben', giveUpAfter: 2 });
  // Noch eine Partie
  if (gaveUp) {
  await b.press('Noch eine Partie');
  await b.sleep(300);
  const s = await state();
  check(s.phase === 'play' && s.sans.length === 0 && s.turn === 'me' && !(await b.ev(`document.querySelector('.study-info').innerText.includes('Noch eine Partie')`)), '„Noch eine Partie“ startet neu');
  await boardIs([], 'neue Partie beginnt in der Grundstellung');
  }

  const tr = (side, id) => PACKS[side].traps.find((t) => t.id === id);
  const u = (side, id, i, san) => clickUci(tr(side, id).sans.slice(0, i), san);
  // Weiß, for: gelöst / nicht gelöst / gleich guter anderer Zug / Lösung zeigen
  await trapRun({ side: 'white', id: 'bf5-falle', name: 'Weiß for gelöst', moves: [{ uci: u('white', 'bf5-falle', 12, 'Qxf5'), kind: 'right' }], expect: { ok: true, final: tr('white', 'bf5-falle').sans } });
  await trapRun({ side: 'white', id: 'bf5-falle', name: 'Weiß for nicht gelöst', moves: [{ uci: 'a2a3', kind: 'wrong' }, { uci: u('white', 'bf5-falle', 12, 'Qxf5'), kind: 'right' }], expect: { ok: false, final: tr('white', 'bf5-falle').sans } });
  await trapRun({ side: 'white', id: 'springer-d4', name: 'Weiß for anderer guter Zug', moves: [{ uci: u('white', 'springer-d4', 10, 'cxd4'), kind: 'alt' }], expect: { ok: true, final: tr('white', 'springer-d4').sans } });
  await trapRun({ side: 'white', id: 'damenraub', name: 'Weiß for Lösung zeigen', solution: true, moves: [{ uci: u('white', 'damenraub', 12, 'Qxa1'), kind: 'right' }], expect: { ok: false, final: tr('white', 'damenraub').sans } });
  // Weiß, against: ausgewichen (mit Vorführung) / hineingefallen
  const em = tr('white', 'englund-matt');
  await trapRun({ side: 'white', id: 'englund-matt', name: 'Weiß against gelöst', moves: [{ uci: u('white', 'englund-matt', 10, 'Nc3'), kind: 'right' }], expect: { ok: true, final: [...em.sans.slice(0, 10), 'Nc3'], demo: true } });
  await trapRun({ side: 'white', id: 'englund-matt', name: 'Weiß against hineingefallen', moves: [{ uci: u('white', 'englund-matt', 10, 'Bc3'), kind: 'right' }], expect: { ok: false, final: em.sans } });
  // Schwarz, for / against
  const ff = tr('black', 'fantasy-falle');
  await trapRun({ side: 'black', id: 'fantasy-falle', name: 'Schwarz for gelöst', moves: [{ uci: u('black', 'fantasy-falle', 9, 'Qh4+'), kind: 'right' }], expect: { ok: true, final: ff.sans } });
  await trapRun({ side: 'black', id: 'fantasy-falle', name: 'Schwarz for nicht gelöst', moves: [{ uci: 'g8f6', kind: 'wrong' }, { uci: u('black', 'fantasy-falle', 9, 'Qh4+'), kind: 'right' }], expect: { ok: false, final: ff.sans } });
  const es = tr('black', 'ersticktes-matt');
  await trapRun({ side: 'black', id: 'ersticktes-matt', name: 'Schwarz against gelöst', moves: [{ uci: u('black', 'ersticktes-matt', 9, 'Ndf6'), kind: 'right' }], expect: { ok: true, final: [...es.sans.slice(0, 9), 'Ndf6'], demo: true } });
  await trapRun({ side: 'black', id: 'ersticktes-matt', name: 'Schwarz against hineingefallen', moves: [{ uci: u('black', 'ersticktes-matt', 9, 'Ngf6'), kind: 'right' }], expect: { ok: false, final: es.sans } });
  // Qc7 ist laut Stockfish knapp so gut wie Ndf6 (etwa 1,5 Prozentpunkte); je nach Rechnung im Browser angenommen oder nicht
  await altAgainst();
  await collectTwice();
  await trapRun({ side: 'black', id: 'ersticktes-matt', name: 'Schwarz against schlechter Zug', moves: [{ uci: 'e7e5', kind: 'wrong' }, { uci: u('black', 'ersticktes-matt', 9, 'Ndf6'), kind: 'right' }], expect: { ok: false, final: [...es.sans.slice(0, 9), 'Ndf6'] } });
}

b = await launch({ port: PORT, out: OUT });
try {
  for (const w of SIZES) {
    W = w;
    shotNo = 0;
    await b.size(w, w < 600 ? 812 : 900, w < 600);
    await suite();
  }
  const errs = b.errors.filter((e) => !/favicon/.test(e));
  check(!errs.length, `keine Fehler in der Konsole${errs.length ? `: ${errs.join(' / ')}` : ''}`);
} catch (e) {
  fails.push(String(e?.stack ?? e));
  console.log('ABBRUCH', e);
  await b.shot(join(OUT, `abbruch-${W}.png`)).catch(() => {});
} finally {
  await b.close();
}
console.log(fails.length ? `\n${fails.length} Fehler:\n- ${fails.join('\n- ')}` : '\nAlles bestanden.');
process.exit(fails.length ? 1 : 0);
