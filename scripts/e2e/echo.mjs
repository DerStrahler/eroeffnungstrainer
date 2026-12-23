// Oberflächentest Partie-Echo: Repertoire wählen, Partien laden (aus E2E_GAMES), Meldungen prüfen, neuen Ast anlegen.
// Aufruf: E2E_GAMES=<Ordner mit arch.json, games.json> node scripts/e2e/echo.mjs [http://localhost:5174/] [CDP-Port] [Benutzer]
// Ohne Benutzer gilt der, dessen Archive in arch.json stehen.
import { readFileSync } from 'node:fs';
import { launch } from './browser.mjs';

const base = process.argv[2] ?? 'http://localhost:5174/';
if (!process.env.E2E_GAMES) throw new Error('E2E_GAMES fehlt');
const user = process.argv[4] ?? /player\/([^/]+)/.exec(readFileSync(`${process.env.E2E_GAMES}/arch.json`, 'utf8'))[1];
const b = await launch({ port: Number(process.argv[3] ?? 9352) });
const store = `window.__store.getState()`;
try {
  await b.goto(base + '#/start');
  await b.until(`document.querySelectorAll('.picker-step .option-card').length > 5`);
  await b.ev(`(()=>{const c=t=>[...document.querySelectorAll('.picker-step .option-card')].find(x=>x.querySelector('b').textContent.startsWith(t)).click(); c('London-System'); c('Caro-Kann'); c('Holländ');})()`);
  await b.press('Mit 3');
  await b.until(`location.hash === '#/' && window.__store?.getState().ready`);
  const t0 = Date.now();
  await b.ev(`(async()=>{ const s = ${store}; await s.runImport(${JSON.stringify(user)}); s.stopAnalysis(); })()`);
  console.log('Import:', await b.ev(`(async()=>{ const s = ${store}; return { games: s.games.length, last: s.lastImport, echo: s.progress.echo.length }; })()`), `${((Date.now() - t0) / 1000).toFixed(1)} s`);
  const kinds = await b.ev(`(async()=>{ const s = ${store}; const k = {}; for (const e of s.progress.echo) k[e.kind + ' ' + e.pack] = (k[e.kind + ' ' + e.pack] ?? 0) + 1; return k; })()`);
  console.log('Meldungen:', kinds);
  const lapsed = await b.ev(`(async()=>{ const s = ${store}; return [...s.cards.values()].filter((c) => c.due <= Date.now()).length; })()`);
  console.log('Sofort fällige Stellungen aus Abweichungen:', lapsed);
  await b.goto(base + '#/');
  await b.until(`document.querySelectorAll('.echo-item').length > 0`);
  const rows = await b.ev(`[...document.querySelectorAll('.echo-item p')].slice(0, 5).map((p) => p.textContent)`);
  console.log('Erste Meldungen:\n  ' + rows.join('\n  '));
  if (await b.ev(`[...document.querySelectorAll('button')].some((x) => x.textContent === 'Neuen Ast anlegen')`)) {
    await b.press('Neuen Ast anlegen');
    await b.until(`[...document.querySelectorAll('button')].some((x) => x.textContent === 'Neuer Ast angelegt' || x.textContent === 'Nochmal versuchen')`, 60000);
    const extra = await b.ev(`(async()=>{ const s = ${store}; return Object.entries(s.progress.extra).map(([k, v]) => [k, v.map((l) => l.name + ': ' + l.sans.join(' ') + ' (parent ' + l.parent + ')')]); })()`);
    console.log('Neuer Ast:', JSON.stringify(extra));
  } else console.log('Keine unbekannten Gegnerzüge in den letzten Partien');
  if (b.errors.length) throw new Error('Konsolenfehler: ' + b.errors.join(' | '));
  console.log('OK');
} finally {
  await b.close();
}
