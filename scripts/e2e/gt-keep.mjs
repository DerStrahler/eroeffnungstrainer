// Gesamttest: Testbrowser, der offen bleibt, damit Prüfschritte nacheinander in derselben Sitzung laufen können.
// Fängt chess.com über E2E_GAMES ab (solange dieses Programm läuft) und schreibt Konsolenmeldungen
// (Fehler und Warnungen) aller Seiten mit Zeit und Adresse in eine Logdatei.
//
//   E2E_GAMES=<Ordner> node scripts/e2e/gt-keep.mjs <CDP-Port> <Logdatei>
//   E2E_GAMES=<Ordner> node scripts/e2e/gt-run.mjs <CDP-Port> <Skript.mjs>   (export default async (b) => { ... })
//
// Beenden: Datei <Logdatei>.stop anlegen oder Strg+C; der Browser wird geschlossen und das Profil gelöscht.
import { appendFileSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import { launch } from './browser.mjs';

const port = Number(process.argv[2] ?? 9410);
const log = process.argv[3] ?? `e2e-out/gt-console-${port}.log`;
writeFileSync(log, '');
rmSync(log + '.stop', { force: true });
const b = await launch({ port });
const json = async (path = '') => (await fetch(`http://127.0.0.1:${port}/json${path}`)).json().catch(() => null);
const pages = async () => ((await json()) ?? []).filter((x) => x.type === 'page');

// Der Browser kann mit mehr als einem leeren Tab starten. Dann sucht sich jedes Skript irgendeinen davon aus,
// und Abfangen und Konsole hängen an einer anderen Seite als die Prüfschritte. Deshalb nur die Seite behalten,
// an der das Abfangen von chess.com hängt.
const { targetInfo: own } = await b.send('Target.getTargetInfo');
for (const p of await pages()) if (p.id !== own.targetId) await fetch(`http://127.0.0.1:${port}/json/close/${p.id}`);

const t = () => new Date().toISOString().slice(11, 23);
const write = (line) => appendFileSync(log, `${t()} ${line}\n`);
const attached = new Map();
function attach(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let url = target.url;
  let id = 0;
  const send = (method, params = {}) => ws.send(JSON.stringify({ id: ++id, method, params }));
  ws.onopen = () => {
    send('Runtime.enable');
    send('Page.enable');
    send('Log.enable');
  };
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    const tag = target.id === own.targetId ? '' : `[Seite ${target.id.slice(0, 6)}] `;
    if (d.method === 'Page.frameNavigated' && !d.params.frame.parentId) url = d.params.frame.url;
    else if (d.method === 'Runtime.consoleAPICalled' && ['error', 'warning', 'assert'].includes(d.params.type))
      write(`${tag}[${d.params.type}] ${url} :: ${d.params.args.map((a) => a.value ?? a.description).join(' ')}`);
    else if (d.method === 'Runtime.exceptionThrown')
      write(`${tag}[exception] ${url} :: ${d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text}`);
    else if (d.method === 'Log.entryAdded' && ['error', 'warning'].includes(d.params.entry.level))
      write(`${tag}[log-${d.params.entry.level}] ${url} :: ${d.params.entry.text} ${d.params.entry.url ?? ''}`);
  };
  ws.onclose = () => attached.delete(target.id);
  ws.onerror = () => {};
  attached.set(target.id, ws);
}
// Auch später geöffnete Seiten (window.open, target=_blank) mitschreiben. Eigene Dialogseiten des Browsers
// (Edge öffnet einige Sekunden nach dem Start edge://sync-confirmation-dialog/, die sich nicht schließen lässt)
// übergehen; connect() in browser.mjs nimmt sie ebenfalls nicht.
const skipped = new Set();
async function scan() {
  for (const p of await pages()) {
    if (attached.has(p.id) || skipped.has(p.id)) continue;
    if (/^(edge|chrome):\/\//.test(p.url)) {
      write(`[Browserseite übergangen] ${p.url}`);
      skipped.add(p.id);
      continue;
    }
    if (p.id !== own.targetId) write(`[neue Seite ${p.id.slice(0, 6)}] ${p.url}`);
    attach(p);
  }
}
await scan();
console.log(`Testbrowser auf Port ${port}, Konsole in ${log}`);
const stop = async () => {
  for (const ws of attached.values()) ws.close();
  await b.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (let i = 0; ; i++) {
  await b.sleep(500);
  if (existsSync(log + '.stop')) await stop();
  if (i % 2) await scan().catch(() => {});
}
