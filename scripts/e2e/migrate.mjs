// Oberflächentest: Grundkurs im Repertoire wird beim Start durch das ausgearbeitete Paket ersetzt, eigene Äste ziehen mit.
// Aufruf (Entwicklungsserver läuft): node scripts/e2e/migrate.mjs [http://localhost:5174/] [CDP-Port]
import { launch } from './browser.mjs';

const base = process.argv[2] ?? 'http://localhost:5174/';
const b = await launch({ port: Number(process.argv[3] ?? 9356) });
const fail = (m) => { throw new Error(m); };
try {
  await b.goto(base + '#/');
  await b.until(`window.__store?.getState().ready`);
  // Stand wie nach alpha 1.0: Grundkurs London im Repertoire, dazu ein eigener Ast
  await b.ev(`(async () => {
    const s = window.__store.getState();
    s.set({ repertoire: ['basis-london', 'basis-caro-kann'] });
    await s.saveProgress({ extra: { 'basis-london': [{ id: 'eigen-qxd3', name: 'Eigener Ast', parent: null, priority: 3, notes: [], plan: '', sans: ['d4', 'd5', 'Bf4', 'Bf5', 'e3', 'e6', 'Bd3', 'Bxd3', 'Qxd3', 'Nc6', 'a3'] }] } });
    return true;
  })()`);
  await b.goto(base + '#/');
  await b.until(`window.__store?.getState().ready`);
  const st = await b.ev(`(() => {
    const s = window.__store.getState();
    const london = s.packs.get('london');
    const own = london?.lines.find((l) => l.id === 'eigen-qxd3');
    return { rep: s.settings.repertoire, keys: Object.keys(s.progress.extra), parent: own?.parent ?? null, parentOk: !!london?.lines.find((l) => l.id === own?.parent), basis: s.packs.has('basis-london') };
  })()`);
  console.log('Nach dem Neustart:', st);
  if (st.rep.join() !== 'london,caro-kann') fail('Repertoire nicht umgestellt: ' + st.rep.join());
  if (st.basis) fail('Grundkurs London ist noch da');
  if (st.keys.join() !== 'london') fail('Eigene Äste nicht umgezogen: ' + st.keys.join());
  if (!st.parentOk) fail('Eigener Ast hängt an keiner London-Variante');
  const cards = await b.ev(`document.querySelectorAll('.pack-card').length`);
  const names = await b.ev(`[...document.querySelectorAll('.pack-card h3')].map((h) => h.textContent).join(' | ')`);
  console.log('Startseite:', cards, 'Karten:', names);
  if (!names.includes('London')) fail('London fehlt auf der Startseite');
  if (b.errors.length) fail('Konsolenfehler: ' + JSON.stringify(b.errors).slice(0, 300));
  console.log('OK');
} finally {
  await b.close();
}
