// Oberflächentest „Vorschläge“: Auswahl der Eröffnungen ohne Partien, mit Partien aus E2E_GAMES und mit einer Eröffnung ohne Kurs.
// Aufruf: E2E_GAMES=<Ordner mit arch.json, games.json> node scripts/e2e/suggest.mjs [http://localhost:5174/] [CDP-Port] [voll|kurs]
// Mit „voll“ wartet der Test, bis Stockfish alle Stellungen geprüft hat (etwa eine Minute); mit „kurs“ prüft er nur, ob für eine
// Eröffnung ohne Kurs einer entsteht (ebenfalls etwa eine Minute).
import { mkdirSync, readFileSync } from 'node:fs';
import { launch } from './browser.mjs';

const [base = 'http://localhost:5174/', port = '9396', mode] = process.argv.slice(2);
const full = mode === 'voll';
if (!process.env.E2E_GAMES) throw new Error('E2E_GAMES fehlt');
const user = /player\/([^/]+)/.exec(readFileSync(`${process.env.E2E_GAMES}/arch.json`, 'utf8'))[1];
mkdirSync('e2e-out/suggest', { recursive: true });
const b = await launch({ port: +port });
let bad = 0;
const check = (ok, t) => { if (!ok) bad++; console.log(ok ? '✓' : '✗', t); };
const store = `window.__store.getState()`;
/** Vorschläge je Schritt: Name, Schild, Begründung, ob der erste Vorschlag ganz oben steht */
const fits = () => b.ev(`[...document.querySelectorAll('.picker-step')].slice(0, 3).map((s) => ({
  top: !!s.querySelector('.pack-grid > .fit:first-child'), names: [...s.querySelectorAll('.option-card > b')].map((x) => x.textContent),
  fit: [...s.querySelectorAll('.fit')].map((f) => ({ name: f.querySelector('b').textContent, tag: f.querySelector('.fit-tag').textContent, why: f.querySelector('.why').textContent, on: f.classList.contains('selected') })) }))`);
