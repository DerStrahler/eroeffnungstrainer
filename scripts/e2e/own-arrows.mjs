// Oberflächentest: farbige Antwortpfeile für Äste aus eigenen Partien und selbst erstellte Kurse. Neue Äste, Äste aus
// älteren Versionen, Lernen bis zur Endstellung, Alles löschen mitten in der Rechnung. Mit erfundenen Partien.
// Aufruf (Entwicklungsserver läuft): node scripts/e2e/own-arrows.mjs [http://localhost:5174/] [CDP-Port] [Breite]
import { mkdirSync } from 'node:fs';
import { launch } from './browser.mjs';

const base = process.argv[2] ?? 'http://localhost:5174/';
const width = Number(process.argv[4] ?? 1280);
const phone = width < 500;
mkdirSync('e2e-out/own-arrows', { recursive: true });
const b = await launch({ port: Number(process.argv[3] ?? 9354), width, height: phone ? 800 : 900 });
let bad = 0;
const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FEHLER'} ${text}`); if (!ok) bad++; };
const st = `window.__store.getState()`;
const shot = (n) => b.shot(`e2e-out/own-arrows/${n}-${width}.png`);
const extra = () => b.ev(`Object.values(${st}.progress.extra).flat()`);
const wide = () => b.ev(`document.documentElement.scrollWidth - document.documentElement.clientWidth`);
/** Pfeile auf dem Brett: Zahl der Nummern und gezeichneten Formen */
const onBoard = (root) => b.ev(`(() => { const r = document.querySelector(${JSON.stringify(root)}); return { shapes: r.querySelectorAll('.cg-shapes g > *').length, no: [...r.querySelectorAll('.arrow-no')].filter((x) => getComputedStyle(x).display !== 'none').map((x) => x.textContent).sort().join('') }; })()`);
const pieces = (root) => b.ev(`[...document.querySelectorAll(${JSON.stringify(root + ' cg-board piece:not(.anim)')})].map((p) => p.className + p.style.transform).sort().join('|')`);
const addGames = (list) => b.ev(`(async () => {
  const [D, X, C] = await Promise.all([import('/src/lib/db.ts'), import('/src/lib/chess.ts'), import('/src/lib/chesscom.ts')]);
  await D.putMany('games', ${JSON.stringify(list)}.map(([line, ago, oppName]) => {
    const steps = X.walk(line.split(' '));
    return { id: 'test-' + oppName, user: 'testspieler', url: 'https://www.chess.com/game/live/1', t: Date.now() - ago * 86400e3, tc: 'blitz', base: 180, color: 'white', score: 1, reason: 'win', my: 1000, opp: 1000, oppName,
      plies: steps.length, sans: steps.map((s) => s.san), ucis: steps.map((s) => s.uci), epds: [X.START, ...steps.map((s) => s.epd)], spent: steps.map(() => -1) };
  }));
  window.__store.setState({ games: await C.loadGames('testspieler') });
  return ${st}.runEcho();
})()`);

