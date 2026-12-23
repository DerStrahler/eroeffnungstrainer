// Aufruf: [E2E_URL=http://localhost:5174/] [E2E_PORT=9366] [E2E_IDS=london,caro-kann] node scripts/e2e/quiz.mjs
import { launch } from './browser.mjs';
const b = await launch({ port: Number(process.env.E2E_PORT ?? 9366) });
try {
  for (const [w, h] of [[1280, 900], [375, 800]]) {
    await b.size(w, h, w < 768);
    for (const id of (process.env.E2E_IDS ?? 'london,caro-kann,leningrad-dutch,basis-sicilian,basis-queens-gambit').split(',')) {
      await b.goto(`${process.env.E2E_URL ?? 'http://localhost:5174/'}#/repertoire/${id}`);
      await b.until(`window.__store?.getState().ready`);
      await b.press('Quiz starten');
      let right = 0;
      await b.until(`!!document.querySelector('.quiz-option')`, 8000);
      const total = +(await b.ev(`document.querySelector('.crumb').textContent.match(/von (\\d+)/)[1]`));
      for (let i = 0; i < total; i++) {
        await b.until(`!!document.querySelector('.quiz-option:not(:disabled)')`, 8000);
        const n = await b.ev(`document.querySelectorAll('.quiz-option').length`);
        await b.key(String((i % n) + 1));
        await b.until(`!!document.querySelector('.study-info .note')`, 3000);
        const st = await b.ev(`({ ok: document.querySelectorAll('.quiz-option.right').length, bad: document.querySelectorAll('.quiz-option.wrong').length, good: !!document.querySelector('.note.good'), over: document.documentElement.scrollWidth > innerWidth })`);
        if (st.ok !== 1 || st.bad > 1 || st.over) throw new Error(`${w}px ${id} Frage ${i + 1}: ${JSON.stringify(st)}`);
        if (st.good) right++;
        if (i === 1) await b.shot(`e2e-out/quiz-${w}-${id}.png`);
        await b.press(i === total - 1 ? 'Auswertung' : 'Nächste Frage');
      }
      const h1 = await b.until(`document.querySelector('.done-round h1')?.textContent`, 5000);
      if (h1 !== `${right} von ${total} richtig`) throw new Error(`Auswertung ${h1}, gezählt ${right}`);
      await b.press('Noch eine Runde');
      await b.until(`document.querySelector('.crumb')?.textContent.includes('Frage 1 von')`, 5000);
      console.log(`✓ ${w}px ${id}: ${h1}, zweite Runde startet`);
    }
  }
  console.log('Konsolenfehler:', b.errors.length);
} finally { await b.close(); }
