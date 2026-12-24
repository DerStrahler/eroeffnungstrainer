// Gesamttest: Daten aus alpha 1.0 (IndexedDB Version 1) werden beim ersten Start von alpha 1.1 auf Version 2 gehoben,
// ohne dass Karten, Kurse, Partien, Bewertungen oder Monate verloren gehen.
//
//   node scripts/e2e/gt-upgrade.mjs <Beispieldaten.json> [http://localhost:5190/] [CDP-Port 9411] [Ausgabeordner]
//
// Beispieldaten: { games, evals, months, cards } (Karten mit course 'guide|…' wie in alpha 1.0).
// Ein eigener Kurs (origin 'auto') und ein Cache-Eintrag kommen im Skript dazu.
import { readFileSync } from 'node:fs';
import { launch } from './browser.mjs';

const [file, url = 'http://localhost:5190/', port = '9411', out = 'e2e-out'] = process.argv.slice(2);
if (!file) throw new Error('Beispieldaten fehlen');
const sample = JSON.parse(readFileSync(file, 'utf8'));
const user = sample.games[0]?.user ?? 'test';
const own = { id: `auto|white|rnbqkbnr/ppp1pppp/8/3p4/3P1B2/8/PPP1PPPP/RN1QKBNR b KQkq -`, name: 'Mein London', color: 'white', lines: [{ name: 'Hauptzug', sans: ['d4', 'd5', 'Bf4', 'Nf6', 'e3'] }], created: Date.now() - 86400e3 * 40, origin: 'auto' };
const cache = { key: 'c|test', at: Date.now(), data: [{ uci: 'e2e4', san: 'e4', cp: 30 }] };
const settings = { user, depth: 14, maxMove: 12, workers: 2, theme: 'auto', filter: { months: 12, tcs: ['bullet', 'blitz', 'rapid', 'daily'] } };

