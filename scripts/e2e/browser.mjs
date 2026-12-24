// Testbrowser für Oberflächentests: startet Edge (oder Chrome) ohne Fenster mit eigenem, leerem Profil
// und steuert ihn über das DevTools-Protokoll.
//
//   import { launch } from './browser.mjs';
//   const b = await launch({ port: 9341 });        // eigener Port je Agent
//   await b.goto('http://localhost:5181/#/');
//   ... b.press('Text'), b.move('e2e4'), b.shot('e2e-out/x.png'), b.errors ...
//   await b.close();                               // beendet den Browser und löscht das Profil
//
// Der Testbrowser ist stumm (--mute-audio): Sonst kämen die Töne der App aus den Lautsprechern.
//
// Mit E2E_GAMES=<Ordner mit arch.json und games.json> beantwortet der Browser Anfragen an api.chess.com
// aus diesen Dateien (chess.com sperrt Browser ohne Fenster).
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const EXES = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function launch({ port = 9341, exe = EXES.find(existsSync), width = 1280, height = 900, out = 'e2e-out' } = {}) {
  mkdirSync(out, { recursive: true });
  // Profil im kurzen Temp-Ordner: In tiefen Projektordnern wird der Pfad für die Browser-Datenbank sonst zu lang
  const profile = resolve(tmpdir(), 'eroeffnungstrainer-e2e', `profil-${port}`);
  rmSync(profile, { recursive: true, force: true });
  const proc = spawn(exe, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--mute-audio', '--no-first-run', '--no-default-browser-check', `--window-size=${width},${height}`, 'about:blank'], { stdio: 'ignore' });
  let list;
  for (let i = 0; i < 300 && !list; i++) {
    await sleep(100);
    list = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).catch(() => null);
  }
  if (!list) throw new Error(`Browser antwortet nicht auf Port ${port}`);
  const b = await connect(port);
  const close = b.close;
  b.close = async () => {
    await b.send('Browser.close').catch(() => {});
    close();
    await new Promise((r) => (proc.exitCode !== null ? r() : proc.once('exit', r)));
    for (let i = 0; i < 20; i++) {
      try { rmSync(profile, { recursive: true, force: true }); break; } catch { await sleep(250); }
    }
  };
  return b;
}

