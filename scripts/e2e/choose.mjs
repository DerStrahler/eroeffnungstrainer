// Oberflächentest: Auswahl mit den Feldern Weiß und Schwarz, Hinweis bei mehreren neuen Eröffnungen, Eröffnungen für die
// Tagesrunde ausschalten, frühere Adressen der Seite „Training“.
// Aufruf (Entwicklungsserver läuft): node scripts/e2e/choose.mjs [http://localhost:5174/] [CDP-Port]
import { mkdirSync } from 'node:fs';
import { launch } from './browser.mjs';

const [base = 'http://localhost:5174/', port = '9398'] = process.argv.slice(2);
mkdirSync('e2e-out/choose', { recursive: true });
const b = await launch({ port: +port });
let bad = 0;
const check = (ok, t) => { if (!ok) bad++; console.log(ok ? '✓' : '✗', t); };
const store = `window.__store.getState()`;
const wide = () => b.ev(`document.documentElement.scrollWidth - innerWidth`);
const text = (sel) => b.ev(`document.querySelector(${JSON.stringify(sel)})?.innerText.replace(/\\s+/g, ' ') ?? null`);
const open = async (hash) => { await b.goto(base + hash); await b.until(`window.__store?.getState().ready`); await b.sleep(300); };
/** Helligkeit des Hintergrunds, 0 bis 255 */
const light = (sel) => b.ev(`(() => { const [r, g, b] = getComputedStyle(document.querySelector(${JSON.stringify(sel)})).backgroundColor.match(/\\d+/g).map(Number); return Math.round(0.3 * r + 0.59 * g + 0.11 * b); })()`);
const badge = () => b.ev(`+(document.querySelector('nav .badge')?.textContent ?? 0)`);
try {
  // Zwei Felder
  await b.size(1280, 900);
  await open('#/start');
  await b.until(`document.querySelectorAll('.option-card').length > 5`);
  const heads = await b.ev(`[...document.querySelectorAll('.picker-sides > section h2')].map((x) => x.textContent)`);
  check(heads.join() === 'Mit Weiß,Mit Schwarz', `genau zwei Felder: ${heads.join(', ')}`);
  for (const theme of ['light', 'dark']) {
    await b.ev(`(document.documentElement.dataset.theme = '${theme}', true)`);
    const [w, s] = [await light('.picker-side.white'), await light('.picker-side.black')];
    check(w > 240 && s < 40, `${theme === 'light' ? 'helles' : 'dunkles'} Farbschema: Feld für Weiß ist hell (${w}), für Schwarz dunkel (${s})`);
  }
  await b.ev(`(document.documentElement.dataset.theme = 'light', true)`);
  const seg = await b.ev(`[...document.querySelectorAll('.picker-side')].map((s) => [...s.querySelectorAll('.seg button')].map((x) => x.textContent.replace('Tipp', '')).join('/'))`);
  check(seg[0] === '1.e4/1.d4/Andere' && seg[1] === 'Gegen 1.e4/Gegen 1.d4', `Rubriken: ${seg.join(' und ')}`);
  check(await b.ev(`[...document.querySelectorAll('.side-king piece')].every((x) => getComputedStyle(x).backgroundImage !== 'none')`), 'in jedem Feld steht der König der Farbe');
  // Jede Eröffnung ist über die Rubriken erreichbar
  const seen = await b.ev(`(async () => {
    const names = new Set();
    for (const t of document.querySelectorAll('.picker-side .seg button')) { t.click(); await new Promise((r) => setTimeout(r, 60)); for (const x of document.querySelectorAll('.option-card > b')) names.add(x.textContent); }
    return [...${store}.packs.values()].map((p) => p.name).filter((n) => !names.has(n));
  })()`);
  check(!seen.length, `alle Kurse stehen in einer Rubrik ${seen.join(', ')}`);

  // Beliebig viele, Hinweis ab der zweiten neuen
  check(await b.ev(`[...document.querySelectorAll('.picker button')].some((x) => x.textContent === 'Wähle mindestens eine Eröffnung' && x.disabled)`), 'ohne Wahl geht es nicht weiter');
  await b.choose('London-System');
  check((await text('.picker-bar .note')) === null, 'eine Eröffnung: kein Hinweis');
  await b.choose('Italienische', 'Spanisch', 'Damengambit', 'Caro-Kann', 'Skandinavisch', 'Slawisch', 'Holländ');
  const n = await b.ev(`document.querySelectorAll('.picker-chosen li').length`);
  check(n === 8 && (await text('.picker-side.white .side-count')) === '4 gewählt' && (await text('.picker-side.black .side-count')) === '4 gewählt', `acht Eröffnungen gleichzeitig gewählt (${n})`);
  const hint = await text('.picker-bar .note');
  check(/^8 neue Eröffnungen auf einmal\. .* und 6 weitere hast du hier noch nicht geübt/.test(hint ?? ''), `Hinweis: „${hint}“`);
  await b.shot('e2e-out/choose/pc.png');
  await b.size(375, 812, true);
  await b.sleep(200);
  check((await wide()) <= 0 && (await b.ev('innerWidth')) === 375, 'Handy: nichts ragt seitlich heraus');
  check(await b.ev(`document.querySelector('.picker-bar').getBoundingClientRect().height < innerHeight * 0.45`), 'Handy: Die Leiste mit Hinweis lässt mehr als die Hälfte frei');
  await b.shot('e2e-out/choose/handy.png');
  await b.press('Verstanden');
  check((await text('.picker-bar .note')) === null, '„Verstanden“ blendet den Hinweis aus');
  for (const x of ['Italienische', 'Spanisch', 'Damengambit', 'Skandinavisch', 'Slawisch']) await b.press(x, '.picker-chosen button');
  check((await b.ev(`document.querySelectorAll('.picker-chosen li').length`)) === 3, 'fünf in der Leiste wieder abgewählt');
  await b.shot('e2e-out/choose/handy-leiste.png');
  // Suche: fertiger Kurs aus einer anderen Rubrik
  await b.ev(`(() => { const i = document.querySelector('.picker-side.white input[type=search]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'Wiener'); i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await b.press('Wiener', '.hits button');
  check(await b.ev(`document.querySelector('.picker-side.white .seg [aria-pressed=true]').textContent.startsWith('1.e4') && [...document.querySelectorAll('.option-card.selected b')].some((x) => x.textContent.startsWith('Wiener'))`), 'Suche wählt den Kurs und zeigt seine Rubrik');
  await b.press('Wiener', '.picker-chosen button');
  await b.press('Mit 3');
  await b.until(`location.hash === '#/' && document.querySelectorAll('.pack-card').length === 3`);

  // Pausieren: je eine fällige Karte in London und Caro-Kann
  await b.size(1280, 900);
  await b.ev(`(async () => {
    const { indexPack } = await import('/src/lib/repertoire.ts');
    const s = ${store};
    const cards = new Map(s.cards);
    for (const id of ['london', 'caro-kann']) {
      const p = s.packs.get(id), l = indexPack(p).lines[0], epd = l.own[2];
      cards.set(p.side + '|' + epd, { id: p.side + '|' + epd, color: p.side, epd, line: l.line.sans.slice(0, l.steps.findIndex((x) => x.epd === epd) + 1), source: 'kurs', opening: p.name, course: 'pack|' + id, best: l.moves.get(epd), bestSan: '', box: 1, due: Date.now() - 1000, reps: 1, lapses: 0, added: 0 });
    }
    window.__store.setState({ cards });
    return true;
  })()`);
  await b.sleep(300);
  check((await badge()) === 2, 'zwei Stellungen fällig');
  const names = await b.ev(`[...document.querySelectorAll('.switch')].map((x) => x.getAttribute('aria-label') + ': ' + x.getAttribute('aria-checked'))`);
  check(names.length === 3 && names.every((x) => /in der Tagesrunde: true$/.test(x)), 'am Anfang sind alle drei in der Tagesrunde');
  const flip = async (name) => { const p = await b.ev(`(() => { const e = [...document.querySelectorAll('.switch')].find((x) => x.getAttribute('aria-label').startsWith(${JSON.stringify(name)})); e.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`); await b.mouse(p.x, p.y); await b.sleep(150); };
  await flip('London-System');
  await flip('Holländisch');
  check((await badge()) === 1, 'London pausiert: Seine Stellung zählt nicht mehr');
  let daily = await text('.daily');
  check(/Im Fokus: Caro-Kann\. 2 Eröffnungen haben Pause/.test(daily) && /^Tagesrunde.* 1 Stellung wartet/.test(daily), `Startseite: „${daily}“`);
  await b.shot('e2e-out/choose/repertoire.png', true);
  await open('#/');
  check((await b.ev(`${store}.settings.paused.join()`)) === 'london,leningrad-dutch' && (await b.ev(`document.querySelectorAll('.pack-card.paused').length`)) === 2, 'bleibt nach dem Neuladen');
  // Die Karten standen nur im Speicher: Jetzt bringt die Runde eine neue Variante, und die muss aus Caro-Kann sein
  await open('#/tagesrunde');
  await b.until(`!!document.querySelector('.study-board cg-board')`);
  check(/Caro-Kann/.test(await text('main')) && (await b.ev(`document.querySelector('.study-board .cg-wrap').classList.contains('orientation-black')`)), 'Tagesrunde: Die neue Variante kommt aus Caro-Kann');
  await open('#/');
  await flip('Caro-Kann');
  daily = await text('.daily');
  check(/Alle deine Eröffnungen haben gerade Pause/.test(daily) && (await badge()) === 0, `alle aus: „${daily}“`);
  await open('#/tagesrunde');
  check(/haben gerade Pause/.test(await text('main')), 'die Tagesrunde sagt es auch');
  await open('#/');
  await b.press('Alle einschalten');
  check((await b.ev(`${store}.settings.paused.length`)) === 0 && (await b.ev(`document.querySelectorAll('.switch[aria-checked=true]').length`)) === 3, '„Alle einschalten“ beendet die Pause');
  // Wer eine pausierte Eröffnung herausnimmt und neu wählt, fängt ohne Pause an
  await flip('London-System');
  await b.ev(`(${store}.setRepertoire(['caro-kann']), ${store}.setRepertoire(['caro-kann', 'london']), true)`);
  check((await b.ev(`${store}.settings.paused.length`)) === 0, 'neu gewählt heißt ohne Pause');

  // Kein Training mehr im Menü; alte Lesezeichen landen richtig
  const nav = await b.ev(`[...document.querySelectorAll('nav.top a')].map((x) => x.textContent.trim())`);
  check(!nav.some((x) => /Training$/.test(x)), `Menü: ${nav.filter(Boolean).join(', ')}`);
  for (const [from, to] of [['training', '#/'], ['training/kurs/guide|caro-kann', '#/repertoire/caro-kann'], ['training/kurs/guide|italian', '#/repertoire/basis-italian'], ['training/fehler', '#/ueben/fehler']]) {
    await open('#/' + from);
    check((await b.ev('decodeURIComponent(location.hash)')) === to && !!(await text('main')), `${from} führt nach ${await b.ev('decodeURIComponent(location.hash)')}`);
  }
  await open('#/ueben/fehler');
  check(await b.ev(`document.querySelector('nav.top [aria-current]')?.textContent.trim() === 'Analyse' && !!document.querySelector('main a[href="#/analyse"]')`), 'Übungen gehören zur Seite Analyse und führen dorthin zurück');
  await b.ev(`(window.__store.setState({ courses: new Map([['x', { id: 'x', name: 'Mein Kurs', color: 'white', lines: [{ name: 'Eins', sans: ['e4', 'e5', 'Nf3'] }], created: 1, origin: 'auto' }]]) }), location.hash = '#/lexikon', true)`);
  await b.until(`[...document.querySelectorAll('main h2')].some((x) => x.textContent === 'Deine eigenen Kurse')`);
  await b.press('Mein Kurs');
  await b.until(`document.querySelector('main h1')?.textContent.startsWith('Mein Kurs')`);
  check(true, 'eigene Kurse aus alpha 1.0 stehen im Lexikon und öffnen sich');
  check(!b.errors.length, `keine Fehler in der Konsole ${b.errors.slice(0, 3).join(' | ')}`);
} catch (e) {
  bad++;
  console.log('ABBRUCH', e);
  await b.shot('e2e-out/choose/abbruch.png').catch(() => {});
}
await b.close();
console.log(bad ? `${bad} FEHLER` : 'OK');
process.exit(bad ? 1 : 0);