const b = await launch({ port: Number(port), out });
const fails = [];
const check = (ok, what) => {
  console.log(`${ok ? '✓' : '✗'} ${what}`);
  if (!ok) fails.push(what);
};
try {
  // 1. Gleiche Herkunft, aber ohne App: dort die Datenbank so anlegen, wie alpha 1.0 sie hatte
  await b.goto(url + 'engine/LICENSE.txt');
  const made = await b.ev(`(async () => {
    const data = ${JSON.stringify({ ...sample, courses: [own], cache: [cache] })};
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open('eroeffnungstrainer', 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        d.createObjectStore('games', { keyPath: 'id' }).createIndex('user', 'user');
        d.createObjectStore('months', { keyPath: 'key' });
        d.createObjectStore('evals', { keyPath: 'epd' });
        d.createObjectStore('cards', { keyPath: 'id' });
        d.createObjectStore('courses', { keyPath: 'id' });
        d.createObjectStore('cache', { keyPath: 'key' });
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    const tx = db.transaction(['games', 'months', 'evals', 'cards', 'courses', 'cache'], 'readwrite');
    for (const s of ['games', 'months', 'evals', 'cards', 'courses', 'cache']) for (const row of data[s]) tx.objectStore(s).put(row);
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    const v = db.version; const stores = [...db.objectStoreNames];
    db.close();
    localStorage.setItem('eroeffnungstrainer.settings', ${JSON.stringify(JSON.stringify(settings))});
    return { v, stores };
  })()`);
  check(made.v === 1 && made.stores.length === 6, `Datenbank Version 1 mit ${made.stores.length} Speichern angelegt`);

  // 2. App starten
  await b.goto(url + '#/');
  await b.until(`window.__store?.getState().ready || !!window.__store?.getState().fatal`, 20000);
  const fatal = await b.ev(`window.__store.getState().fatal`);
  check(!fatal, `App startet ohne Fehler${fatal ? ': ' + fatal : ''}`);
  const after = await b.ev(`(async () => {
    const db = await new Promise((res, rej) => { const r = indexedDB.open('eroeffnungstrainer'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    const all = (s) => new Promise((res) => { const q = db.transaction(s).objectStore(s).getAll(); q.onsuccess = () => res(q.result); });
    const out = { v: db.version, stores: [...db.objectStoreNames].sort() };
    for (const s of ['games', 'months', 'evals', 'cards', 'courses', 'cache']) out[s] = await all(s);
    db.close();
    const st = window.__store.getState();
    out.state = { cards: st.cards.size, courses: st.courses.size, games: st.games.length, evals: st.evals.size, repertoire: st.settings.repertoire, user: st.settings.user, theme: st.settings.theme };
    out.hash = location.hash;
    out.h1 = document.querySelector('h1')?.textContent ?? '';
    return out;
  })()`);
  check(after.v === 2, `Datenbank jetzt Version ${after.v}`);
  check(['packs', 'meta'].every((s) => after.stores.includes(s)), `neue Speicher packs und meta da (${after.stores.join(', ')})`);
  const same = (s, key) => {
    const a = new Map(sample[s].map((x) => [x[key], JSON.stringify(x)]));
    const c = after[s];
    return c.length === a.size && c.every((x) => a.get(x[key]) === JSON.stringify(x));
  };
  check(same('games', 'id'), `Partien unverändert (${after.games.length} von ${sample.games.length})`);
  check(same('evals', 'epd'), `Bewertungen unverändert (${after.evals.length} von ${sample.evals.length})`);
  check(same('months', 'key'), `Monate unverändert (${after.months.length} von ${sample.months.length})`);
  check(same('cards', 'id'), `Karten unverändert (${after.cards.length} von ${sample.cards.length})`);
  check(after.courses.length === 1 && JSON.stringify(after.courses[0]) === JSON.stringify(own), 'eigener Kurs unverändert');
  check(after.cache.length >= 1 && after.cache.some((x) => x.key === 'c|test'), 'Zwischenspeicher unverändert');
  check(after.state.cards === sample.cards.length, `Karten im Speicher der App: ${after.state.cards}`);
  check(after.state.courses === 1, `eigene Kurse in der App: ${after.state.courses}`);
  check(after.state.games === sample.games.length, `Partien in der App: ${after.state.games}`);
  check(after.state.user === user && after.state.theme === 'auto', `Einstellungen übernommen (Benutzer, Farbschema ${after.state.theme})`);
  console.log(`  Start: ${after.hash} „${after.h1}“, Repertoire: [${after.state.repertoire.join(', ')}]`);

  // 3. Oberfläche: Die alten Karten lassen sich üben, der eigene Kurs steht im Lexikon
  await b.goto(url + '#/ueben/fehler');
  await b.until(`window.__store?.getState().ready`, 20000);
  await b.sleep(600);
  check(await b.ev(`!!document.querySelector('.study-board')`), 'Übungen: Die alten Karten kommen dran');
  await b.goto(url + '#/lexikon');
  await b.until(`window.__store?.getState().ready`, 20000);
  await b.sleep(600);
  const tr = await b.ev(`({ own: [...document.querySelectorAll('main h2')].some((h) => h.textContent === 'Deine eigenen Kurse'), course: document.querySelector('main')?.innerText.includes('Mein London') })`);
  check(tr.own && tr.course, 'Lexikon: eigener Kurs „Mein London“ wird gezeigt');

  // 4. Nach der Wahl der Eröffnungen sind die Karten noch da und zählen für die Pakete
  await b.goto(url + '#/start');
  await b.until(`window.__store?.getState().ready`, 20000);
  await b.ev(`window.__store.getState().set({ repertoire: ['london', 'caro-kann', 'leningrad-dutch'] })`);
  await b.goto(url + '#/repertoire/london');
  await b.until(`!!document.querySelector('.page-head')`, 20000);
  await b.sleep(500);
  const pk = await b.ev(`({ head: document.querySelector('.page-head').innerText.replace(/\\n+/g, ' / '), cards: window.__store.getState().cards.size })`);
  check(pk.cards === sample.cards.length, `nach der Eröffnungswahl noch ${pk.cards} Karten; London: „${pk.head}“`);
  const errs = b.errors.filter((e) => !/favicon/.test(e));
  check(!errs.length, `keine Konsolenfehler${errs.length ? ': ' + errs.join(' | ') : ''}`);
} catch (e) {
  fails.push(String(e));
  console.log('FEHLER: ' + e.message);
} finally {
  await b.close();
}
console.log(fails.length ? `\n${fails.length} Prüfungen fehlgeschlagen` : '\nAlles bestanden');
process.exit(fails.length ? 1 : 0);
