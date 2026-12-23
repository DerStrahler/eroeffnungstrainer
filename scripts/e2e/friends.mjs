// Oberflächentest „erster Besuch“: So sehen Freunde die veröffentlichte App. Läuft gegen eine fertig gebaute Version
// oder den Entwicklungsserver. Aufruf: node scripts/e2e/friends.mjs [http://localhost:5174/] [CDP-Port] [Adresse des Quellcodes]
import { mkdirSync } from 'node:fs';
import { launch } from './browser.mjs';

const [base = 'http://localhost:5174/', port = '9395', source = ''] = process.argv.slice(2);
mkdirSync('e2e-out/friends', { recursive: true });
const b = await launch({ port: +port });
let bad = 0;
const check = (ok, t) => { if (!ok) bad++; console.log(ok ? '✓' : '✗', t); };
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const DROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
const as = (ua) => b.send('Emulation.setUserAgentOverride', { userAgent: ua });
const hint = () => b.ev(`document.querySelector('.install')?.innerText ?? null`);
const wide = () => b.ev(`document.documentElement.scrollWidth - innerWidth`);
const open = async (hash = '') => { await b.goto(base + hash); await b.until(`document.querySelector('main h1')?.textContent`, 8000); await b.sleep(300); };
try {
  await b.size(390, 844, true);
  await as(DROID);
  await open();
  check((await hint()) === null, 'Android: kein Hinweis zum Home-Bildschirm');
  await as(IPHONE);
  await open();
  check(/Auf dem iPhone zuerst.*Zum Home-Bildschirm/s.test(await hint()), 'iPhone: Hinweis steht schon vor dem ersten Lernen da');
  check((await wide()) <= 0, 'iPhone: nichts ragt seitlich heraus');
  await b.shot('e2e-out/friends/iphone-start.png');

  // Mit gewählten Eröffnungen: anderer Text, lässt sich abschalten
  await b.goto(base + '#/start');
  await b.until(`document.querySelectorAll('.picker-step .option-card').length > 5`);
  await b.ev(`(()=>{const c=t=>[...document.querySelectorAll('.picker-step .option-card')].find(x=>x.querySelector('b').textContent.startsWith(t)).click(); c('Italienische'); c('Skandinavische'); c('Slawische');return true})()`);
  await b.press('Mit 3');
  await b.until(`location.hash === '#/' && document.querySelectorAll('.pack-card').length === 3`, 15000);
  check(/Schütze deinen Lernstand.*als Datei/s.test(await hint()), 'iPhone mit Repertoire: Hinweis nennt den Umzug des Lernstands');
  await b.press('Verstanden');
  await b.sleep(150);
  check((await hint()) === null, '„Verstanden“ blendet ihn aus');
  await open();
  check((await hint()) === null, 'und er bleibt nach dem Neuladen weg');

  // Infoseite
  await b.press('Über die App, Datenschutz und Lizenz').catch(() => b.ev(`(()=>{document.querySelector('.foot a').click();return true})()`));
  await b.until(`document.querySelector('main h1')?.textContent === 'Über die App'`);
  await b.sleep(200);
  const text = await b.ev(`document.querySelector('main').innerText`);
  check(/nur in diesem Browser/.test(text) && /General Public License/.test(text) && /ohne jede Garantie/.test(text), 'Infoseite nennt Datenschutz, Lizenz und Haftung');
  check(source ? (await b.ev(`[...document.querySelectorAll('main a')].some((a) => a.href === ${JSON.stringify(source)})`)) : /Projektordner/.test(text), source ? `Quellcode verweist auf ${source}` : 'ohne Veröffentlichung kein falscher Quellcode-Link');
  check(!!source === /GitHub liefert die Seite aus/.test(text), 'GitHub steht nur in der veröffentlichten Fassung');
  check(/alpha \d+\.\d+/.test(await b.ev(`document.querySelector('.foot').innerText`)), `Fußzeile nennt die Version: ${await b.ev(`document.querySelector('.foot span').innerText`)}`);
  check((await wide()) <= 0, 'Infoseite passt aufs Handy');
  await b.shot('e2e-out/friends/iphone-info.png');
  const files = await b.ev(`Promise.all(['lizenzen.txt', 'figuren-lizenzen.txt'].map(async (f) => { const r = await fetch('./' + f); return (await r.text()).slice(0, 40); }))`);
  check(/^Lizenzen im Er/.test(files[0]) && /^Figurens/.test(files[1]), 'beide Lizenzdateien sind abrufbar');

  // Symbol und Installation
  const app = await b.ev(`(async () => {
    const link = document.querySelector('link[rel=manifest]').href;
    const m = await (await fetch(link)).json();
    const size = async (src) => { const i = new Image(); i.src = new URL(src, link).href; await i.decode(); return i.naturalWidth + 'x' + i.naturalHeight; };
    const touch = new Image(); touch.src = document.querySelector('link[rel=apple-touch-icon]').href; await touch.decode();
    return { name: m.name, display: m.display, start: new URL(m.start_url, link).href, ok: (await Promise.all(m.icons.map(async (i) => (await size(i.src)) === i.sizes))).every(Boolean), touch: touch.naturalWidth, robots: document.querySelector('meta[name=robots]')?.content, og: document.querySelector('meta[property="og:image"]')?.content ?? null };
  })()`);
  check(app.name === 'Eröffnungstrainer' && app.display === 'standalone' && app.ok && app.touch === 180, 'App-Symbole haben die angegebenen Größen');
  check(app.start === base, `Start vom Home-Bildschirm führt zur App (${app.start})`);
  check(app.robots === 'noindex', 'Suchmaschinen sollen die Seite nicht aufnehmen');
  check(!!source === !!app.og, `Vorschaubild für Messenger: ${app.og ?? 'nur in der veröffentlichten Fassung'}`);
  const broken = (await b.send('Page.getInstallabilityErrors')).installabilityErrors?.map((e) => e.errorId) ?? [];
  check(!broken.filter((e) => e !== 'in-incognito').length, `Browser hält die App für installierbar ${broken.join()}`);

  await b.size(1280, 900, false);
  await as('');
  await open('#/info');
  check((await hint()) === null, 'PC: kein Hinweis');
  await b.shot('e2e-out/friends/pc-info.png');
  check(!b.errors.length, `keine Fehler in der Konsole ${b.errors.slice(0, 3).join(' | ')}`);
} catch (e) {
  bad++;
  console.log('ABBRUCH', e);
}
await b.close();
console.log(bad ? `${bad} FEHLER` : 'OK');
process.exit(bad ? 1 : 0);
