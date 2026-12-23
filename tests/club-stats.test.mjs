// Tests für scripts/club-stats.mjs ohne Netz: Lichess wird durch feste Antworten ersetzt
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { Chess } from 'chessops/chess';
import { makeFen } from 'chessops/fen';
import { parseSan } from 'chessops/san';
import { analyse, collectPositions, createExplorer, loadToken, run, spanParse, summarize, writeShares } from '../scripts/club-stats.mjs';

const SAMPLE = 'tests/fixtures/pack-sample.json';
const TOKEN = 'lip_TESTTOKEN0815';
const tmp = mkdtempSync(join(tmpdir(), 'club-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const epd = (sans) => {
  const pos = Chess.default();
  for (const s of sans.split(' ')) pos.play(parseSan(pos, s));
  return makeFen(pos.toSetup(), { epd: true });
};
// Züge mit [san, uci, weiß, remis, schwarz]
const answer = (moves) => {
  const ms = moves.map(([san, uci, white, draws, black]) => ({ san, uci, white, draws, black, averageRating: 1500 }));
  const sum = (k) => ms.reduce((s, m) => s + m[k], 0);
  return { white: sum('white'), draws: sum('draws'), black: sum('black'), moves: ms };
};
const BASE = 'd4 d5 Bf4 Nf6 e3';
const DB = new Map([
  // 1000 Partien: Nf6 50 %, Nc6 20 %, Bf5 15 %, e6 10 %, c5 5 %
  [epd('d4 d5 Bf4'), answer([['Nf6', 'g8f6', 250, 0, 250], ['Nc6', 'b8c6', 100, 0, 100], ['Bf5', 'c8f5', 75, 0, 75], ['e6', 'e7e6', 50, 0, 50], ['c5', 'c7c5', 25, 0, 25]])],
  // 1000 Partien: e6 40 %, c5 30 %, Bf5 20 %, g6 6 %, a6 4 %
  [epd(BASE), answer([['e6', 'e7e6', 200, 100, 100], ['c5', 'c7c5', 150, 0, 150], ['Bf5', 'c8f5', 100, 0, 100], ['g6', 'g7g6', 30, 0, 30], ['a6', 'a7a6', 20, 0, 20]])],
  [epd(`${BASE} e6 Nf3`), answer([['c5', 'c7c5', 300, 0, 300], ['Bd6', 'f8d6', 200, 0, 200]])],
  [epd(`${BASE} e6 Nf3 c5 c3`), answer([['Nc6', 'b8c6', 350, 0, 350], ['Qb6', 'd8b6', 150, 0, 150]])],
  [epd(`${BASE} c5 c3`), answer([['Nc6', 'b8c6', 500, 0, 500]])],
  // zu wenige Partien für eine Aussage
  [epd(`${BASE} c5 c3 Nc6 Nd2`), answer([['Qb6', 'd8b6', 15, 0, 15], ['Bf5', 'c8f5', 10, 0, 10]])],
  [epd(`${BASE} c5 c3 Nc6 Nd2 Qb6 Qb3`), answer([['c4', 'c5c4', 400, 0, 400], ['Qxb3', 'b6b3', 100, 0, 100]])],
]);

/** Nachgebautes Lichess mit Uhr: zeichnet Anfragen, Kopfzeilen und Wartezeiten auf */
function fakeLichess({ fail = [] } = {}) {
  const st = { t: 0, calls: [], sleeps: [], logs: [] };
  st.now = () => st.t;
  st.sleep = async (ms) => (st.sleeps.push(ms), (st.t += ms));
  st.log = (s) => st.logs.push(String(s));
  st.fetch = async (url, init) => {
    st.calls.push({ url, t: st.t, auth: init?.headers?.Authorization });
    st.t += 50;
    const status = fail.shift();
    if (status) return new Response('nein', { status });
    const fen = new URL(url).searchParams.get('fen');
    const key = fen.split(' ').slice(0, 4).join(' ');
    if (!DB.has(key)) return new Response(`unbekannt ${fen}`, { status: 400 });
    return new Response(JSON.stringify(DB.get(key)), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return st;
}
// envFile zeigt ins Leere, damit ein echtes .env.local im Projektordner die Tests nicht beeinflusst
const deps = (st, extra = {}) => ({ fetch: st.fetch, sleep: st.sleep, now: st.now, log: st.log, env: { LICHESS_TOKEN: TOKEN }, envFile: join(tmp, 'kein-env'), ...extra });

describe('Stellungen eines Pakets', () => {
  it('sammelt alle Stellungen mit dem Gegner am Zug ab dem Ende von start, mit Endstellungen', () => {
    const pack = JSON.parse(readFileSync(SAMPLE, 'utf8'));
    const { positions } = collectPositions(pack);
    expect(positions.size).toBe(7);
    expect([...positions.keys()].sort()).toEqual([...DB.keys()].sort());
    expect([...positions.get(epd(BASE)).covered].sort()).toEqual(['c5', 'e6']);
    expect(positions.get(epd(`${BASE} c5 c3 Nc6 Nd2 Qb6 Qb3`)).covered.size).toBe(0);
  });

  it('meldet ungültige Züge mit Variante', () => {
    expect(() => collectPositions({ id: 'x', side: 'white', start: [], lines: [{ id: 'kaputt', sans: ['d4', 'Ke7'] }] })).toThrow(/kaputt.*Ke7/);
  });

  it('rechnet Anteile und Punkte aus Sicht des Pakets, Rochade wie in der App', () => {
    const fen = `${epd(BASE)} 0 1`;
    const s = summarize(fen, DB.get(epd(BASE)), 'white');
    expect(s.total).toBe(1000);
    expect(s.moves[0]).toEqual({ san: 'e6', uci: 'e7e6', share: 40, score: 62.5, n: 400 });
    expect(summarize(fen, DB.get(epd(BASE)), 'black').moves[0].score).toBe(37.5);
    const castle = summarize('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', answer([['O-O', 'e1g1', 1, 0, 0], ['Kd1', 'e1d1', 1, 0, 0]]), 'white');
    expect(castle.moves.map((m) => m.uci)).toEqual(['e1h1', 'e1d1']);
  });
});

describe('Auswertung', () => {
  const pack = JSON.parse(readFileSync(SAMPLE, 'utf8'));
  const collected = collectPositions(pack);
  const stats = new Map([...collected.positions.values()].map((p) => [p.epd, summarize(p.fen, DB.get(p.epd), pack.side)]));
  const res = analyse(pack, collected, stats);

  it('liefert den Anteil des Gegnerzugs am Abzweig', () => {
    const qb6 = res.lines.find((l) => l.id === 'qb6');
    expect(qb6).toMatchObject({ fork: 5, forkMove: '3...c5', share: 30, games: 1000 });
    expect(res.lines.find((l) => l.id === 'stamm').share).toBeUndefined();
    // Stamm: Nf6 50 % · e6 40 % · c5 60 % = 12 %
    expect(res.lines.find((l) => l.id === 'stamm').reach).toBe(12);
  });

  it('findet häufige Gegnerzüge ohne Antwort, aber nicht seltene oder schwach belegte', () => {
    const gaps = res.gaps.map((g) => `${g.sans.length}:${g.san}`);
    // nicht dabei: abgedeckte Züge, 5:g6 (6 %), 9:Bf5 (nur 50 Partien)
    expect(gaps.sort()).toEqual(['3:Bf5', '3:Nc6', '3:e6', '5:Bf5', '7:Bd6']);
    // nach Gewicht (Anteil mal Partien) sortiert
    expect(res.gaps[0]).toMatchObject({ san: 'Bd6', share: 40, total: 1000 });
    expect(res.after.map((g) => g.san).sort()).toEqual(['Nc6', 'Qb6', 'Qxb3', 'c4']);
  });

  it('erklärt Abzweige ohne Gegneranteil', () => {
    const p = { id: 'y', side: 'white', start: ['d4'], lines: [{ id: 'a', parent: null, sans: ['d4', 'd5', 'c4'] }, { id: 'b', parent: 'a', sans: ['d4', 'd5', 'Bf4'] }] };
    const c = collectPositions(p);
    const r = analyse(p, c, new Map());
    expect(r.lines.find((l) => l.id === 'b').note).toMatch(/eigenen Zug/);
  });
});

describe('Anfragen an Lichess', () => {
  it('schickt den Schlüssel nur im Kopf, wartet zwischen Anfragen und speichert Antworten', async () => {
    const st = fakeLichess();
    const cache = join(tmp, 'cache1');
    const out = join(tmp, 'out1');
    expect(await run([SAMPLE, '--cache', cache, '--out', out], deps(st))).toBe(0);
    expect(st.calls).toHaveLength(7);
    expect(st.calls.every((c) => c.auth === `Bearer ${TOKEN}`)).toBe(true);
    expect(st.calls.every((c) => !c.url.includes(TOKEN))).toBe(true);
    for (let i = 1; i < st.calls.length; i++) expect(st.calls[i].t - st.calls[i - 1].t).toBeGreaterThanOrEqual(1000);
    expect(st.calls[0].url).toContain('ratings=1200,1400,1600,1800');
    expect(st.calls[0].url).toContain('speeds=blitz,rapid');
    // Ausgabe, Zwischenspeicher und Datei enthalten den Schlüssel nicht
    expect(st.logs.join('\n')).not.toContain(TOKEN);
    for (const f of readdirSync(cache)) expect(readFileSync(join(cache, f), 'utf8')).not.toContain(TOKEN);
    const file = readFileSync(join(out, 'pack-sample.json'), 'utf8');
    expect(file).not.toContain(TOKEN);
    const club = JSON.parse(file);
    expect(club).toMatchObject({ schema: 1, pack: 'pack-sample', side: 'white', moveFields: ['san', 'uci', 'share', 'score'] });
    expect(Object.keys(club.positions)).toHaveLength(7);
    expect(club.positions[epd(BASE)]).toEqual({ n: 1000, moves: [['e6', 'e7e6', 40, 62.5], ['c5', 'c7c5', 30, 50], ['Bf5', 'c8f5', 20, 50], ['g6', 'g7g6', 6, 50], ['a6', 'a7a6', 4, 50]] });
    const log = st.logs.join('\n');
    expect(log).toContain('qb6');
    expect(log).toMatch(/3\.\.\.c5: 30 % von 1\.000 Partien/);
    expect(log).toMatch(/nach 1\.d4 d5 2\.Bf4 Nf6 3\.e3: 3\.\.\.Bf5 in 20 %/);

    // zweiter Lauf: alles aus dem Zwischenspeicher
    const st2 = fakeLichess();
    expect(await run([SAMPLE, '--cache', cache, '--out', out], deps(st2))).toBe(0);
    expect(st2.calls).toHaveLength(0);
    expect(st2.logs.join('\n')).toContain('aus dem Zwischenspeicher: 7');
  });

  it('wartet bei HTTP 429 eine Minute und versucht es dann noch einmal', async () => {
    const st = fakeLichess({ fail: [429] });
    const ex = createExplorer({ token: TOKEN, cacheDir: join(tmp, 'cache429'), fetch: st.fetch, sleep: st.sleep, now: st.now, log: st.log });
    const j = await ex.get(`${epd(BASE)} 0 1`);
    expect(j.white).toBe(500);
    expect(st.calls).toHaveLength(2);
    expect(st.sleeps).toContain(60_000);
    expect(st.logs.join('\n')).toContain('HTTP 429');
  });

  it('gibt nach mehreren 429 auf', async () => {
    const st = fakeLichess({ fail: [429, 429, 429, 429] });
    const ex = createExplorer({ token: TOKEN, cacheDir: join(tmp, 'cache429b'), fetch: st.fetch, sleep: st.sleep, now: st.now, log: st.log });
    await expect(ex.get(`${epd(BASE)} 0 1`)).rejects.toThrow(/keine Antwort/);
  });

  it('meldet einen abgelehnten Schlüssel, ohne ihn zu zeigen', async () => {
    const st = fakeLichess({ fail: [401] });
    const err = await run([SAMPLE, '--cache', join(tmp, 'cache401'), '--out', join(tmp, 'out401')], deps(st)).catch((e) => e);
    expect(err.message).toMatch(/lehnt den Zugangsschlüssel ab \(HTTP 401\)/);
    expect(err.message).not.toContain(TOKEN);
  });

  it('verlangt einen Schlüssel', async () => {
    await expect(run([SAMPLE, '--cache', join(tmp, 'c'), '--out', join(tmp, 'o')], { ...deps(fakeLichess()), env: {} })).rejects.toThrow(/LICHESS_TOKEN fehlt/);
  });

  it('liest den Schlüssel aus der Umgebung oder aus .env.local', () => {
    const f = join(tmp, 'env.local');
    writeFileSync(f, 'ANDERES=1\nLICHESS_TOKEN=lip_ausDatei\n');
    expect(loadToken({ LICHESS_TOKEN: 'lip_env' }, f)).toBe('lip_env');
    expect(loadToken({}, f)).toBe('lip_ausDatei');
    expect(loadToken({}, join(tmp, 'gibtsnicht'))).toBeUndefined();
  });

  it('prüft Optionen', async () => {
    await expect(run([SAMPLE, '--ratings', '1300'], deps(fakeLichess()))).rejects.toThrow(/Wertungsgruppe/);
    await expect(run([SAMPLE, '--speeds', 'schnell'], deps(fakeLichess()))).rejects.toThrow(/unbekannt/);
  });
});

describe('share ins Paket schreiben', () => {
  it('trägt share ein und lässt den Rest der Datei unverändert', async () => {
    const copy = join(tmp, 'pack-sample.json');
    const before = readFileSync(SAMPLE, 'utf8');
    writeFileSync(copy, before);
    const st = fakeLichess();
    expect(await run([copy, '--write-shares', '--cache', join(tmp, 'cache-ws'), '--out', join(tmp, 'out-ws')], deps(st))).toBe(0);
    const after = readFileSync(copy, 'utf8');
    const a = before.split('\n');
    const b = after.split('\n');
    expect(b).toHaveLength(a.length);
    const changed = a.map((l, i) => (l === b[i] ? null : i)).filter((i) => i !== null);
    expect(changed).toHaveLength(1);
    expect(b[changed[0]]).toContain('"priority": 1, "share": 30, "notes"');
    expect(JSON.parse(after).lines.find((l) => l.id === 'qb6').share).toBe(30);
    // zweiter Lauf ersetzt den Wert, statt ihn doppelt einzutragen
    expect(writeShares(after, new Map([['qb6', 7.5]]))).toBe(after.replace('"share": 30', '"share": 7.5'));
  });

  it('passt sich mehrzeiligen Paketen an', () => {
    const pack = { id: 'p', lines: [{ id: 'a', parent: null, priority: 1, notes: [] }, { id: 'b', parent: 'a', priority: 2, share: 5, notes: [] }], traps: [{ id: 'a', priority: 9 }] };
    const text = `${JSON.stringify(pack, null, 2)}\n`;
    const out = writeShares(text, new Map([['a', 12], ['b', 40]]));
    expect(out).toContain('"priority": 1,\n      "share": 12,\n      "notes"');
    expect(out).toContain('"share": 40');
    expect(JSON.parse(out).traps).toEqual([{ id: 'a', priority: 9 }]);
    expect(out.replace('"priority": 1,\n      "share": 12,', '"priority": 1,').replace('"share": 40', '"share": 5')).toBe(text);
  });

  it('liest JSON mit Positionen und lehnt kaputtes JSON ab', () => {
    const root = spanParse('{"a": [1, {"b": "x\\"y"}], "c": null}');
    expect(root.props.map((p) => p.key)).toEqual(['a', 'c']);
    expect(root.props[0].value.items[1].props[0].value.value).toBe('x"y');
    expect(() => spanParse('{"a": 1,}')).toThrow();
    expect(() => writeShares('{"lines": 3}', new Map())).toThrow(/ohne lines/);
  });
});
