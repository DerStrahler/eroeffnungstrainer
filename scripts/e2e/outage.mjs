// Oberflächentest „Ausfall“: Die Meisterdatenbank von Lichess antwortet nicht, während die App einen Kurs zusammenstellt.
// Erwartet: eine Meldung mit „Nochmal versuchen“, und nichts Halbes wird gespeichert.
// Aufruf: node scripts/e2e/outage.mjs [http://localhost:5174/] [CDP-Port] [auswahl|lexikon]
import { mkdirSync } from 'node:fs';
import { launch } from './browser.mjs';

const [base = 'http://localhost:5174/', port = '9397', mode = 'auswahl'] = process.argv.slice(2);
mkdirSync('e2e-out/outage', { recursive: true });
const b = await launch({ port: +port });
let bad = 0;
const check = (ok, t) => { if (!ok) bad++; console.log(ok ? '✓' : '✗', t); };
const store = `window.__store.getState()`;
/** Datenbank sperren; ohne Network.enable nimmt der Browser die Sperre an, ohne sie zu beachten, deshalb nachprüfen */
const block = async (on) => {
  await b.send('Network.enable');
  await b.send('Network.setBlockedURLs', { urls: on ? ['*explorer.lichess.org*'] : [] });
  if (on && (await b.ev(`fetch('https://explorer.lichess.org/masters?moves=1&topGames=0').then(() => true, () => false)`))) throw new Error('Die Sperre der Meisterdatenbank wirkt nicht');
};
/** selbst erstellte Kurse: im laufenden Speicher und in der Datenbank */
const autos = () => b.ev(`(async () => {
  const { db } = await import('/src/lib/db.ts');
  const show = (ps) => ps.filter((p) => p.origin === 'automatisch').map((p) => ({ id: p.id, lines: p.lines.length, plies: Math.max(...p.lines.map((l) => l.sans.length)) }));
  return { ram: show([...${store}.packs.values()]), disk: show(await (await db()).getAll('packs')), rep: ${store}.settings.repertoire };
})()`);
const nothing = (a) => !a.ram.length && !a.disk.length && !a.rep.length;
const note = `[...document.querySelectorAll('.note.bad')].map((x) => x.innerText).join(' ')`;
const wide = () => b.ev(`document.documentElement.scrollWidth - innerWidth`);
const secs = (t) => Math.round((Date.now() - t) / 100) / 10;

