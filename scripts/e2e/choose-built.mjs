// Prüft in einer fertig gebauten Version, nur über die Oberfläche: Auswahl, Hinweis, Pausieren, kein Menüpunkt „Training“.
// Aufruf: node scripts/e2e/choose-built.mjs https://… [CDP-Port]
import { launch } from './browser.mjs';
const [base = 'http://localhost:5173/', port = '9399'] = process.argv.slice(2);
const b = await launch({ port: +port });
let bad = 0;
const ok = (c, m) => { if (!c) bad++; console.log(c ? '  ✓' : '  ✗', m); };
const text = (sel) => b.ev(`document.querySelector(${JSON.stringify(sel)})?.innerText.replace(/\\s+/g, ' ') ?? ''`);
try {
  await b.size(1280, 900);
  await b.goto(base + '#/start');
  await b.until(`document.querySelectorAll('.picker-side .option-card').length > 5`, 30000);
  await b.sleep(300);
  ok((await b.ev(`document.querySelectorAll('.picker-side').length`)) === 2, 'zwei Felder: Weiß und Schwarz');
  await b.choose('London-System');
  ok((await text('.picker-bar .note')) === '', 'eine Eröffnung: kein Hinweis');
  await b.choose('Spanisch', 'Wiener', 'Caro-Kann', 'Slawisch');
  ok(/^5 neue Eröffnungen auf einmal/.test(await text('.picker-bar .note')), `Hinweis: ${await text('.picker-bar .note')}`);
  await b.press('Mit 5');
  await b.until(`location.hash === '#/' && document.querySelectorAll('.pack-card').length === 5`);
  for (const n of ['London-System', 'Spanisch', 'Wiener', 'Slawisch']) await b.ev(`([...document.querySelectorAll('.switch')].find((x) => x.getAttribute('aria-label').startsWith(${JSON.stringify(n)})).click(), true)`);
  await b.goto(base + '#/');
  await b.until(`document.querySelectorAll('.pack-card.paused').length === 4`, 20000);
  ok(/Im Fokus: Caro-Kann\. 4 Eröffnungen haben Pause/.test(await text('.daily')), `nach dem Neuladen: ${await text('.daily')}`);
  await b.goto(base + '#/tagesrunde');
  await b.until(`!!document.querySelector('.study-board cg-board')`, 20000);
  ok(/Caro-Kann/.test(await text('main')), 'die Tagesrunde bringt eine Variante aus Caro-Kann');
  const nav = await b.ev(`[...document.querySelectorAll('nav.top a')].map((x) => x.textContent.trim()).filter(Boolean).join(', ')`);
  ok(!/(^|, )Training/.test(nav), `Menü: ${nav}`);
  console.log("   ", await text(".foot span"));
  ok(!b.errors.length, `keine Fehler in der Konsole ${b.errors.slice(0, 3).join(' | ')}`);
} catch (e) { bad++; console.log('ABBRUCH', e); }
await b.close();
console.log(bad ? `${bad} FEHLER` : 'OK');
process.exit(bad ? 1 : 0);
