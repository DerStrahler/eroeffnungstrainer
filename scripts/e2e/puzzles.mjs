// Oberflächentest Rätsel: Eröffnungsseite öffnen, ein Rätsel lösen, eines falsch beginnen und die Lösung zeigen,
// Auswertung und gespeicherten Lernstand prüfen. Aufruf: node scripts/e2e/puzzles.mjs [http://localhost:5174/] [CDP-Port] [Paket, Standard london]
import { Chess } from 'chessops/chess';
import { parseFen } from 'chessops/fen';
import { makeUci, parseUci } from 'chessops/util';
import { launch } from './browser.mjs';

/** Ein legaler Zug nach dem ersten Gegnerzug, der nicht die Lösung ist und nicht matt setzt */
function wrongMove(p) {
  const pos = Chess.fromSetup(parseFen(p.fen).unwrap()).unwrap();
  pos.play(parseUci(p.moves[0]));
  for (const [from, dests] of pos.allDests())
    for (const to of dests) {
      const u = makeUci({ from, to });
      if (u === p.moves[1]) continue;
      const t = pos.clone();
      t.play(parseUci(u));
      if (!t.isCheckmate()) return u;
    }
}

const base = process.argv[2] ?? 'http://localhost:5174/';
const PACK = process.argv[4] ?? 'london';
const b = await launch({ port: Number(process.argv[3] ?? 9354) });
const st = `window.__store.getState()`;
const fail = (m) => { throw new Error(m); };
try {
  await b.goto(base + '#/');
  await b.until(`window.__store?.getState().ready`);
  await b.ev(`${st}.setRepertoire([${JSON.stringify(PACK)}])`);
  await b.goto(base + '#/repertoire/' + PACK);
  await b.until(`[...document.querySelectorAll('button')].some((x) => x.textContent === '5 Rätsel lösen')`);
  console.log('Abschnitt:', await b.ev(`document.querySelector('.puzzles p').textContent`));
  await b.press('5 Rätsel lösen');
  // Rätsel aus der laufenden Runde lesen: Lösung steht in den Daten
  const current = async () => b.ev(`(async () => {
    const set = await (await import('/src/lib/puzzles.ts')).loadPuzzles(${JSON.stringify(PACK)});
    const no = Number(document.querySelector('.crumb').textContent.match(/Rätsel (\\d+) von/)[1]);
    const id = document.querySelector('.study-info a[href*="training"]').textContent.replace('Rätsel ', '');
    return { no, p: set.puzzles.find((x) => x.id === id) };
  })()`);
  await b.until(`!!document.querySelector('.puzzle cg-board')`);
  let { no, p } = await current();
  console.log(`Rätsel ${no}: ${p.id} (${p.rating}), ${p.moves.length} Halbzüge`);
  for (let k = 1; k < p.moves.length; k += 2) {
    await b.until(`document.querySelector('.study-info h2')?.textContent.includes('am Zug')`, 8000);
    await b.sleep(250);
    await b.move(p.moves[k], '.study-board');
    await b.sleep(150);
  }
  await b.until(`document.querySelector('.study-info h2')?.textContent === 'Gelöst!'`, 8000);
  console.log('Erstes Rätsel:', await b.ev(`document.querySelector('.study-info h2').textContent`));
  const after1 = await b.ev(`({ elo: ${st}.progress.puzElo, rec: ${st}.progress.puz[${JSON.stringify(p.id)}] })`);
  console.log('Nach dem ersten:', JSON.stringify(after1));
  if (after1.rec?.box !== 2 || after1.elo <= 1200) fail('Lösen beim ersten Versuch wurde nicht richtig gespeichert');
  await b.press('Nächstes Rätsel');
  await b.until(`/Rätsel 2 von/.test(document.querySelector('.crumb').textContent)`);
  await b.until(`document.querySelector('.study-info h2')?.textContent.includes('am Zug')`, 8000);
  ({ no, p } = await current());
  // Ein falscher, aber legaler Zug: irgendein anderer Zug derselben Figur ist schwer zu finden, darum über chessops
  const wrongUci = wrongMove(p);
  await b.move(wrongUci, '.study-board');
  await b.until(`!!document.querySelector('.study-info .note.bad')`, 5000);
  console.log('Falscher Zug:', await b.ev(`document.querySelector('.study-info .note.bad').textContent`));
  await b.press('Lösung zeigen');
  await b.until(`document.querySelector('.study-info h2')?.textContent === 'Die Lösung'`);
  const after2 = await b.ev(`({ elo: ${st}.progress.puzElo, rec: ${st}.progress.puz[${JSON.stringify(p.id)}] })`);
  console.log('Nach dem zweiten:', JSON.stringify(after2));
  if (after2.rec?.box !== 0 || !(after2.rec.due > Date.now()) || after2.elo >= after1.elo) fail('Fehlversuch wurde nicht richtig gespeichert');
  // Rest überspringen bis zur Auswertung
  for (let i = 3; i <= 5; i++) {
    await b.press('Nächstes Rätsel');
    await b.until(`/Rätsel ${i} von/.test(document.querySelector('.crumb')?.textContent ?? '')`);
    await b.until(`[...document.querySelectorAll('button')].some((x) => x.textContent === 'Lösung zeigen')`);
    await b.press('Lösung zeigen');
  }
  await b.press('Auswertung');
  await b.until(`document.body.innerText.includes('Rätseln gelöst')`);
  console.log('Auswertung:', await b.ev(`document.querySelector('.done-round').innerText.replace(/\\s+/g, ' ')`));
  await b.shot('e2e-out/puzzle-done-' + PACK + '.png');
  await b.press('Zurück zur Eröffnung');
  await b.until(`!!document.querySelector('.puzzles')`);
  console.log('Danach:', await b.ev(`document.querySelector('.puzzles p').textContent`));
  if (b.errors.length) fail('Konsolenfehler: ' + b.errors.join(' | '));
  console.log('OK');
} finally {
  await b.close();
}
