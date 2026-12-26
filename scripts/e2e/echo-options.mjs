// Oberflächentest: Einstellungen des Partie-Echos. Welche Bedenkzeiten zählen, neue Gegnerzüge von selbst aufnehmen,
// Äste wieder entfernen. Mit erfundenen Partien, ohne chess.com.
// Aufruf (Entwicklungsserver läuft): node scripts/e2e/echo-options.mjs [http://localhost:5174/] [CDP-Port] [Breite]
import { mkdirSync } from 'node:fs';
import { launch } from './browser.mjs';

const base = process.argv[2] ?? 'http://localhost:5174/';
const width = Number(process.argv[4] ?? 1280);
const phone = width < 500;
mkdirSync('e2e-out/echo-options', { recursive: true });
const b = await launch({ port: Number(process.argv[3] ?? 9353), width, height: phone ? 800 : 900 });
let bad = 0;
const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FEHLER'} ${text}`); if (!ok) bad++; };
const st = `window.__store.getState()`;
const shot = (n, full) => b.shot(`e2e-out/echo-options/${n}-${width}.png`, full);
const rows = () => b.ev(`[...document.querySelectorAll('.echo-item')].map((x) => x.textContent)`);
const chips = () => b.ev(`[...document.querySelectorAll('.echo-options .chip')].map((x) => x.textContent + (x.getAttribute('aria-pressed') === 'true' ? '+' : '-')).join(' ')`);
const settled = (ms = 90000) => b.until(`!${st}.growing`, ms);
const extra = () => b.ev(`Object.entries(${st}.progress.extra).flatMap(([p, l]) => l.map((x) => ({ p, id: x.id, prio: x.priority, sans: x.sans.join(' ') })))`);
const due = () => b.ev(`[...${st}.cards.values()].filter((c) => c.due <= Date.now()).map((c) => c.bestSan).sort().join()`);
const wide = () => b.ev(`document.documentElement.scrollWidth - document.documentElement.clientWidth`);
/** Partien speichern, als kämen sie von chess.com: [Züge, Bedenkzeit, Tage her, Gegner, Farbe] */
const addGames = (list) => b.ev(`(async () => {
  const [D, X, C] = await Promise.all([import('/src/lib/db.ts'), import('/src/lib/chess.ts'), import('/src/lib/chesscom.ts')]);
  const rows = ${JSON.stringify(list)}.map(([line, tc, ago, oppName, color = 'white']) => {
    const steps = X.walk(line.split(' '));
    if (steps.length !== line.split(' ').length) throw new Error('ungültig: ' + line);
    return { id: 'test-' + oppName, user: 'testspieler', url: 'https://www.chess.com/game/live/1', t: Date.now() - ago * 86400e3, tc, base: 180, color, score: 1, reason: 'win', my: 1000, opp: 1000, oppName,
      plies: steps.length, sans: steps.map((s) => s.san), ucis: steps.map((s) => s.uci), epds: [X.START, ...steps.map((s) => s.epd)], spent: steps.map(() => -1) };
  });
  await D.putMany('games', rows);
  window.__store.setState({ games: await C.loadGames('testspieler') });
  return ${st}.runEcho();
})()`);

