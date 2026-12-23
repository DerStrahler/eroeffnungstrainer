// Prüft eine fertig gebaute Version (vite preview), ohne Quelldateien nachzuladen:
// alle Seiten, Züge auf dem Brett, die Töne dazu. Aufruf: node scripts/e2e/built.mjs http://localhost:5173/ 9222
import { launch } from './browser.mjs';
import { knock, KNOCKS } from '../../src/ui/knock.ts';
const [base = 'http://localhost:5173/', port = '9222'] = process.argv.slice(2);
const b = await launch({ port: +port });
let bad = 0;
const ok = (c, m) => { if (!c) bad++; console.log(c ? '  ✓' : '  ✗', m); };
const spy = `if(!window.__b){window.__b=[];const s=AudioBufferSourceNode.prototype.start;AudioBufferSourceNode.prototype.start=function(...a){window.__b.push({rate:this.buffer.sampleRate,d:[...this.buffer.getChannelData(0)]});return s.apply(this,a)}}window.__b.length=0;true`;
const heard = async (cue) => {
  const g = await b.until('window.__b[0]', 4000).catch(() => null);
  if (!g) return false;
  const w = knock(g.rate, KNOCKS[cue].strikes, KNOCKS[cue].peak);
  return g.d.length === w.length && g.d.every((v, i) => Math.abs(v - w[i]) < 1e-4);
};
try {
  for (const r of ['', 'tagesrunde', 'analyse', 'training', 'baum', 'lexikon', 'daten']) {
    await b.goto(`${base}#/${r}`);
    // Ohne gewählte Eröffnungen zeigt die Tagesrunde nur einen Hinweis, keine Überschrift
    const h = await b.until(`document.querySelector(${JSON.stringify(r === 'tagesrunde' ? 'main h1, main a, main button' : 'main h1')})?.textContent`, 8000).catch(() => null);
    ok(h, `Seite „${r || 'Start'}“: ${h}`);
  }
  await b.ev(spy);
  for (const [name, cue] of [['Zug', 'move'], ['Schlagen', 'capture']]) {
    await b.ev('window.__b.length=0');
    await b.ev(`(()=>{const e=[...document.querySelectorAll('main button')].find(e=>e.textContent.trim()===${JSON.stringify(name)});e.click();return true})()`);
    ok(await heard(cue), `Knopf „${name}“ spielt den richtigen Ton`);
  }
  await b.goto(`${base}#/baum`);
  await b.until(`document.querySelector('.study-board cg-board piece')`);
  await b.ev(spy);
  for (const [uci, cue] of [['e2e4', 'move'], ['d7d5', 'move'], ['e4d5', 'capture']]) {
    await b.ev('window.__b.length=0');
    await b.move(uci);
    ok(await heard(cue), `${uci} auf dem Brett klingt wie ${cue === 'move' ? 'Zug' : 'Schlagen'}`);
    await b.sleep(400);
  }
  ok((await b.ev(`document.querySelectorAll('.study-board cg-board piece:not(.ghost):not(.fading)').length`)) === 31, 'nach dem Schlagen stehen 31 Figuren');
  ok(!b.errors.length, `keine Fehler in der Konsole ${b.errors.slice(0, 3).join(' | ')}`);
} catch (e) {
  bad++;
  console.log('ABBRUCH', e);
}
await b.close();
console.log(bad ? `${bad} FEHLER` : 'OK');
process.exit(bad ? 1 : 0);
