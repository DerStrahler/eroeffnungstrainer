// Prüft in einer fertig gebauten Version, nur über die Oberfläche: Bedenkzeiten im Partie-Echo, Schalter für neue
// Gegnerzüge, Äste mit Antwortpfeilen ansehen und entfernen. Die Partien sind erfunden und liegen nur im leeren Profil des Testbrowsers.
// Aufruf: node scripts/e2e/echo-built.mjs https://… [CDP-Port]
import { Chess, normalizeMove } from 'chessops/chess';
import { makeFen } from 'chessops/fen';
import { parseSan } from 'chessops/san';
import { makeUci } from 'chessops/util';
import { launch } from './browser.mjs';
const [base = 'http://localhost:5173/', port = '9398'] = process.argv.slice(2);
const b = await launch({ port: +port });
let bad = 0;
const ok = (c, m) => { if (!c) bad++; console.log(c ? '  ✓' : '  ✗', m); };
const game = (line, tc, ago, oppName) => {
  const pos = Chess.default();
  const epds = [makeFen(pos.toSetup(), { epd: true })];
  const sans = line.split(' ');
  const ucis = sans.map((s) => {
    const m = normalizeMove(pos, parseSan(pos, s));
    pos.play(m);
    epds.push(makeFen(pos.toSetup(), { epd: true }));
    return makeUci(m);
  });
  return { id: `test-${oppName}`, user: 'testspieler', url: 'https://www.chess.com/game/live/1', t: Date.now() - ago * 86400e3, tc, base: 180, color: 'white', score: 1, reason: 'win', my: 1000, opp: 1000, oppName, plies: sans.length, sans, ucis, epds, spent: sans.map(() => -1) };
};
const rows = () => b.ev(`[...document.querySelectorAll('.echo-item')].map((x) => x.textContent)`);
const chips = () => b.ev(`[...document.querySelectorAll('.echo-options .chip')].map((x) => x.textContent + (x.getAttribute('aria-pressed') === 'true' ? '+' : '-')).join(' ')`);
try {
  await b.size(1280, 900);
  await b.goto(base + '#/start');
  await b.until(`document.querySelectorAll('.picker-side .option-card').length > 5`, 30000);
  await b.choose('London-System');
  await b.press('Mit 1');
  await b.until(`location.hash === '#/' && document.querySelectorAll('.pack-card').length === 1`);
  const games = [game('d4 d5 Bf4 a5 e3', 'bullet', 1, 'Bullet-Neu'), game('d4 d5 Bf4 h5 e3', 'blitz', 2, 'Blitz-Neu'), game('d4 d5 Bf4 Nf6 h3', 'rapid', 3, 'Rapid-Falsch')];
  await b.ev(`(async () => {
    const d = await new Promise((r, j) => { const q = indexedDB.open('eroeffnungstrainer'); q.onsuccess = () => r(q.result); q.onerror = () => j(q.error); });
    const tx = d.transaction('games', 'readwrite');
    for (const g of ${JSON.stringify(games)}) tx.objectStore('games').put(g);
    await new Promise((r) => { tx.oncomplete = r; });
    d.close();
    const k = 'eroeffnungstrainer.settings';
    localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k)), user: 'testspieler' }));
    localStorage.setItem(k + '.lastImport', String(Date.now()));
    return true;
  })()`);
  await b.goto(base + '#/');
  await b.until(`document.querySelectorAll('.echo-options .chip').length === 4`, 20000);
  ok((await chips()) === 'Bullet- Blitz+ Rapid+ Fernschach+', `am Anfang: ${await chips()}`);
  await b.press('Bullet', '.echo-options .chip');
  await b.until(`document.querySelectorAll('.echo-item').length === 3`);
  ok((await rows()).some((x) => x.includes('Bullet ·')), 'Bullet eingeschaltet: drei Partien im Echo');
  await b.press('Bullet', '.echo-options .chip');
  await b.until(`document.querySelectorAll('.echo-item').length === 2`);
  ok(!(await rows()).some((x) => x.includes('Bullet ·')), 'Bullet ausgeschaltet: zwei Partien im Echo');
  await b.press('Neue Gegnerzüge', '.switch');
  await b.until(`/Ein neuer Ast ist/.test(document.querySelector('.echo-options').textContent)`, 60000);
  const answer = (await rows()).find((x) => x.includes('Blitz-Neu'));
  ok(/antwortet jetzt mit 3\./.test(answer), `neuer Ast: ${/Dein Repertoire antwortet[^!]*?3\.\S+?\d/.exec(answer)?.[0]}`);
  await b.goto(base + '#/repertoire/london');
  await b.until(`document.querySelectorAll('.own-branches li').length === 1`, 20000);
  await b.press('Ansehen', '.own-branches button');
  await b.until(`/h5/.test(document.querySelector('.line-detail h2')?.textContent ?? '')`);
  ok(true, 'Ast steht auf der Seite der Eröffnung');
  await b.until(`document.querySelectorAll('.line-detail .replies li').length > 0 && document.querySelectorAll('.line-detail .cg-shapes g > *').length > 1`, 60000);
  ok(true, `Antwortpfeile: ${await b.ev(`[...document.querySelectorAll('.line-detail .replies li .reply-moves')].map((x) => x.innerText.replace(/\\s+/g, ' ')).join(' | ')`)}`);
  await b.press('Entfernen', '.own-branches button');
  await b.until(`!document.querySelector('.own-branches')`);
  await b.goto(base + '#/');
  await b.until(`document.querySelectorAll('.echo-item').length === 2`, 20000);
  await b.sleep(4000);
  ok(await b.ev(`[...document.querySelectorAll('.echo-item button')].some((x) => x.textContent === 'Neuen Ast anlegen')`), 'entfernter Ast kommt nicht von selbst wieder');
  const foot = await b.ev(`document.querySelector('.foot span')?.innerText ?? ''`);
  ok(!process.env.WANT_VERSION || foot.trim().endsWith(process.env.WANT_VERSION), foot);
  ok(!b.errors.length, `keine Fehler in der Konsole ${b.errors.slice(0, 3).join(' | ')}`);
} catch (e) { bad++; console.log('ABBRUCH', e); }
await b.close();
console.log(bad ? `${bad} FEHLER` : 'OK');
process.exit(bad ? 1 : 0);
