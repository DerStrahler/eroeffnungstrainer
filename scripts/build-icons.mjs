// Zeichnet die App-Symbole für den Startbildschirm aus dem Baum-Logo (dasselbe wie in index.html) nach public/.
// Nur nötig, wenn sich das Logo ändert. Aufruf: node scripts/build-icons.mjs
import { writeFileSync } from 'node:fs';
import { launch } from './e2e/browser.mjs';

const TREE =
  "<rect x='14.6' y='16' width='2.8' height='9' rx='1.2' fill='#fbe3d2'/><circle cx='16' cy='12' r='7.5' fill='#9bd17f'/><circle cx='12.8' cy='13.4' r='4.4' fill='#5c9e3f'/><circle cx='19.2' cy='9.2' r='1.7' fill='#ffcf5c'/><rect x='6' y='24.5' width='20' height='3' rx='1.5' fill='#f0d9b5'/><path d='M11 24.5h5v3h-5zM21 24.5h3.5a1.5 1.5 0 0 1 0 3H21z' fill='#b58863'/>";
/** Symbol mit runden Ecken (rx = 9) oder randlos; scale verkleinert den Baum, damit das Gerät die Ecken abschneiden darf */
const svg = (size, rx, scale) =>
  `<svg xmlns='http://www.w3.org/2000/svg' width='${size}' height='${size}' viewBox='0 0 32 32'><rect width='32' height='32' rx='${rx}' fill='#a8471d'/><g transform='translate(16 16) scale(${scale}) translate(-16 -16)'>${TREE}</g></svg>`;

const FILES = [
  ['icon-192.png', 192, 9, 1],
  ['icon-512.png', 512, 9, 1],
  ['icon-maskable-512.png', 512, 0, 0.78],
  ['apple-touch-icon.png', 180, 0, 0.9],
];
const b = await launch({ port: 9390 });
for (const [name, size, rx, scale] of FILES) {
  const url = await b.ev(`(async () => {
    const img = new Image();
    img.src = 'data:image/svg+xml,' + encodeURIComponent(${JSON.stringify(svg(size, rx, scale))});
    await img.decode();
    const c = Object.assign(document.createElement('canvas'), { width: ${size}, height: ${size} });
    c.getContext('2d').drawImage(img, 0, 0);
    return c.toDataURL('image/png');
  })()`);
  writeFileSync(`public/${name}`, Buffer.from(url.split(',')[1], 'base64'));
  console.log(`public/${name}`);
}
await b.close();