async function picker() {
  const second = `document.querySelectorAll('.picker-step')[1]`;
  await b.goto(base + '#/start');
  await b.until(`document.querySelectorAll('.picker-step .option-card').length > 5`);
  await b.ev(`(async () => {
    const { walk, START } = await import('/src/lib/chess.ts');
    const sans = 'e4 e5 Nf3 d6 d4 exd4 Nxd4 Nf6 Nc3 Be7 Be2 O-O O-O Re8 Re1 Bf8 Bf3 Nbd7 b3 Ne5 Bb2'.split(' ');
    const st = walk(sans);
    const g = (i) => ({ id: 'p' + i, user: 'x', url: '', t: Date.now(), tc: 'blitz', base: 300, color: 'black', score: i % 2, reason: '', my: 1000, opp: 1000, oppName: 'Gegner', plies: 21, sans, ucis: st.map((s) => s.uci), epds: [START, ...st.map((s) => s.epd)], spent: [] });
    window.__store.setState({ games: Array.from({ length: 24 }, (_, i) => g(i)) });
    return true;
  })()`);
  await b.until(`!!${second}.querySelector('.fit.own')`);

  // 1. Von Anfang an nicht erreichbar
  await block(true);
  let t = Date.now();
  await b.press('Kurs dafür erstellen');
  await b.until(`!${second}.querySelector('.fit.own .progress')`, 60000);
  let text = await b.ev(note);
  console.log(`    nach ${secs(t)} s: ${text}`);
  check(/Meisterdatenbank/.test(text) && /nicht erstellt/.test(text), 'Ausfall von Anfang an: Die App sagt, dass es an der Meisterdatenbank liegt');
  check(secs(t) < 20, 'die Meldung kommt in unter 20 Sekunden');
  check(nothing(await autos()), 'nichts gespeichert, nichts ins Repertoire aufgenommen');
  check(await b.ev(`!!${second}.querySelector('.fit.own')`), 'der Vorschlag steht noch da');
  await b.ev(`(document.querySelector('.fit.own')?.scrollIntoView({ block: 'center' }), true)`);
  await b.shot('e2e-out/outage/auswahl-pc.png');
  await b.size(390, 844, true);
  await b.ev(`(document.querySelector('.fit.own')?.scrollIntoView({ block: 'center' }), true)`);
  await b.sleep(200);
  check((await wide()) <= 0, 'Handy mit Meldung: nichts ragt heraus');
  await b.shot('e2e-out/outage/auswahl-handy.png');
  await b.size(1280, 900, false);

  // 2. Mittendrin weg: Nach 12 Antworten kommt nichts mehr
  await block(false);
  await b.ev(`(() => { const real = window.__fetch ??= window.fetch; let n = 0; window.fetch = (u, o) => (String(u).includes('explorer.lichess.org') && ++n > 12 ? Promise.reject(new TypeError('Failed to fetch')) : real(u, o)); return true; })()`);
  t = Date.now();
  await b.press('Nochmal versuchen');
  await b.until(`!!${second}.querySelector('.fit.own .progress')`, 5000);
  check(!(await b.ev(note)), 'beim neuen Versuch verschwindet die alte Meldung');
  await b.until(`!${second}.querySelector('.fit.own .progress')`, 60000);
  text = await b.ev(note);
  console.log(`    nach ${secs(t)} s: ${text}`);
  check(/Meisterdatenbank/.test(text), 'Ausfall mittendrin: dieselbe Meldung');
  check(nothing(await autos()), 'auch mittendrin wird kein verkürzter Kurs gespeichert');

  // 3. Wieder erreichbar
  await b.ev(`(window.fetch = window.__fetch, true)`);
  t = Date.now();
  await b.press('Nochmal versuchen');
  await b.until(`[...${second}.querySelectorAll('.option-card.selected b')].some((x) => x.textContent === 'Philidor-Verteidigung')`, 90000);
  let a = await autos();
  console.log(`    nach ${secs(t)} s: ${JSON.stringify(a)}`);
  check(a.disk.length === 1 && a.disk[0].lines >= 4 && a.disk[0].plies >= 12, 'wieder erreichbar: „Nochmal versuchen“ liefert den vollständigen Kurs');
  check(!(await b.ev(note)), 'keine Meldung mehr');
  const full = a.disk[0].lines;

  // 4. Ein früher gespeicherter, fast leerer Kurs lässt sich über die Suche ersetzen
  await b.ev(`(async () => { const s = ${store}; const p = [...s.packs.values()].find((x) => x.origin === 'automatisch'); await s.savePack({ ...p, lines: p.lines.slice(0, 1) }); return true; })()`);
  check((await autos()).disk[0].lines === 1, 'Ausgangslage: fast leerer Kurs aus einem früheren Ausfall');
  await b.ev(`(() => { const i = ${second}.querySelector('input[type=search]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'Philidor-V'); i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await b.press('Philidor-Verteidigung', '.hits button');
  await b.until(`${store}.packs.get(${JSON.stringify(a.disk[0].id)}).lines.length > 1`, 60000);
  a = await autos();
  check(a.disk.length === 1 && a.disk[0].lines === full, `über die Suche neu erstellt: wieder ${a.disk[0].lines} Varianten`);

  // 5. Suche im Feld „Andere Eröffnung“ bei Ausfall
  await block(true);
  await b.ev(`(() => { const i = ${second}.querySelector('input[type=search]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'Aljechin'); i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await b.press('Aljechin', '.hits button');
  await b.until(`!!${second}.querySelector('.other .note.bad')`, 60000);
  check(await b.ev(`[...${second}.querySelectorAll('.other .note.bad button')].some((x) => x.textContent === 'Nochmal versuchen')`), 'auch bei der Suche steht „Nochmal versuchen“ in der Meldung');
  check((await autos()).disk.length === 1, 'auch bei der Suche wird nichts Halbes gespeichert');
  await b.ev(`(${second}.querySelector('.other').scrollIntoView({ block: 'center' }), true)`);
  await b.shot('e2e-out/outage/suche-pc.png');
}

async function lexicon() {
  await b.goto(base + '#/lexikon/' + encodeURIComponent('Philidor Defense'));
  await b.until(`[...document.querySelectorAll('.builder button')].some((x) => x.textContent.includes('Varianten zusammenstellen'))`);
  await block(true);
  const t = Date.now();
  await b.press('Varianten zusammenstellen');
  await b.until(`!document.querySelector('.builder .progress')`, 60000);
  const text = await b.ev(note);
  console.log(`    nach ${secs(t)} s: ${text}`);
  check(/Meisterdatenbank/.test(text) && /nicht erstellt/.test(text), 'Lexikon: Die App sagt, dass es an der Meisterdatenbank liegt');
  check(nothing(await autos()), 'nichts gespeichert, nichts ins Repertoire aufgenommen');
  check((await b.ev('location.hash')).startsWith('#/lexikon'), 'man bleibt auf der Lexikonseite');
  check(await b.ev(`[...document.querySelectorAll('.builder button')].some((x) => x.textContent === 'Nochmal versuchen')`), 'der Knopf heißt jetzt „Nochmal versuchen“');
  await b.ev(`(document.querySelector('.builder').scrollIntoView({ block: 'center' }), true)`);
  await b.shot('e2e-out/outage/lexikon-pc.png');

  // Hängende Anfrage: Es kommt weder Antwort noch Fehler
  await b.ev(`(() => { window.fetch = (u, o) => new Promise((_, no) => o?.signal?.addEventListener('abort', () => no(o.signal.reason))); return true; })()`);
  const h = Date.now();
  await b.press('Nochmal versuchen');
  await b.until(`!!document.querySelector('.builder .progress')`, 5000);
  await b.until(`!document.querySelector('.builder .progress')`, 40000);
  console.log(`    nach ${secs(h)} s: ${await b.ev(note)}`);
  check(/Meisterdatenbank/.test(await b.ev(note)) && nothing(await autos()), 'hängt die Datenbank, kommt die Meldung nach kurzer Wartezeit');
}

try {
  if (mode === 'lexikon') await lexicon();
  else await picker();
  // Die gesperrten Anfragen meldet der Browser selbst als Fehler; alles andere darf nicht vorkommen
  const errors = b.errors.filter((e) => !/explorer\.lichess\.org/.test(e));
  check(!errors.length, `keine Fehler in der Konsole ${errors.slice(0, 3).join(' | ')}`);
} catch (e) {
  bad++;
  console.log('ABBRUCH', e);
  await b.shot('e2e-out/outage/abbruch.png').catch(() => {});
}
await b.close();
console.log(bad ? `${bad} FEHLER` : 'OK');
process.exit(bad ? 1 : 0);