const wide = () => b.ev(`document.documentElement.scrollWidth - innerWidth`);
const open = async (hash) => { await b.goto(base + hash); await b.until(`document.querySelectorAll('.picker-step .option-card').length > 5`); await b.sleep(200); };
const print = (x) => x.forEach((s, i) => s.fit.forEach((f) => console.log(`    ${['Weiß ', '1.e4 ', '1.d4 '][i]} [${f.tag}] ${f.name}: ${f.why}`)));
async function ownGames() {
  // Ohne Partien
  await b.size(390, 844, true);
  await open('#/start');
  let f = await fits();
  print(f);
  check(f.every((s) => s.top && s.fit.length === 1 && s.fit[0].tag === 'Gut zum Einstieg' && !s.fit[0].on), 'ohne Partien: je Situation ein Einstiegstipp ganz oben, nichts vorausgewählt');
  check(f.every((s) => new Set(s.names).size === s.names.length), 'jede Eröffnung steht nur einmal da');
  check(await b.ev(`!!document.querySelector('.picker-basis #cc-user')`), 'das Feld für den chess.com-Namen steht in der Auswahl');
  check((await wide()) <= 0, 'Handy: nichts ragt seitlich heraus');
  await b.shot('e2e-out/suggest/handy-leer.png', true);

  // Name eingeben, Partien laden; Stockfish läuft danach von selbst
  await b.size(1280, 900, false);
  await b.ev(`(()=>{const i=document.querySelector('#cc-user');const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;set.call(i,${JSON.stringify(user)});i.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);
  await b.press('Partien laden');
  await b.until(`!${store}.importing && ${store}.games.length > 0 && !document.querySelector('.picker-basis #cc-user')`, 60000);
  await b.sleep(300);
  check((await b.ev('location.hash')) === '#/start', 'nach dem Laden bleibt man in der Auswahl');
  f = await fits();
  print(f);
  console.log('   ', await b.ev(`document.querySelector('.picker-basis p').innerText`));
  check(f.every((s) => s.top && s.fit.length >= 1), 'nach dem Laden stehen Vorschläge oben');
  check(f.some((s) => /In [\d.]+ deiner Partien gespielt/.test(s.fit[0].why)), 'mindestens ein Vorschlag nennt die eigenen Partien');
  // Die Zahl muss zu den Partien in der Auswahl passen (unabhängig nachgezählt)
  const n = await b.ev(`(async () => { const { applyFilter } = await import('/src/lib/tree.ts'); const { gameGroup } = await import('/src/lib/openings.ts'); const s = ${store}; const g = applyFilter(s.games, s.settings.filter); return { all: g.length, london: g.filter((x) => x.color === 'white' && gameGroup(x) === 'London System').length }; })()`);
  const said = Number(/In ([\d.]+) deiner/.exec(f[0].fit.find((x) => x.name === 'London-System')?.why ?? '')?.[1]?.replace('.', '') ?? -1);
  if (n.london >= 15) check(said === n.london, `London: Karte sagt ${said}, nachgezählt ${n.london}`);
  check(await b.ev(`document.querySelector('.picker-basis p').innerText.includes(${JSON.stringify(n.all.toLocaleString('de-DE'))})`), `Grundlage nennt ${n.all} Partien`);
  check(await b.ev(`(() => { const p = document.querySelector('.picker-basis .status .progress'); return !p || p.scrollHeight <= p.clientHeight + 1; })()`), 'der Text am Stockfish-Balken ist ganz zu sehen');
  check(await b.ev(`[...document.querySelectorAll('.option-card')].filter((c) => /^Gegen das (London|Englund)/.test(c.querySelector('b').textContent)).every((c) => /deiner Partien/.test(c.textContent) && !c.classList.contains('fit'))`), 'Kurse gegen Gegnerzüge zeigen deine Partien, werden aber nicht vorgeschlagen');
  await b.shot('e2e-out/suggest/pc-geladen.png', true);
  if (full) {
    const t0 = Date.now();
    while (await b.ev(`!!${store}.analysing`)) await b.sleep(3000);
    console.log(`    Stockfish fertig nach ${Math.round((Date.now() - t0) / 1000)} s`);
    f = await fits();
    print(f);
    check(f.flatMap((s) => s.fit).every((x) => !/mit \d+ % der Punkte/.test(x.why)), 'nach der Prüfung steht bei jeder oft gespielten Eröffnung ein Urteil');
    await b.shot('e2e-out/suggest/pc-fertig.png');
    await b.ev(`(document.documentElement.dataset.theme = 'dark', true)`);
    await b.sleep(200);
    await b.shot('e2e-out/suggest/pc-dunkel.png');
    await b.ev(`(document.documentElement.dataset.theme = 'light', true)`);
    // Das Urteil muss dem der Seite Analyse entsprechen
    await b.goto(base + '#/analyse');
    await b.until(`document.querySelectorAll('table.openings tbody tr').length > 0`);
    const rows = await b.ev(`[...document.querySelectorAll('table.openings tbody tr')].map((r) => ({ name: r.querySelector('a').textContent, text: r.querySelector('td:last-child').textContent }))`);
    const SAME = { 'gut da': 'Du kommst gut aus', ausgeglichen: 'Ausgeglichen', schlechter: 'schlechter aus', 'erst danach verloren': 'Punkte gehen später' };
    for (const x of f[0].fit) {
      const row = rows.find((r) => r.name === x.name);
      const want = Object.entries(SAME).find(([k]) => x.why.includes(k))?.[1];
      if (row && want) check(row.text.includes(want), `${x.name}: gleiches Urteil wie in der Analyse („${row.text}“)`);
    }
    await open('#/start');
  }
  await b.ev(`(${store}.stopAnalysis(), true)`);

  // Alle ersten Vorschläge annehmen; auch Kurse ohne festen Platz (Moderne Verteidigung) bleiben gewählt
  const names = f.map((s) => s.fit[0].name);
  for (let i = 0; i < 3; i++) {
    const p = await b.ev(`(()=>{const e=document.querySelectorAll('.picker-step')[${i}].querySelector('.fit');e.scrollIntoView({block:'center',behavior:'instant'});const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
    await b.mouse(p.x, p.y);
    await b.sleep(100);
  }
  f = await fits();
  check(f.every((s) => s.fit[0].on), 'angeklickte Vorschläge sind gewählt');
  check(await b.ev(`[...document.querySelectorAll('.picker-step')].slice(0, 3).every((s) => s.classList.contains('done'))`), 'alle drei Schritte sind abgehakt');
  await b.press(`Mit ${new Set(names).size}`);
  await b.until(`location.hash === '#/' && document.querySelectorAll('.pack-card').length === ${new Set(names).size}`);
  const cards = await b.ev(`[...document.querySelectorAll('.pack-card h3')].map((x) => x.textContent)`);
  check(names.every((x) => cards.includes(x)), `im Repertoire: ${cards.join(', ')}`);
  await open('#/start');
  f = await fits();
  check(f.every((s) => s.fit[0].on), 'beim Ändern sind sie noch gewählt');

  // Nur unter „Noch mehr vertiefen“ gewählt: gilt oben nicht als Hauptwahl
  await b.ev(`(${store}.setRepertoire(['basis-italian', 'london']), true)`);
  await open('#/start');
  f = await fits();
  const main = await b.ev(`[...document.querySelectorAll('.picker-step')[0].querySelectorAll('.option-card.selected b')].map((x) => x.textContent)`);
  if (f[0].fit[0].name === 'London-System') check(!f[0].fit[0].on && main.join() === 'Italienische Partie', `als zusätzliche Eröffnung gewählt, oben bleibt ${main.join()} die Hauptwahl`);

}

/** Eröffnung ohne Kurs: Philidor mit Schwarz */
async function noCourse() {
  await open('#/start');
  await b.ev(`(async () => {
    const { walk, START } = await import('/src/lib/chess.ts');
    const sans = 'e4 e5 Nf3 d6 d4 exd4 Nxd4 Nf6 Nc3 Be7 Be2 O-O O-O Re8 Re1 Bf8 Bf3 Nbd7 b3 Ne5 Bb2'.split(' ');
    const st = walk(sans);
    const g = (i) => ({ id: 'p' + i, user: 'x', url: '', t: Date.now(), tc: 'blitz', base: 300, color: 'black', score: i % 2, reason: '', my: 1000, opp: 1000, oppName: 'Gegner', plies: 21, sans, ucis: st.map((s) => s.uci), epds: [START, ...st.map((s) => s.epd)], spent: [] });
    window.__store.setState({ games: Array.from({ length: 24 }, (_, i) => g(i)) });
    return true;
  })()`);
  await b.until(`[...document.querySelectorAll('.fit.own b')].some((x) => x.textContent === 'Philidor-Verteidigung')`);
  let f = await fits();
  print(f);
  await b.size(390, 844, true);
  await b.sleep(200);
  check((await wide()) <= 0, 'Handy mit Vorschlägen: nichts ragt heraus');
  await b.shot('e2e-out/suggest/handy-philidor.png', true);
  await b.size(1280, 900, false);
  await b.press('Kurs dafür erstellen');
  await b.until(`!!document.querySelector('.fit.own .progress') || !!document.querySelectorAll('.picker-step')[1].querySelector('.fit.selected')`, 5000);
  await b.until(`[...document.querySelectorAll('.picker-step')[1].querySelectorAll('.option-card.selected b')].some((x) => x.textContent === 'Philidor-Verteidigung')`, 90000);
  f = await fits();
  print(f);
  check(f[1].fit[0].name === 'Philidor-Verteidigung' && f[1].fit[0].on && f[1].names.filter((x) => x === 'Philidor-Verteidigung').length === 1, 'der neue Kurs ist erstellt, vorgeschlagen und gewählt');
}

try {
  if (mode === 'kurs') await noCourse();
  else await ownGames();
  check(!b.errors.length, `keine Fehler in der Konsole ${b.errors.slice(0, 3).join(' | ')}`);
} catch (e) {
  bad++;
  console.log('ABBRUCH', e);
  await b.shot('e2e-out/suggest/abbruch.png').catch(() => {});
}
await b.close();
console.log(bad ? `${bad} FEHLER` : 'OK');
process.exit(bad ? 1 : 0);
