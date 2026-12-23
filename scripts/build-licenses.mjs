// Sammelt die Lizenztexte aller Bibliotheken, die in der fertigen App stecken, in public/lizenzen.txt.
// Läuft vor jedem Start und jedem Bauen von selbst (package.json).
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';

const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
const texts = new Map();
const rows = [];
for (const [path, p] of Object.entries(lock.packages)) {
  if (!path || p.dev || p.optional || !existsSync(path)) continue;
  const name = path.replace(/^.*node_modules\//, '');
  const file = readdirSync(path).find((f) => /^(licen[sc]e|copying)(\.|$)/i.test(f));
  if (!file) throw new Error(`${name}: kein Lizenztext gefunden`);
  const text = readFileSync(`${path}/${file}`, 'utf8').replace(/\r\n/g, '\n').trim();
  const license = JSON.parse(readFileSync(`${path}/package.json`, 'utf8')).license;
  rows.push(`${name} ${p.version}`.padEnd(48) + license);
  // Gleiche Texte (GPL) nur einmal abdrucken
  const key = text.replace(/\s+/g, ' ');
  if (!texts.has(key)) texts.set(key, { text, names: [] });
  texts.get(key).names.push(name);
}
const line = '='.repeat(78);
writeFileSync(
  'public/lizenzen.txt',
  `Lizenzen im Eröffnungstrainer
${line}

Der Eröffnungstrainer ist freie Software unter der GNU General Public License,
Version 3 oder neuer. Er kommt ohne jede Garantie. Den Quellcode findest du über
die Seite „Über die App“.

Figuren: siehe figuren-lizenzen.txt. Schriften, Brett, Schachregeln und
Stockfish: siehe unten.

${rows.join('\n')}

${[...texts.values()].map(({ text, names }) => `${line}\n${names.join(', ')}\n${line}\n\n${text}\n`).join('\n')}`,
);
console.log(`public/lizenzen.txt: ${rows.length} Bibliotheken`);
