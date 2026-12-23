// Gesamttest: führt ein Prüfskript im offenen Testbrowser von gt-keep.mjs aus.
//   node scripts/e2e/gt-run.mjs <CDP-Port> <Skript.mjs> [Argumente …]
// Das Skript exportiert `default async (b, args) => { … }`; b hat dieselben Helfer wie browser.mjs,
// dazu media({dark, reduce}) für beides zugleich und over() für die Seitenbreite.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { connect } from './browser.mjs';

const [port, file, ...args] = process.argv.slice(2);
// Ohne E2E_GAMES gingen Importe echt an api.chess.com: lieber gar nicht erst anfangen
if (!process.env.E2E_GAMES && !process.env.E2E_ALLOW_NET) {
  console.error('E2E_GAMES fehlt (Ordner mit arch.json und games.json). Mit E2E_ALLOW_NET=1 ohne Abfangen starten.');
  process.exit(2);
}
const b = await connect(Number(port));
b.media = ({ dark = false, reduce = false } = {}) =>
  b.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }, { name: 'prefers-reduced-motion', value: reduce ? 'reduce' : 'no-preference' }] });
b.over = () => b.ev(`(() => { const w = document.documentElement.scrollWidth; return w > innerWidth ? { scrollWidth: w, innerWidth, wide: [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); return r.right > innerWidth + 1 && r.width > 0 && getComputedStyle(e).position !== 'fixed'; }).slice(0, 8).map((e) => e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\\s+/).join('.') : '') + ' ' + Math.round(e.getBoundingClientRect().right)) } : null; })()`);
try {
  const mod = await import(pathToFileURL(resolve(file)).href + `?t=${Date.now()}`);
  const r = await mod.default(b, args);
  if (r !== undefined) console.log(typeof r === 'string' ? r : JSON.stringify(r, null, 1));
} catch (e) {
  console.error('FEHLER:', e.message);
  process.exitCode = 1;
} finally {
  if (b.errors.length) console.log('Konsolenfehler in diesem Lauf:', b.errors);
  b.close();
}