export async function connect(port = 9341) {
  const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  // Edge öffnet kurz nach dem Start eine eigene Seite (edge://sync-confirmation-dialog/); die nie nehmen
  const t = list.find((x) => x.type === 'page' && !/^(edge|chrome):\/\//.test(x.url));
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0;
  const wait = new Map();
  const errors = [];
  const dialogs = [];
  const fixture = process.env.E2E_GAMES;
  let saved;
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id) {
      const w = wait.get(d.id);
      if (!w) return;
      wait.delete(d.id);
      d.error ? w[1](new Error(JSON.stringify(d.error))) : w[0](d.result);
    } else if (d.method === 'Fetch.requestPaused') {
      const u = d.params.request.url;
      let body;
      if (u.endsWith('archives')) body = readFileSync(join(fixture, 'arch.json'), 'utf8');
      else {
        const [y, mo] = u.split('/').slice(-2).map(Number);
        saved ??= JSON.parse(readFileSync(join(fixture, 'games.json'), 'utf8'));
        body = JSON.stringify({ games: saved.filter((g) => { const t = new Date(g.end_time * 1000); return t.getUTCFullYear() === y && t.getUTCMonth() + 1 === mo; }) });
      }
      ws.send(JSON.stringify({ id: ++id, method: 'Fetch.fulfillRequest', params: { requestId: d.params.requestId, responseCode: 200, responseHeaders: [{ name: 'Access-Control-Allow-Origin', value: '*' }, { name: 'Content-Type', value: 'application/json' }], body: Buffer.from(body).toString('base64') } }));
    } else if (d.method === 'Page.javascriptDialogOpening') {
      // Bestätigungsfenster (confirm) annehmen, damit Abläufe ohne Mensch durchlaufen
      dialogs.push(d.params.message);
      ws.send(JSON.stringify({ id: ++id, method: 'Page.handleJavaScriptDialog', params: { accept: true } }));
    } else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text);
    else if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push(d.params.args.map((a) => a.value ?? a.description).join(' '));
    else if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') errors.push(d.params.entry.text + ' ' + (d.params.entry.url ?? ''));
  };
  // Beim Beenden schließt der Browser die Verbindung oft vor seiner Antwort: Offene Anfragen dann freigeben
  ws.onclose = () => { for (const [, fail] of wait.values()) fail(new Error('Verbindung zum Browser beendet')); wait.clear(); };
  const send = (method, params = {}) =>
    new Promise((r, j) => {
      // Antwortet der Browser gar nicht, nach einer Minute mit Meldung abbrechen statt stumm zu hängen
      const late = setTimeout(() => j(new Error(`Der Browser antwortet nicht auf ${method}: ${String(params.expression ?? params.url ?? '').slice(0, 200)}`)), 60_000);
      late.unref();
      const done = (f) => (x) => { clearTimeout(late); f(x); };
      wait.set(++id, [done(r), done(j)]);
      ws.send(JSON.stringify({ id, method, params }));
    });
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Log.enable');
  if (fixture) await send('Fetch.enable', { patterns: [{ urlPattern: 'https://api.chess.com/*' }] });
  const ev = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const until = async (expr, ms = 15000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const v = await ev(expr).catch(() => null);
      if (v) return v;
      await sleep(80);
    }
    // Dazuschreiben, was gerade zu sehen ist: Seltene Aussetzer lassen sich sonst nicht erklären
    const state = await ev(`JSON.stringify({ adresse: location.hash, titel: [...document.querySelectorAll('h1,h2')].slice(0, 4).map((x) => x.textContent), gerollt: Math.round(scrollY), fokus: document.activeElement?.textContent?.trim().slice(0, 40), meldung: document.querySelector('[role=alert]')?.textContent })`).catch(() => '');
    throw new Error('Zeit abgelaufen: ' + expr + ' ' + state);
  };
  const click = async (x, y) => { for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }); };
  return {
    send, ev, sleep, until, errors, dialogs,
    close: () => ws.close(),
    // lädt die Seite immer neu, auch wenn sich nur der Teil nach # ändert
    goto: async (url) => {
      await send('Page.navigate', { url: 'about:blank' });
      await sleep(150);
      await send('Page.navigate', { url });
      await sleep(300);
      await until(`document.readyState==='complete' && !!document.querySelector('main, body > *')`);
    },
    size: (w, h, mobile = false) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile }),
    dark: (on) => send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: on ? 'dark' : 'light' }] }),
    reducedMotion: (on) => send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: on ? 'reduce' : 'no-preference' }] }),
    shot: async (file, full = false) => {
      const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: full });
      writeFileSync(file, Buffer.from(r.data, 'base64'));
    },
    key: async (key) => { for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key, code: key }); },
    mouse: click,
    hover: (x, y) => send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }),
    // echter Mausklick auf das erste sichtbare Element, dessen Text so beginnt
    press: async (text, sel = 'button,a,[role=button]') => {
      // Zweimal: Eine frisch geöffnete Seite kann nach dem ersten Hinrollen noch einmal nach oben springen
      const find = () => until(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(sel)})].find(e=>e.textContent.trim().startsWith(${JSON.stringify(text)})&&!e.disabled&&e.offsetParent);if(!e)return null;e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`, 8000);
      await find();
      await ev('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))');
      const p = await find();
      await click(p.x, p.y);
      await sleep(120);
    },
    // Auswahl der Eröffnungen (#/start): öffnet die Rubrik, in der die Eröffnung steht, und klickt sie an
    choose: async (...names) => {
      await until(`document.querySelectorAll('.picker-side .option-card').length > 5`);
      for (const name of names) {
        const ok = await ev(`(async () => {
          const wait = () => new Promise((r) => setTimeout(r, 60));
          const find = (side) => [...side.querySelectorAll('.option-card')].find((x) => x.querySelector('b').textContent.startsWith(${JSON.stringify(name)}));
          for (const side of document.querySelectorAll('.picker-side'))
            for (const tab of side.querySelectorAll('.seg button')) {
              tab.click();
              await wait();
              const c = find(side);
              if (c) return c.click(), await wait(), true;
            }
          return false;
        })()`);
        if (!ok) throw new Error(`„${name}“ steht nicht in der Auswahl`);
      }
    },
    // Zug auf dem Brett durch Anklicken von Start- und Zielfeld
    move: async (uci, board = '.study-board') => {
      // Erst ins Bild holen und kurz warten: Chessground merkt sich die Lage des Bretts und erneuert sie erst nach dem
      // Scroll-Ereignis. Wer sofort klickt, trifft sonst ein falsches Feld.
      await until(`(()=>{const b=document.querySelector('${board} cg-board');if(!b)return null;b.scrollIntoView({block:'center',behavior:'instant'});return true})()`);
      await sleep(150);
      const o = await until(`(()=>{const b=document.querySelector('${board} cg-board');if(!b)return null;const r=b.getBoundingClientRect();return {x:r.x,y:r.y,s:r.width/8,black:!!document.querySelector('${board} .cg-wrap.orientation-black')}})()`);
      for (const sq of [uci.slice(0, 2), uci.slice(2, 4)]) {
        let f = sq.charCodeAt(0) - 97, r = 8 - +sq[1];
        if (o.black) { f = 7 - f; r = 7 - r; }
        await click(o.x + (f + 0.5) * o.s, o.y + (r + 0.5) * o.s);
        await sleep(90);
      }
    },
  };
}
