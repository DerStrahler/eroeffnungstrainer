// Gesamttest: Lässt sich jede Variante im großen Baum der Paketseite mit der Maus treffen?
// Prüft für jeden Ast, welches Element an der Spitze (Kreis) und entlang des Asts oben liegt.
//
//   node scripts/e2e/gt-tree-hits.mjs [http://localhost:5190/] [CDP-Port 9412] [Paket-IDs, Komma]
//
// Meldet je Paket und Breite: verdeckte Spitzen (Klick trifft einen anderen Ast) und Äste, die nirgends
// erreichbar sind. Beendet sich mit Code 1, wenn ein Ast gar nicht erreichbar ist.
import { launch } from './browser.mjs';

const [url = 'http://localhost:5190/', port = '9412', ids = 'london,caro-kann,leningrad-dutch'] = process.argv.slice(2);
const b = await launch({ port: Number(port) });
let bad = 0;
try {
  for (const [w, h] of [[1280, 900], [375, 800]]) {
    await b.size(w, h, w < 768);
    for (const id of ids.split(',')) {
      // Paket ins Repertoire nehmen, damit die Seite den Baum zeigt
      await b.goto(url + '#/repertoire/' + id);
      await b.until(`window.__store?.getState().ready`, 20000);
      await b.ev(`(() => { const s = window.__store.getState(); if (!s.settings.repertoire.includes('${id}')) s.set({ repertoire: [...s.settings.repertoire, '${id}'] }); })()`);
      await b.until(`document.querySelectorAll('.gt-hit-b').length > 10`, 10000);
      await b.sleep(600);
      await b.ev(`(() => { const s = document.querySelector('.gt-hit'); const r = s.getBoundingClientRect(); const nav = document.querySelector('header, nav').getBoundingClientRect().bottom; scrollBy(0, r.top - nav - 4); })()`);
      await b.sleep(400);
      const r = await b.ev(`(() => {
        const nav = document.querySelector('header, nav').getBoundingClientRect().bottom;
        const gs = [...document.querySelectorAll('.gt-hit-b')];
        const top = (x, y) => document.elementFromPoint(x, y)?.closest('[data-hit]')?.dataset.hit;
        const tip = [], gone = [];
        let seen = 0;
        for (const g of gs) {
          const c = document.querySelector('.gt-hit-tip[data-hit="' + g.dataset.hit + '"]').getBoundingClientRect();
          const x = c.x + c.width / 2, y = c.y + c.height / 2;
          if (y <= nav || y >= innerHeight) continue;
          seen++;
          if (top(x, y) !== g.dataset.hit) tip.push(g.dataset.hit + ' -> ' + top(x, y));
          const p = g.querySelector('path'), L = p.getTotalLength(), m = p.getScreenCTM();
          let ok = false;
          for (let i = 0; i <= 40 && !ok; i++) {
            const q = p.getPointAtLength((L * i) / 40);
            const sx = m.a * q.x + m.c * q.y + m.e, sy = m.b * q.x + m.d * q.y + m.f;
            if (sy > nav && sy < innerHeight && top(sx, sy) === g.dataset.hit) ok = true;
          }
          for (const [dx, dy] of [[-6, 0], [6, 0], [0, -6], [0, 6], [-10, -10], [10, -10], [-10, 10], [10, 10]])
            if (!ok && y + dy > nav && top(x + dx, y + dy) === g.dataset.hit) ok = true;
          if (!ok) gone.push(g.dataset.hit);
        }
        return { n: gs.length, seen, tip, gone };
      })()`);
      bad += r.gone.length;
      console.log(`${r.gone.length ? '✗' : '✓'} ${id} bei ${w} px: ${r.seen} von ${r.n} Spitzen im Bild, ${r.tip.length} verdeckt, ${r.gone.length} gar nicht erreichbar`);
      if (r.gone.length) console.log(`    nicht erreichbar: ${r.gone.join(', ')}`);
      if (r.tip.length) console.log(`    verdeckt (Spitze -> getroffen): ${r.tip.slice(0, 6).join('; ')}${r.tip.length > 6 ? ' …' : ''}`);
    }
  }
  if (b.errors.length) console.log('Konsolenfehler:', b.errors);
} finally {
  await b.close();
}
process.exit(bad ? 1 : 0);