try {
  await b.size(width, phone ? 800 : 900, phone);
  await b.goto(base + '#/start');
  await b.choose('London-System', 'Caro-Kann');
  await b.press('Mit 2');
  await b.until(`location.hash === '#/' && ${st}.ready`);
  check((await b.ev(`document.querySelectorAll('.echo-options').length`)) === 0, 'ohne chess.com-Namen gibt es im Echo nichts einzustellen');
  await b.ev(`(() => { ${st}.set({ user: 'testspieler' }); localStorage.setItem('eroeffnungstrainer.settings.lastImport', String(Date.now())); return true; })()`);

  // 1. Nur Bullet gespielt: Der Hinweis erklärt, warum das Echo leer ist
  await addGames([['d4 d5 Bf4 a5 e3', 'bullet', 1, 'Bullet-Neu'], ['d4 d5 Bf4 Nf6 h4', 'bullet', 2, 'Bullet-Falsch']]);
  await b.until(`document.querySelector('.echo .empty')?.textContent.includes('Bullet')`);
  check((await chips()) === 'Bullet- Blitz+ Rapid+ Fernschach+', `Bullet zählt am Anfang nicht: ${await chips()}`);
  check((await due()) === '', 'eine Abweichung im Bullet kommt nicht in die Tagesrunde');

  // 2. Dazu Blitz und Rapid
  await addGames([
    ['d4 d5 Bf4 h5 e3', 'blitz', 3, 'Blitz-Neu'],
    ['d4 d5 Bf4 Nf6 h3', 'blitz', 4, 'Blitz-Falsch'],
    ['d4 d5 Bf4 a6 e3', 'rapid', 5, 'Rapid-Neu'],
    ['d4 d5 Bf4 a6 Nf3', 'rapid', 6, 'Rapid-Nochmal'],
    ['e4 c6 d4 d5 a3 dxe4', 'daily', 7, 'Fern-Neu', 'black'],
  ]);
  await b.until(`document.querySelectorAll('.echo-item').length === 5`);
  let r = await rows();
  check(!r.some((x) => x.includes('Bullet')) && r[0].includes('Blitz ·') && r[2].includes('Rapid ·') && r[4].includes('Fernschach ·'), 'im Echo stehen nur die gewählten Bedenkzeiten, jede ist genannt');
  const before = await due();
  check(before.split(',').length === 1 && before !== '', `die Abweichung im Blitz ist fällig: ${before}`);
  await b.ev(`document.querySelector('.echo h2').scrollIntoView({ block: 'start' })`);
  await shot('aus');
  check((await wide()) <= 0, 'nichts ragt über den Rand');

  // 3. Bullet einschalten: Die übersprungenen Partien kommen nach, danach wieder aus
  await b.press('Bullet', '.echo-options .chip');
  await b.until(`document.querySelectorAll('.echo-item').length === 7`);
  r = await rows();
  check(r.filter((x) => x.includes('Bullet ·')).length === 2, 'Bullet eingeschaltet: die zwei übersprungenen Partien sind da');
  const lapses = () => b.ev(`[...${st}.cards.values()].reduce((n, c) => n + c.lapses, 0)`);
  const l0 = await lapses();
  await b.press('Bullet', '.echo-options .chip');
  await b.until(`document.querySelectorAll('.echo-item').length === 5`);
  await b.press('Bullet', '.echo-options .chip');
  await b.until(`document.querySelectorAll('.echo-item').length === 7`);
  check((await lapses()) === l0, 'aus und wieder ein wertet keine Partie zweimal');
  await b.press('Bullet', '.echo-options .chip');
  for (const x of ['Blitz', 'Rapid', 'Fernschach']) await b.press(x, '.echo-options .chip');
  check(/keine Bedenkzeit ausgewählt/.test(await b.ev(`document.querySelector('.echo .empty')?.textContent ?? ''`)), 'ganz ohne Bedenkzeit sagt das Echo, was fehlt');
  for (const x of ['Blitz', 'Rapid', 'Fernschach']) await b.press(x, '.echo-options .chip');
  check((await chips()) === 'Bullet- Blitz+ Rapid+ Fernschach+', 'Auswahl wiederhergestellt');

  // 4. Von selbst aufnehmen
  check((await extra()).length === 0 && (await b.ev(`document.querySelector('.echo-options .switch').getAttribute('aria-checked')`)) === 'false', 'ohne den Schalter entsteht kein Ast');
  await b.press('Neue Gegnerzüge', '.switch');
  await b.until(`${st}.growing || ${st}.grown`, 5000);
  await settled();
  let e = await extra();
  console.log('     ' + e.map((x) => `${x.p} ${x.id} (${x.prio}): ${x.sans}`).join('\n     '));
  check(e.length === 3 && !e.some((x) => / a5 /.test(x.sans)), 'drei Äste: h5, a6 und a3, aber nicht a5 aus dem Bullet');
  check(e.find((x) => x.id.endsWith('-a6'))?.prio === 2 && e.find((x) => x.id.endsWith('-h5'))?.prio === 3, 'zweimal gesehen ist wichtig, einmal gesehen Vertiefung');
  await b.until(`/3 neue Äste sind/.test(document.querySelector('.echo-options').textContent)`);
  r = await rows();
  check(r.filter((x) => /antwortet jetzt mit \d+[.…]/.test(x) && x.includes('Neuer Ast angelegt')).length === 4, 'jeder neue Gegnerzug nennt jetzt deine Antwort');
  await b.ev(`document.querySelector('.echo h2').scrollIntoView({ block: 'start' })`);
  await shot('an');
  check((await wide()) <= 0, 'nichts ragt über den Rand');

  // 5. Neue Partien, während der Schalter an ist; derselbe Zug in zwei Stellungen ergibt zwei Äste
  await addGames([['d4 Nf6 Bf4 a6 e3', 'blitz', 0.5, 'Neu-1'], ['d4 d5 Bf4 h5 Nf3', 'blitz', 0.4, 'Neu-2']]);
  await b.ev(`${st}.growEcho()`);
  e = await extra();
  const a6 = e.filter((x) => x.id.startsWith('echo-3-a6'));
  check(e.length === 4 && a6.length === 2 && new Set(e.map((x) => x.p + x.id)).size === 4, `gleicher Zug, andere Stellung: ${a6.map((x) => x.id).join(' und ')}`);
  check(e.find((x) => x.id === 'echo-3-h5')?.prio === 2, 'kommt ein Zug wieder, rückt sein Ast nach vorn');

  // 6. Nach dem Neuladen gilt alles weiter, auch auf der Seite Daten
  await b.goto(base + '#/daten');
  await b.until(`document.querySelectorAll('.echo-options .chip').length === 4`);
  check((await chips()) === 'Bullet- Blitz+ Rapid+ Fernschach+' && (await b.ev(`document.querySelector('.echo-options .switch').getAttribute('aria-checked')`)) === 'true', 'Einstellungen bleiben und stehen auch auf der Seite Daten');
  await b.ev(`document.querySelector('.echo-options').parentElement.scrollIntoView({ block: 'start' })`);
  await shot('daten');
  check((await wide()) <= 0, 'nichts ragt über den Rand');

  // 7. Seite der Eröffnung: ansehen, lernen lassen, entfernen
  await b.goto(base + '#/repertoire/london');
  await b.until(`document.querySelectorAll('.own-branches li').length === 3`);
  await b.ev(`document.querySelector('.own-branches').parentElement.scrollIntoView({ block: 'center' })`);
  await shot('aeste');
  check((await wide()) <= 0, 'nichts ragt über den Rand');
  await b.ev(`[...document.querySelectorAll('.own-branches li')].find((x) => x.textContent.includes('h5')).querySelector('button').click()`);
  await b.until(`/h5/.test(document.querySelector('.line-detail h2')?.textContent ?? '')`);
  await b.sleep(400);
  const y = await b.ev(`document.querySelector('.line-detail').getBoundingClientRect().top`);
  check(y >= (phone ? 130 : 57) && y < 300, `„Ansehen“ zeigt den Ast im Bild (${Math.round(y)} px)`);
  await shot('ansehen');
  // Karten wie nach dem Lernen: Eine Stellung gehört nur zu diesem Ast, die davor auch zum Kurs
  await b.ev(`(async () => {
    const R = await import('/src/lib/repertoire.ts');
    const p = ${st}.packs.get('london');
    const x = R.indexPack(p).lines.find((l) => l.line.id === 'echo-3-h5');
    window.__own = x.own.map((epd) => ({ epd, uci: x.moves.get(epd) }));
    await ${st}.saveCards(x.own.map((epd) => ({ id: 'white|' + epd, color: 'white', epd, line: [], source: 'kurs', course: 'pack|london', opening: 'London', best: x.moves.get(epd), bestSan: '', box: 1, due: 0, reps: 1, lapses: 0, added: 0 })));
    return true;
  })()`);
  const kept = () => b.ev(`window.__own.map((o) => +${st}.cards.has('white|' + o.epd)).join('')`);
  check((await kept()) === '1111', 'Ast gelernt: vier Stellungen');
  await b.ev(`(() => { const li = [...document.querySelectorAll('.own-branches li')].find((x) => x.textContent.includes('h5')); [...li.querySelectorAll('button')].at(-1).click(); return true; })()`);
  await b.until(`document.querySelectorAll('.own-branches li').length === 2`);
  check(b.dialogs.some((d) => /2…h5.*entfernen\?/.test(d)), `vorher wird gefragt: ${b.dialogs.at(-1)}`);
  await b.until(`${st}.progress.echoSkip.length === 1`);
  check((await kept()) === '1100', 'seine eigenen Stellungen sind weg, die gemeinsamen mit dem Kurs bleiben');
  check(await b.ev(`!!document.querySelector('.line-detail h2') && !/h5/.test(document.querySelector('.line-detail h2').textContent)`), 'die Seite zeigt danach eine andere Variante');
  await b.sleep(500);

  // 8. Ein entfernter Ast kommt nicht von selbst wieder, per Knopf schon
  await b.goto(base + '#/');
  await b.until(`document.querySelectorAll('.echo-item').length > 5`);
  await b.ev(`${st}.growEcho()`);
  check((await extra()).length === 3, 'ein entfernter Ast kommt nicht von selbst wieder');
  await b.press('Neuen Ast anlegen');
  await b.until(`Object.values(${st}.progress.extra).flat().length === 4`, 60000);
  await b.until(`${st}.progress.echoSkip.length === 0`);
  check(true, 'mit „Neuen Ast anlegen“ kommt er zurück');

  // 9. Aus: nichts Neues mehr. Beim Öffnen macht die App weiter, wenn der Schalter an ist
  await b.press('Neue Gegnerzüge', '.switch');
  await addGames([['d4 d5 Bf4 Na6 e3', 'blitz', 0.2, 'Neu-3']]);
  await b.ev(`${st}.growEcho()`);
  check((await extra()).length === 4, 'Schalter aus: kein neuer Ast');
  await b.ev(`(() => { const k = 'eroeffnungstrainer.settings'; localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k)), echoGrow: true })); return true; })()`);
  await b.goto(base + '#/');
  await b.until(`Object.values(window.__store?.getState().progress.extra ?? {}).flat().length === 5`, 60000);
  check(true, 'nach einer Unterbrechung geht es beim nächsten Öffnen weiter');
  await settled();

  // 10. Alles löschen, während Äste entstehen: Danach darf nichts mehr auftauchen
  await addGames([['d4 d5 Bf4 Nh6 e3', 'blitz', 0.1, 'Neu-4']]);
  await b.ev(`(async () => { void ${st}.growEcho(); await ${st}.wipe(); await new Promise((r) => setTimeout(r, 6000)); return true; })()`);
  check((await extra()).length === 0 && !(await b.ev(`import('/src/lib/db.ts').then((D) => D.getMeta('extra', null))`)), 'nach „Alles löschen“ taucht kein Ast mehr auf');

  // 11. Lernstand aus alpha 1.2.2: ohne die neuen Einstellungen, Einträge ohne Bedenkzeit, doppelte ID bei zwei Ästen
  await b.ev(`(() => { ${st}.set({ user: 'testspieler', repertoire: ['london'] }); localStorage.setItem('eroeffnungstrainer.settings.lastImport', String(Date.now())); return true; })()`);
  await addGames([['d4 d5 Bf4 a5 e3', 'bullet', 3, 'Alt-Bullet'], ['d4 d5 Bf4 h5 e3', 'blitz', 4, 'Alt-Blitz']]);
  await b.ev(`(async () => {
    const D = await import('/src/lib/db.ts');
    const R = await import('/src/lib/repertoire.ts');
    const s = ${st};
    const old = s.games.map((g) => { const { tc, ...e } = R.echoGame(s.packs.get('london'), g); return { ...e, read: true }; });
    await D.setMeta('echo', old);
    await D.setMeta('echoSeen', Date.now() - 2 * 86400e3);
    const ast = (sans) => ({ id: 'echo-5-c5', name: 'Alt', parent: 'stamm', sans: sans.split(' '), priority: 2, notes: [{ ply: 5, text: '' }], plan: '' });
    await D.setMeta('extra', { london: [ast('d4 d5 Bf4 h6 e3 c5 c3'), ast('d4 Nf6 Bf4 h6 e3 c5 c3')] });
    const d = await D.db();
    await d.delete('meta', 'echoSeenBy');
    await d.delete('meta', 'echoSkip');
    const k = 'eroeffnungstrainer.settings';
    const { echoTcs, echoGrow, ...rest } = JSON.parse(localStorage.getItem(k));
    localStorage.setItem(k, JSON.stringify(rest));
    return true;
  })()`);
  await b.goto(base + '#/');
  await b.until(`document.querySelectorAll('.echo-item').length > 0`);
  r = await rows();
  check(r.length === 1 && r[0].includes('Alt-Blitz') && !r[0].includes('NeuLondon'), `alter Eintrag aus dem Bullet ist ausgeblendet, der aus dem Blitz bleibt gelesen: ${r.length}`);
  check((await chips()) === 'Bullet- Blitz+ Rapid+ Fernschach+' && (await b.ev(`${st}.settings.echoGrow`)) === false, 'die neuen Einstellungen stehen auf den Anfangswerten');
  check((await extra()).map((x) => x.id).join() === 'echo-5-c5,echo-5-c5-2', 'zwei alte Äste mit derselben ID sind jetzt getrennt');
  await addGames([['d4 d5 Bf4 Na6 e3', 'blitz', 1, 'Frisch']]);
  check((await b.ev(`${st}.progress.echo.length`)) === 3, 'nur die neue Partie kommt dazu, die alten werden nicht noch einmal ausgewertet');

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
