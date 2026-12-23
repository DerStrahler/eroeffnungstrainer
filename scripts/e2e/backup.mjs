// Oberflächentest: Lernstand sichern, alles löschen, Sicherung laden, Stand vergleichen.
// Aufruf (Entwicklungsserver läuft): node scripts/e2e/backup.mjs [http://localhost:5174/] [CDP-Port]
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { launch } from './browser.mjs';

const base = process.argv[2] ?? 'http://localhost:5174/';
const b = await launch({ port: Number(process.argv[3] ?? 9362) });
const st = `window.__store.getState()`;
const dl = resolve(tmpdir(), 'eroeffnungstrainer-e2e', 'downloads');
rmSync(dl, { recursive: true, force: true });
mkdirSync(dl, { recursive: true });
const fail = (m) => { throw new Error(m); };
const snapshot = () => b.ev(`(() => { const s = ${st}; return { cards: s.cards.size, rep: s.settings.repertoire.join(), traps: s.progress.traps.join(), elo: Math.round(s.progress.puzElo), days: Object.keys(s.progress.activity).length, extra: Object.keys(s.progress.extra).join(), theme: s.settings.theme }; })()`);
try {
  await b.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl });
  await b.goto(base + '#/');
  await b.until(`window.__store?.getState().ready`);
  // Lernstand anlegen: Repertoire, Karten, Fallen, Rätsel, Übungstage, eigener Ast
  await b.ev(`(async () => {
    const s = ${st};
    s.setRepertoire(['london', 'caro-kann']);
    s.set({ theme: 'dark' });
    const R = await import('/src/lib/repertoire.ts');
    const pack = s.packs.get('london');
    const line = pack.lines[0];
    await s.markMissed(pack, [{ epd: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -', line: [], uci: 'd2d4', san: 'd4' }]);
    await s.saveProgress({ traps: ['london|x'], activity: { [R.dayKey(Date.now())]: 7, [R.dayKey(Date.now() - 86400e3)]: 5 } });
    await s.savePuzzle('p1', 1500, true);
    await s.addBranch('london', { ...line, id: 'echo-9-test', name: 'Testast', sans: [...line.sans, 'a3'], parent: line.id });
  })()`);
  const before = await snapshot();
  console.log('Vorher:', JSON.stringify(before));
  if (!before.cards || !before.extra) fail('Lernstand wurde nicht angelegt');
  await b.goto(base + '#/daten');
  await b.until(`!!document.querySelector('input[type=file]')`);
  await b.press('Lernstand sichern');
  const file = await (async () => {
    for (let i = 0; i < 50; i++) {
      const f = readdirSync(dl).find((x) => x.endsWith('.json'));
      if (f) return join(dl, f);
      await b.sleep(200);
    }
    fail('Keine Sicherungsdatei heruntergeladen');
  })();
  console.log('Datei:', file.split(/[\\/]/).pop(), await b.ev(`document.querySelector('.note.good')?.textContent`));
  // Alles löschen
  await b.ev(`${st}.wipe()`);
  await b.until(`${st}.cards.size === 0 && ${st}.settings.repertoire.length === 0`);
  // Sicherung über das Dateifeld laden
  const { root } = await b.send('DOM.getDocument');
  const { nodeId } = await b.send('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[type=file]' });
  await b.send('DOM.setFileInputFiles', { nodeId, files: [file] });
  await b.sleep(1500);
  await b.until(`window.__store?.getState().ready && ${st}.cards.size > 0`, 15000);
  const after = await snapshot();
  console.log('Nachher:', JSON.stringify(after));
  for (const k of Object.keys(before)) if (before[k] !== after[k]) fail(`${k} weicht ab: ${before[k]} → ${after[k]}`);
  // Eine fremde Datei wird abgelehnt
  await b.goto(base + '#/daten');
  await b.until(`!!document.querySelector('input[type=file]')`);
  const bad = join(dl, 'fremd.json');
  (await import('node:fs')).writeFileSync(bad, '{"app":"anders"}');
  const d2 = await b.send('DOM.getDocument');
  const n2 = await b.send('DOM.querySelector', { nodeId: d2.root.nodeId, selector: 'input[type=file]' });
  await b.send('DOM.setFileInputFiles', { nodeId: n2.nodeId, files: [bad] });
  const msg = await b.until(`document.querySelector('.note.bad')?.textContent`, 5000);
  console.log('Fremde Datei:', msg);
  if ((await snapshot()).cards !== before.cards) fail('Fremde Datei hat den Lernstand verändert');
  if (b.errors.length) fail('Konsolenfehler: ' + b.errors.join(' | '));
  console.log('OK');
} finally {
  await b.close();
  if (existsSync(dl)) rmSync(dl, { recursive: true, force: true });
}
