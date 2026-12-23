// Oberflächentest: Eröffnungen wählen, Tagesrunde mit neuer Variante (lernen und abfragen), danach wächst der Ast.
// Aufruf (Entwicklungsserver läuft): node scripts/e2e/daily.mjs [http://localhost:5174/] [CDP-Port]
import { launch } from './browser.mjs';

const base = process.argv[2] ?? 'http://localhost:5174/';
const b = await launch({ port: Number(process.argv[3] ?? 9350) });
const fail = (m) => { throw new Error(m); };
try {
  await b.goto(base + '#/start');
  await b.until(`document.querySelectorAll('.picker-step .option-card').length > 5`);
  await b.ev(`(()=>{const c=t=>[...document.querySelectorAll('.picker-step .option-card')].find(x=>x.querySelector('b').textContent.startsWith(t)).click(); c('London-System'); c('Caro-Kann'); c('Holländ');})()`);
  await b.press('Mit 3');
  await b.until(`location.hash === '#/' && document.querySelectorAll('.pack-card').length === 3`);
  console.log('Startseite mit', await b.ev(`document.querySelectorAll('.pack-card').length`), 'Eröffnungen');
  await b.sleep(400);

  await b.goto(base + '#/tagesrunde');
  await b.until(`!!document.querySelector('.note b') && !!document.querySelector('.study-board cg-board')`);
  const plan = await b.ev(`(async()=>{
    const R = await import('/src/lib/repertoire.ts');
    const st = window.__store.getState();
    const name = document.querySelector('.note b').textContent;
    const pack = [...st.packs.values()].find((p) => p.name === name);
    const line = R.nextLine(pack, st.cards);
    const info = R.indexPack(pack).lines.find((x) => x.line.id === line.id);
    return { pack: pack.id, side: pack.side, line: line.id, name: line.name, ucis: info.steps.map((s) => s.uci) };
  })()`);
  console.log('Neue Variante:', plan.pack, '/', plan.name, `(${plan.ucis.length} Halbzüge)`);
  const me = plan.side === 'white' ? 0 : 1;
  const playLine = async () => {
    for (let p = me; p < plan.ucis.length; p += 2) {
      // warten, bis der Gegnerzug davor auf dem Brett steht
      await b.until(`document.querySelectorAll('.movelist li').length === ${p} || (${p} === 0 && !document.querySelector('.movelist'))`, 8000);
      await b.sleep(350);
      await b.move(plan.ucis[p]);
    }
  };
  await playLine();
  await b.press('Ohne Hilfe spielen');
  await b.sleep(300);
  await playLine();
  await b.until(`[...document.querySelectorAll('button')].some((x) => x.textContent === 'Zur Übersicht')`, 15000);
  const state = await b.ev(`(async()=>{
    const R = await import('/src/lib/repertoire.ts');
    const st = window.__store.getState();
    const m = R.treeModel(st.packs.get('${plan.pack}'), st.cards);
    return { stage: m.branches.find((x) => x.id === '${plan.line}').stage, cards: st.cards.size, today: Object.values(st.progress.activity)[0] };
  })()`);
  console.log('Nach der Abfrage:', state);
  if (state.stage !== 'bronze') fail(`Ast sollte Bronze sein, ist ${state.stage}`);
  await b.press('Zur Übersicht');
  await b.until(`document.body.innerText.includes('Runde geschafft')`);
  await b.press('Zum Baum');
  await b.until(`!!document.querySelector('.celebrate')`, 5000);
  console.log('Startseite meldet:', await b.ev(`document.querySelector('.celebrate').textContent`));
  console.log('Serie:', await b.ev(`document.querySelector('.streak').innerText.replace(/\\s+/g, ' ')`));
  // Beim zweiten Ansehen ist das Wachstum gemerkt und wird nicht erneut gefeiert
  await b.goto(base + '#/');
  await b.sleep(800);
  if (await b.ev(`!!document.querySelector('.celebrate')`)) fail('Wachstum wurde doppelt gefeiert');
  await b.goto(base + `#/repertoire/${plan.pack}`);
  await b.until(`!!document.querySelector('.line-detail')`);
  console.log('Eröffnungsseite:', await b.ev(`document.querySelector('.page-head').innerText.replace(/\\s+/g, ' ')`));
  if (b.errors.length) fail('Konsolenfehler: ' + b.errors.join(' | '));
  console.log('OK');
} finally {
  await b.close();
}
