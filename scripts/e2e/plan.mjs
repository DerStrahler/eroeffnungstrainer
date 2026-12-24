// Oberflächentest: Fragezeichen mit Erklärung, farbige Antwortpfeile, Begründungen beim Lernen, Partie-Echo.
// Aufruf (Entwicklungsserver läuft): node scripts/e2e/plan.mjs [http://localhost:5174/] [CDP-Port] [Breite]
import { mkdirSync } from 'node:fs';
import { launch } from './browser.mjs';

const base = process.argv[2] ?? 'http://localhost:5174/';
const w = Number(process.argv[4] ?? 1280);
const phone = w < 768;
mkdirSync('e2e-out/plan', { recursive: true });
const b = await launch({ port: Number(process.argv[3] ?? 9355) });
let bad = 0;
const check = (ok, text) => { console.log(`${ok ? '✓' : '✗'} ${text}`); if (!ok) bad++; };
const shot = (n) => b.shot(`e2e-out/plan/${n}-${w}.png`);
const spot = (sel, i = 0) => b.ev(`(() => { const e = document.querySelectorAll(${JSON.stringify(sel)})[${i}]; if (!e) return null; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.x + Math.min(60, r.width / 2), y: r.y + r.height / 2 }; })()`);
const tap = async (p) => { await b.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y }] }); await b.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); };
/** Zeigen (Maus) oder Antippen (Handy) */
const point = async (sel, i) => { await spot(sel, i); await b.sleep(120); const p = await spot(sel, i); phone ? await tap(p) : await b.hover(p.x, p.y); await b.sleep(350); };
const away = async () => { if (phone) return; await b.hover(3, 500); await b.sleep(350); };
const tip = () => b.ev(`(() => { const t = document.querySelector('.help-tip'); if (!t) return null; const r = t.getBoundingClientRect(); return { text: t.innerText, inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight }; })()`);
/** Farben der Pfeile: { Farbe: Anzahl } */
const arrows = (root) => b.ev(`(() => { const k = {}; for (const l of document.querySelectorAll('${root} svg.cg-shapes line')) { const c = l.getAttribute('stroke'); k[c] = (k[c] ?? 0) + 1; } return k; })()`);
const same = (a, x) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(x).sort());
const BLUE = '#1722a3', ORANGE = '#fd5b0b', SETUP = '#453a30';
try {
  await b.size(w, phone ? 812 : 900, phone);
  if (phone) await b.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await b.goto(base + '#/start');
  await b.choose('London-System', 'Caro-Kann', 'Holländ');
  await b.press('Mit 3');
  await b.until(`location.hash === '#/' && window.__store?.getState().ready`);
  // Drei erfundene Partien: gehalten, abgewichen, neuer Gegnerzug
  await b.ev(`(async () => {
    const s = window.__store.getState(), R = await import('/src/lib/repertoire.ts'), X = await import('/src/lib/chess.ts');
    const e = (id, pack, sans, oppName, score) => R.echoGame(s.packs.get(pack), { id, user: 'x', url: 'https://www.chess.com/game/live/1', t: Date.now() - id * 86400e3, tc: 'blitz', color: s.packs.get(pack).side, sans, epds: [X.START, ...X.walk(sans).map((x) => x.epd)], oppName, score });
    await s.saveProgress({ echo: [e(1, 'london', s.packs.get('london').lines[0].sans, 'Gegner A', 1), e(2, 'caro-kann', ['e4', 'c6', 'd4', 'd5', 'exd5', 'cxd5', 'Bd3', 'e6'], 'Gegner B', 0), e(3, 'leningrad-dutch', ['d4', 'f5', 'a4', 'Nf6'], 'Gegner C', 0.5)] });
  })()`);

  // Partie-Echo
  await b.goto(base + '#/');
  await b.until(`document.querySelectorAll('.echo-item').length === 3`);
  await b.sleep(500);
  const tags = await b.ev(`[...document.querySelectorAll('.echo-item')].map((x) => [...x.querySelectorAll('.tag')].map((t) => t.textContent).join('+'))`);
  check(tags.join() === 'Im Repertoire+Neu,Du bist abgewichen+Neu,Neuer Gegnerzug+Neu', `Echo nennt das Ergebnis jeder Partie: ${tags.join(', ')}`);
  await point('.echo .help');
  let t = await tip();
  check(t?.inside && /Zug für Zug/.test(t.text) && /Neuen Ast anlegen/.test(t.text), 'Fragezeichen am Partie-Echo erklärt es, der Text liegt ganz im Bild');
  await b.key('Escape');
  await b.sleep(150);
  check(!(await tip()), 'Escape schließt die Erklärung');
  await away();
  await point('.echo .help');
  await shot('echo');
  if (phone) {
    await tap(await b.ev(`(() => { const r = document.querySelector('.echo h2').getBoundingClientRect(); return { x: r.x + 20, y: r.y + r.height / 2 }; })()`));
    await b.sleep(200);
    check(!(await tip()), 'Antippen daneben schließt sie auch');
  }
  await b.until(`window.__store.getState().progress.echo.every((e) => e.read)`, 4000);
  await b.goto(base + '#/');
  await b.until(`document.querySelectorAll('.echo-item').length === 3`);
  check(!(await b.ev(`!!document.querySelector('.echo .tag.new')`)), '„Neu“ ist beim nächsten Besuch weg');

  await b.press('Neuen Ast anlegen');
  await b.until(`[...document.querySelectorAll('.echo button')].some((x) => x.textContent === 'Neuer Ast angelegt')`, 25000);
  await b.goto(base + '#/');
  await b.until(`document.querySelectorAll('.echo-item').length === 3`);
  check(await b.ev(`[...document.querySelectorAll('.echo button')].some((x) => x.textContent === 'Neuer Ast angelegt' && x.disabled)`), 'neuer Ast ist angelegt und bleibt es');

  // Eröffnungsseite: Beispiel des Nutzers
  await b.goto(base + '#/repertoire/leningrad-dutch');
  await b.until(`!!document.querySelector('[data-hit="bg5"]')`);
  await b.ev(`document.querySelector('[data-hit="bg5"]').dispatchEvent(new MouseEvent('click', { bubbles: true }))`);
  await b.until(`document.querySelectorAll('.line-detail .replies li').length === 2`, 5000);
  await away();
  let a = await arrows('.line-detail');
  check(same(a, { [BLUE]: 6, [ORANGE]: 2 }), `2.Lg5: fünf Gegnerzüge und ...Lg7 blau, h4 und ...h6 orange (${JSON.stringify(a)})`);
  await shot('beispiel');
  const no = await b.ev(`(() => { const r = '.line-detail ', t = [...document.querySelectorAll(r + '.arrow-no')].filter((x) => getComputedStyle(x).display !== 'none'), w = document.querySelector(r + '.cg-wrap').getBoundingClientRect(); return { n: t.length, text: t.map((x) => x.textContent).sort().join(''), inside: t.every((x) => { const q = x.getBoundingClientRect(); return q.left >= w.left && q.right <= w.right && q.top >= w.top && q.bottom <= w.bottom; }), shapes: Number(getComputedStyle(document.querySelector(r + '.cg-shapes')).opacity), plate: document.querySelectorAll(r + '.cg-custom-svgs circle').length }; })()`);
  check(no.text === (phone ? '12' : '11111122') && no.inside && !no.plate, `die Nummern stehen ohne Schild in den Pfeilen (${JSON.stringify(no)})`);
  check(no.shapes <= 0.65, `Pfeile sind durchscheinend (${no.shapes})`);
  await point('.line-detail .replies li .reply', 1);
  a = await arrows('.line-detail');
  check(same(a, { [ORANGE]: 2 }), 'Zeile h4 → h6 zeigt nur ihre Pfeile');
  await shot('beispiel-h4');
  await away();
  if (phone) await point('.line-detail .replies li .reply', 1);
  a = await arrows('.line-detail');
  check(same(a, { [BLUE]: 6, [ORANGE]: 2 }), 'danach sind wieder alle Pfeile da');

  // Ist der Rechner beim Wechsel beschäftigt, dürfen die Figuren nicht über den Brettrand fliegen, sollen aber gleiten
  const fly = await b.ev(`(async () => {
    let max = 0, glide = 0, on = true;
    const f = () => {
      const w = document.querySelector('.line-detail .cg-wrap').getBoundingClientRect();
      for (const p of document.querySelectorAll('.line-detail cg-board piece')) { const q = p.getBoundingClientRect(); max = Math.max(max, w.left - q.left, q.right - w.right, w.top - q.top, q.bottom - w.bottom); }
      if (document.querySelector('.line-detail piece.anim')) glide++;
      if (on) requestAnimationFrame(f);
    };
    f();
    for (const id of ['staunton-f3', 'bg5', 'c4-f3', 'bg5']) {
      const t = performance.now();
      while (performance.now() - t < 250);
      document.querySelector('[data-hit="' + id + '"]').dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await new Promise((ok) => setTimeout(ok, 500));
    }
    on = false;
    return { max: Math.round(max), glide };
  })()`);
  check(fly.max <= 2, `Figuren bleiben beim Wechsel auf dem Brett (${fly.max} px über dem Rand)`);
  check(fly.glide > 3, `und gleiten dabei (${fly.glide} Bilder)`);

  // Weiterer Aufbau und frühere Abweichung
  await b.goto(base + '#/repertoire/london');
  await b.until(`!!document.querySelector('[data-hit="stamm"]')`);
  await b.ev(`document.querySelector('[data-hit="stamm"]').dispatchEvent(new MouseEvent('click', { bubbles: true }))`);
  await b.until(`document.querySelectorAll('.line-detail .replies li').length > 6`, 5000);
  const fen = () => b.ev(`[...document.querySelectorAll('.line-detail cg-board piece')].map((p) => p.className + p.style.transform).sort().join('|')`);
  const end = await fen();
  await point('.line-detail .tone-setup');
  a = await arrows('.line-detail');
  check(same(a, { [SETUP]: 5 }), `Aufbau: Rochade, Se5 und drei Möglichkeiten danach (${JSON.stringify(a)})`);
  await shot('aufbau');
  if (phone) await point('.line-detail .tone-setup');
  const early = await b.ev(`[...document.querySelectorAll('.line-detail .replies li')].findIndex((x) => x.textContent.includes('statt'))`);
  await point('.line-detail .replies li .reply', early);
  await b.sleep(300);
  check((await fen()) !== end, 'Weicht der Gegner früher ab, zeigt das Brett die frühere Stellung');
  const seen = await b.ev(`(() => { const r = document.querySelector('.line-detail .board').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })()`);
  check(seen, 'dabei bleibt das ganze Brett im Bild');
  await shot('frueher');

  // Lernen: Begründung neben dem Zug, am Ende Pfeile
  await b.goto(base + '#/repertoire/leningrad-dutch');
  await b.until(`!!document.querySelector('[data-hit="bg5"]')`);
  await b.ev(`document.querySelector('[data-hit="bg5"]').dispatchEvent(new MouseEvent('click', { bubbles: true }))`);
  await b.until(`document.querySelectorAll('.line-detail .replies li').length === 2`, 5000);
  await b.press('Lernen');
  await b.until(`/Spiele/.test(document.querySelector('.study-info h2')?.textContent ?? '')`, 5000);
  await b.move('f7f5');
  await b.until(`document.querySelectorAll('.line-why').length === 2`, 5000);
  check(/Doppelbauern/.test(await b.ev(`document.querySelector('.study-info').innerText`)), 'beim Lernen steht der Grund neben dem Zug');
  await shot('lernen');
  await b.move('g7g6');
  await b.until(`document.querySelectorAll('.study-info .replies li').length === 2`, 5000);
  await away();
  await b.sleep(300);
  a = await arrows('.study-board');
  check(same(a, { [BLUE]: 6, [ORANGE]: 2 }), 'am Ende der Variante zeigt das Übungsbrett dieselben Pfeile');
  await shot('ende');
  await b.press('Ohne Hilfe spielen');
  await b.until(`document.querySelector('.study-info h2')?.textContent === 'Was spielst du hier?'`, 5000);
  check(!(await b.ev(`!!document.querySelector('.line-why')`)), 'beim Abfragen verrät kein Text den Zug');

  // Zugbaum, Reiter „Erklärung“
  await b.goto(base + '#/baum/black/d4_f5_Bg5_g6');
  await b.press('Erklärung');
  await b.until(`document.querySelectorAll('.panel .replies li').length === 2`, 5000);
  await away();
  await b.sleep(300);
  a = await arrows('.study-board');
  check(same(a, { [BLUE]: 6, [ORANGE]: 2 }), 'Zugbaum zeigt unter „Erklärung“ dieselben Pfeile');
  await shot('zugbaum');

  // Fragezeichen statt Kästen, mit der Tastatur
  await b.goto(base + '#/repertoire/leningrad-dutch');
  await b.until(`document.querySelectorAll('main .help').length >= 3`);
  check(!(await b.ev(`!!document.querySelector('.mode-info, .mode-intro, .mode-guide')`)), 'keine aufklappbaren Kästen mehr');
  // Das Fragezeichen, das am weitesten rechts steht
  const last = await b.ev(`(() => { const x = [...document.querySelectorAll('main .help')].map((e) => e.getBoundingClientRect().right); return x.indexOf(Math.max(...x)); })()`);
  await point('main .help', last);
  t = await tip();
  check(t?.inside && t.text.length > 40, `Fragezeichen am Rand: Text bleibt im Bild („${t?.text.slice(0, 40)} …“)`);
  await shot('fragezeichen');
  await b.key('Escape');
  await away();
  await b.goto(base + '#/');
  await b.until(`!!document.querySelector('.daily .help')`);
  // Auf das Bedienelement davor stellen, dann mit der Tab-Taste weiter
  await b.ev(`(() => { const x = [...document.querySelectorAll('a[href], button:not(:disabled)')].filter((e) => e.offsetParent); x[x.indexOf(document.querySelector('.daily .help')) - 1].focus(); return true; })()`);
  check((await tip()) === null, 'vorher ist keine Erklärung offen');
  await b.key('Tab');
  await b.sleep(200);
  check(/Tagesrunde/.test((await tip())?.text ?? ''), 'mit der Tab-Taste öffnet sich die Erklärung');
  check(await b.ev(`document.documentElement.scrollWidth <= innerWidth`), 'nichts ragt über den Rand');
  check(!b.errors.length, `keine Konsolenfehler ${b.errors.join(' | ')}`);
  console.log(bad ? `${bad} Fehler` : 'OK');
  process.exitCode = bad ? 1 : 0;
} finally {
  await b.close();
}
