// Kopiert die kompakte Stockfish-Version aus dem npm-Paket in den public-Ordner.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
const from = 'node_modules/stockfish/bin/';
const to = 'public/engine/';
mkdirSync(to, { recursive: true });
for (const ext of ['js', 'wasm']) {
  const src = `${from}stockfish-19-lite-single.${ext}`;
  if (!existsSync(src)) throw new Error(`Fehlt: ${src} – bitte zuerst "npm install" ausführen.`);
  copyFileSync(src, `${to}stockfish.${ext}`);
}
copyFileSync('node_modules/stockfish/Copying.txt', `${to}LICENSE.txt`);
