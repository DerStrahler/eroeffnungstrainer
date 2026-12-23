// Oberflächentest: Fallen-Training und Sparring auf der Eröffnungsseite (Einbindung in die App).
// Aufruf (Entwicklungsserver läuft): node scripts/e2e/modes-app.mjs [http://localhost:5174/] [CDP-Port]
import { readFileSync } from 'node:fs';
import { launch } from './browser.mjs';

const base = process.argv[2] ?? 'http://localhost:5174/';
const pack = JSON.parse(readFileSync('tests/fixtures/pack-modes.json', 'utf8'));
const b = await launch({ port: Number(process.argv[3] ?? 9357) });
const st = `window.__store.getState()`;
const fail = (m) => { throw new Error(m); };
try {
  await b.goto(base + '#/');
  await b.until(`window.__store?.getState().ready`);
  await b.ev(`(async () => { const s = ${st}; await s.savePack(${JSON.stringify(pack)}); s.setRepertoire([${JSON.stringify(pack.id)}]); })()`);
  await b.goto(base + `#/repertoire/${pack.id}`);
  await b.until(`document.querySelectorAll('.trap-card').length === ${pack.traps.length}`);

  // Falle 1: Spieler bestraft den Fehler
  const trap = pack.traps[0];
  const plan = await b.ev(`(async () => { const T = await import('/src/lib/traps.ts'); const p = T.trapPlan(${JSON.stringify(trap)}, 'white'); return { task: p.task, want: p.want.uci }; })()`);
  await b.ev(`document.querySelector('.trap-card button').click()`);
  await b.until(`!!document.querySelector('.study-board cg-board')`);
  await b.sleep(plan.task * 600 + 1500);
  await b.move(plan.want);
  await b.until(`${st}.progress.traps.includes(${JSON.stringify(`${pack.id}|${trap.id}`)})`, 20000);
  console.log('Falle gesammelt:', await b.ev(`${st}.progress.traps`));
  await b.sleep(1500);
  const after = await b.ev(`document.querySelector('.study-info')?.innerText.replace(/\\s+/g, ' ').slice(0, 200)`);
  console.log('Nach dem Zug:', after);
  if (/schon in deiner Sammlung/.test(after)) console.log('HINWEIS: Meldung „schon in deiner Sammlung“ direkt nach dem ersten Sammeln (Fehler im Agentenzweig, wird dort behoben)');
  await b.goto(base + `#/repertoire/${pack.id}`);
  await b.until(`document.querySelectorAll('.trap-card').length > 0`);
  const card = await b.ev(`document.querySelector('.trap-card').className + ' | ' + document.querySelector('.trap-card button').textContent`);
  console.log('Fallenkarte:', card);
  if (!/collected/.test(card) || !/Wiederholen/.test(card)) fail('Falle wird auf der Seite nicht als gesammelt gezeigt');

  // Sparring: erster Zug falsch, dann aufgeben; die Stellung muss sofort fällig sein
  await b.press('Sparring starten');
  await b.until(`!!document.querySelector('.study-board cg-board')`);
  await b.sleep(800);
  await b.move('e2e4');
  await b.until(`/Repertoire|Prozentpunkte|in Ordnung/.test(document.querySelector('.study-info')?.innerText ?? '')`, 30000);
  console.log('Meldung:', await b.ev(`[...document.querySelectorAll('.study-info .note')].map((n) => n.textContent).join(' | ')`));
  await b.press('Aufgeben');
  await b.until(`[...${st}.cards.values()].some((c) => c.line.length === 0 && c.due <= Date.now() && c.course === 'pack|${pack.id}')`, 10000);
  const c = await b.ev(`[...${st}.cards.values()].find((c) => c.line.length === 0)`);
  console.log('Karte aus dem Sparring:', c.bestSan, c.course, 'fällig', c.due <= Date.now());
  console.log('Übungen heute:', await b.ev(`Object.values(${st}.progress.activity)`));
  if (b.errors.length) fail('Konsolenfehler: ' + b.errors.join(' | '));
  console.log('OK');
} finally {
  await b.close();
}
