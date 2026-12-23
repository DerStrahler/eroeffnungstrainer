// Figurensätze und Brettfarben: Auswahl in den Einstellungen, Wirkung auf dem Brett, Neuladen, dunkles Design, Handybreite.
// Aufruf (Entwicklungsserver läuft): node scripts/e2e/look.mjs [http://localhost:5174/] [CDP-Port]
import { mkdirSync } from 'node:fs';
import { launch } from './browser.mjs';

const base = process.argv[2] ?? 'http://localhost:5174/';
const OUT = 'e2e-out/look';
mkdirSync(OUT, { recursive: true });
const b = await launch({ port: Number(process.argv[3] ?? 9372) });
let bad = 0;
const ok = (v, text) => { if (!v) bad++; console.log(v ? '✓' : '✗', text); };
const pick = (group, name) => b.ev(`(()=>{const l=[...document.querySelectorAll('.look-card')].find(l=>l.querySelector('input').name===${JSON.stringify(group)}&&l.textContent.trim().endsWith(${JSON.stringify(name)}));l.querySelector('input').click()})()`);
// Bild je Figur auf dem großen Brett; alle 32 Figuren müssen eins haben
const images = () => b.ev(`(()=>{const m={};for(const p of document.querySelectorAll('.study-board piece:not(.ghost)'))m[p.classList[0]+p.classList[1]]=getComputedStyle(p).backgroundImage;return m})()`);
const board = () => b.ev(`getComputedStyle(document.querySelector('.study-board cg-board')).backgroundImage`);
try {
  await b.size(1280, 900);
  await b.goto(`${base}#/daten`);
  await b.until(`document.querySelectorAll('.look-mini span[style*="svg"]').length===2*8+6*4`);
  ok(true, 'Vorschau: 2 Figurensätze und 6 Bretter mit Figuren');
  await b.ev(`document.querySelector('.look').scrollIntoView()`);
  await b.sleep(300);
  await b.shot(`${OUT}/auswahl-hell.png`);
  const names = await b.ev(`[...document.querySelectorAll('.look-card')].map(l=>[l.querySelector('input').name,l.querySelector('.look-name').textContent])`);
  const sets = names.filter((n) => n[0] === 'figuren').map((n) => n[1]);
  const boards = names.filter((n) => n[0] === 'brettfarbe').map((n) => n[1]);
  const seen = new Set();
  for (const [i, name] of sets.entries()) {
    await b.goto(`${base}#/daten`);
    await b.until(`document.querySelectorAll('.look-card').length===8`);
    await pick('figuren', name);
    await pick('brettfarbe', boards[i % boards.length]);
    await b.goto(`${base}#/baum/white/e4_e5_Nf3`);
    await b.until(`document.querySelectorAll('.study-board piece').length>=32`);
    const m = await images();
    ok(Object.keys(m).length === 12 && Object.values(m).every((x) => x.startsWith('url("data:image/svg')) && new Set(Object.values(m)).size === 12, `${name}: zwölf verschiedene Figuren auf dem Brett`);
    seen.add(m.whiteking ?? m.kingwhite);
    await b.shot(`${OUT}/brett-${i}.png`);
  }
  ok(seen.size === sets.length, `alle ${sets.length} Sätze sehen verschieden aus`);
  const colors = new Set();
  for (const theme of ['Hell', 'Dunkel']) {
    for (const name of boards) {
      await b.ev(`location.hash='#/daten'`);
      await b.until(`document.querySelectorAll('.look-card').length===8`);
      await b.ev(`[...document.querySelectorAll('.seg button')].find(x=>x.textContent===${JSON.stringify(theme)}).click()`);
      await pick('brettfarbe', name);
      await b.ev(`location.hash='#/baum'`);
      await b.until(`document.querySelectorAll('.study-board piece').length>=32`);
      colors.add(await board());
    }
  }
  ok(colors.size === 12, `sechs Brettfarben, je hell und dunkel verschieden (${colors.size})`);
  // Beim Neuladen nie kurz die Standardfiguren: jedes Bild vom ersten Brett an prüfen
  await b.goto(`${base}#/daten`);
  await b.until(`document.querySelectorAll('.look-card').length===8`);
  await b.shot(`${OUT}/oben-dunkel.png`);
  await b.ev(`document.querySelector('.look').scrollIntoView()`);
  await b.sleep(300);
  await b.shot(`${OUT}/auswahl-dunkel.png`);
  await pick('figuren', sets[1]);
  const s = await b.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__first=new Set();(function f(){const p=document.querySelector('.study-board piece.white.king');if(p)window.__first.add(getComputedStyle(p).backgroundImage);requestAnimationFrame(f)})()` });
  await b.goto(`${base}#/baum`);
  await b.until(`document.querySelectorAll('.study-board piece').length>=32`);
  await b.sleep(800);
  ok((await b.ev(`window.__first.size`)) === 1, 'beim Neuladen blitzt kein anderer Satz auf');
  await b.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: s.identifier });
  // Tastatur: Pfeil wählt die nächste Karte
  await b.goto(`${base}#/daten`);
  await b.until(`document.querySelectorAll('.look-card').length===8`);
  await b.ev(`document.querySelector('input[name=figuren]:checked').focus()`);
  await b.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
  await b.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
  ok((await b.ev(`document.querySelector('input[name=figuren]:checked').closest('.look-card').textContent.trim()`)).endsWith(sets[0]), 'Pfeiltaste wählt den nächsten Satz');
  // Handy
  await b.size(375, 812, true);
  await b.goto(`${base}#/daten`);
  await b.until(`document.querySelectorAll('.look-card').length===8`);
  await b.ev(`document.querySelector('.look').scrollIntoView()`);
  await b.sleep(400);
  ok(await b.ev(`document.documentElement.scrollWidth<=document.documentElement.clientWidth`), 'Handybreite: nichts ragt heraus');
  await b.shot(`${OUT}/auswahl-handy.png`);
  // Unbekannte Werte (etwa aus einer anderen Fassung): Standard statt leerer Felder
  await b.ev(`localStorage.setItem('eroeffnungstrainer.settings',JSON.stringify({...JSON.parse(localStorage.getItem('eroeffnungstrainer.settings')),pieces:'gibtsnicht',board:'gibtsnicht'}))`);
  await b.goto(`${base}#/baum`);
  await b.until(`document.querySelectorAll('.study-board piece').length>=32`);
  ok(Object.values(await images()).every((x) => x.startsWith('url("data:image/svg')), 'unbekannter Satz: Standardfiguren');
  ok((await fetch(`${base}figuren-lizenzen.txt`)).ok, 'Lizenzdatei wird ausgeliefert');
  ok(!b.errors.length, `keine Fehler in der Konsole ${b.errors.slice(0, 3).join(' | ')}`);
} finally {
  await b.close();
}
console.log(bad ? `${bad} Fehler` : 'OK');
process.exit(bad ? 1 : 0);