try {
  await b.size(width, phone ? 800 : 900, phone);
  await b.goto(base + '#/start');
  await b.choose('London-System');
  await b.press('Mit 1');
  await b.until(`location.hash === '#/' && ${st}.ready`);
  await b.ev(`(() => { ${st}.set({ user: 'testspieler' }); localStorage.setItem('eroeffnungstrainer.settings.lastImport', String(Date.now())); return true; })()`);

  // 1. Ast per Knopf anlegen: Die Pfeile kommen von selbst nach
  await addGames([['d4 d5 Bf4 h5 e3', 1, 'Anna']]);
  await b.press('Neuen Ast anlegen');
  await b.until(`Object.values(${st}.progress.extra).flat().length === 1`, 40000);
  await b.goto(base + '#/repertoire/london');
  await b.until(`document.querySelectorAll('.own-branches li').length === 1`);
  await b.press('Ansehen', '.own-branches button');
  await b.until(`/h5/.test(document.querySelector('.line-detail h2')?.textContent ?? '')`);
  await b.until(`document.querySelectorAll('.line-detail .replies li').length > 0`, 60000);
  let [l] = await extra();
  const now = l.replies.filter((r) => r.at === undefined);
  const early = l.replies.filter((r) => r.at !== undefined);
  console.log(`     ${l.sans.join(' ')}\n     ` + l.replies.map((r) => `${r.at === undefined ? 'Ende' : 'statt ' + l.sans[r.at]}: ${r.on.join(', ')} → ${r.play}`).join('\n     '));
  check(now.length > 0 && now.length <= 4 && early.length > 0 && early.length <= 4 && early.every((r) => r.at === 5), `${now.length} Antworten am Ende, ${early.length} direkt nach deiner ersten Antwort`);
  check(!l.replies.some((r) => r.at === 5 && r.on.includes(l.sans[5])), 'der Zug, den der Ast selbst zeigt, steht nicht noch einmal da');
  let a = await onBoard('.line-detail');
  check(a.shapes >= 2 * now.length && new Set(a.no).size === now.length, `Pfeile auf dem Brett: Nummern ${a.no}`);
  check(/^4 /.test(l.notes.map((n) => `${n.ply} ${n.text}`)[1]) && l.plan === '', `Begründung steht beim Zug: ${l.notes[1]?.text}`);
  check((await b.ev(`document.querySelector('.line-detail .replies').textContent.includes('Weicht dein Gegner früher ab')`)), 'Abschnitt „Weicht dein Gegner früher ab“ ist da');
  await b.ev(`document.querySelector('.line-detail').scrollIntoView({ block: 'start' })`);
  await b.sleep(500);
  await shot('ast');
  check((await wide()) <= 0, 'nichts ragt über den Rand');

  // 2. Zeile für die frühere Stellung: Das Brett springt dorthin und zeigt nur diese Pfeile
  const before = await pieces('.line-detail');
  await b.ev(`(() => { [...document.querySelectorAll('.line-detail .replies li')].find((x) => x.textContent.includes('statt')).querySelector('button').click(); return true; })()`);
  await b.sleep(700);
  a = await onBoard('.line-detail');
  check((await pieces('.line-detail')) !== before && new Set(a.no).size === 1, `angetippt: frühere Stellung mit einer Farbe (${a.no})`);
  await shot('frueher');

  // 3. Lernen bis zum Ende: dieselben Pfeile auf dem Brett
  await b.ev(`(() => { [...document.querySelectorAll('.line-detail button')].find((x) => x.textContent.trim().startsWith('Lernen')).click(); return true; })()`);
  await b.until(`document.querySelector('.study-board cg-board piece')`);
  for (let i = 0; i < l.sans.length; i += 2) {
    await b.until(`/^Spiele /.test(document.querySelector('.study-info h2')?.textContent ?? '')`, 8000);
    const uci = await b.ev(`import('/src/lib/chess.ts').then((X) => X.walk(${JSON.stringify(l.sans)})[${i}].uci)`);
    await b.move(uci);
    await b.until(`!/^Spiele /.test(document.querySelector('.study-info h2')?.textContent ?? '')`, 8000);
  }
  await b.until(`document.querySelectorAll('.study-info .replies li').length > 0`, 8000);
  await b.sleep(500);
  a = await onBoard('.study-board');
  check(new Set(a.no).size === now.length, `nach dem Lernen stehen die Pfeile auf dem Brett: ${a.no}`);
  await shot('gelernt');

  // 4. Äste aus alpha 1.2.3 (ohne Pfeile, Begründung im Plan) bekommen beim Öffnen welche; gewählte Reihenfolge und Elternast bleiben
  await b.ev(`(async () => {
    const D = await import('/src/lib/db.ts');
    const old = { id: 'echo-3-a6', name: 'Aus deiner Partie: 2…a6', parent: 'stamm', sans: 'd4 d5 Bf4 a6 e3 Nf6 Nf3'.split(' '), priority: 3, notes: [{ ply: 3, text: 'Diesen Zug hat Anna in deiner Partie gespielt.' }], plan: 'Stockfish empfiehlt hier e3. Danach spielst du nach den Ideen der Eröffnung weiter.' };
    await D.setMeta('extra', { ...${st}.progress.extra, london: [...${st}.progress.extra.london, old] });
    return true;
  })()`);
  await b.goto(base + '#/');
  await b.until(`window.__store?.getState().ready`);
  await b.until(`Object.values(${st}.progress.extra).flat().every((x) => x.replies) && !${st}.arrowing`, 60000);
  const all = await extra();
  const o = all.find((x) => x.id === 'echo-3-a6');
  check(all.length === 2 && o.replies.length > 0 && o.priority === 3 && o.parent === 'stamm', `alter Ast nachgerüstet: ${o.replies.length} Antworten`);
  check(o.plan === '' && o.notes[1]?.ply === 4 && o.notes[1].text === 'Stockfish empfiehlt hier e3.', 'seine Begründung steht jetzt beim Zug');
  check(JSON.stringify(all.find((x) => x.id === l.id)) === JSON.stringify(l), 'ein Ast mit Pfeilen wird nicht noch einmal gerechnet');
  const stored = await b.ev(`import('/src/lib/db.ts').then((D) => D.getMeta('extra', {}))`);
  check(stored.london.every((x) => x.replies), 'gespeichert');

  // 5. Selbst erstellter Kurs, auch wenn er nicht im Repertoire ist
  await b.ev(`(async () => { const R = await import('/src/lib/repertoire.ts');
    window.__id = 'test-kurs';
    await ${st}.savePack({ ...${st}.packs.get('london'), id: window.__id, name: 'Testkurs', origin: 'automatisch', lines: [{ id: 'v1', name: 'Eins', parent: null, sans: ['d4', 'f5', 'Bf4'], priority: 1, notes: [], plan: '' }], traps: [] });
    return true; })()`);
  await b.until(`${st}.packs.get('test-kurs').lines.every((x) => x.replies) && !${st}.arrowing`, 40000);
  const k = await b.ev(`${st}.packs.get('test-kurs').lines[0]`);
  check(k.replies.length > 0 && k.replies.every((r) => r.at === undefined), `selbst erstellter Kurs: ${k.replies.map((r) => `${r.on.join(', ')} → ${r.play}`).join(' | ')}`);

  // 6. Alles löschen, während Pfeile entstehen
  await b.ev(`(async () => {
    const s = ${st};
    const lines = ['Nh6', 'Na6', 'g5'].map((m) => ({ id: 'echo-3-' + m, name: m, parent: null, sans: ['d4', 'd5', 'Bf4', m, 'e3'], priority: 2, notes: [{ ply: 3, text: '' }], plan: '' }));
    await s.saveProgress({ extra: { london: lines } });
    void s.drawArrows();
    await new Promise((r) => setTimeout(r, 300));
    window.__was = !!${st}.arrowing;
    await ${st}.wipe();
    await new Promise((r) => setTimeout(r, 6000));
    return true;
  })()`);
  check(await b.ev(`window.__was`), 'die Rechnung lief beim Löschen');
  const left = { aeste: (await extra()).length, gespeichert: await b.ev(`import('/src/lib/db.ts').then((D) => D.getMeta('extra', null))`), kurse: await b.ev(`import('/src/lib/db.ts').then(async (D) => (await (await D.db()).getAll('packs')).length)`), anzeige: await b.ev(`${st}.arrowing`) };
  check(!Object.values(left).some(Boolean), `nach „Alles löschen“ taucht nichts wieder auf: ${JSON.stringify(left)}`);

  if (b.errors.length) check(false, 'Konsolenfehler: ' + b.errors.join(' | '));
} catch (e) {
  await shot('abbruch').catch(() => {});
  console.log('FEHLER ' + e.message);
  bad++;
} finally {
  await b.close();
}
console.log(bad ? `${bad} Fehler` : 'OK');
process.exit(bad ? 1 : 0);
