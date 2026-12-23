// Ausfall der Meisterdatenbank: sources.ts, db.ts (Zwischenspeicher) und course.ts zusammen, nur Netz und Datenbank sind nachgebaut
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import raw from '../src/data/openings.json';

type Row = { key: string; at: number; data: unknown };
const cache = new Map<string, Row>();
vi.mock('idb', () => ({ openDB: async () => ({ get: async (_: string, k: string) => cache.get(k), put: async (_: string, r: Row) => void cache.set(r.key, r) }) }));

const { SourceError, masters } = await import('../src/lib/sources');
const { buildCourse, courseError } = await import('../src/lib/course');
const { after, START, turnOf, walk } = await import('../src/lib/chess');
const { allOpenings, setOpenings } = await import('../src/lib/openings');
setOpenings(raw as string[][]);

const MOVES = ['e2e4', 'd2d4', 'g1f3', 'e7e5', 'd7d5', 'g8f6', 'c2c4', 'c7c5', 'b1c3', 'b8c6', 'f1c4', 'f8c5', 'd2d3', 'd7d6', 'a2a3', 'a7a6', 'h2h3', 'h7h6', 'c2c3', 'c7c6', 'a3a4', 'a6a5', 'h3h4', 'h6h5'];
/** Antwort wie von Lichess: die ersten drei möglichen Züge aus MOVES */
const answer = (fen: string, n = 1000) => {
  const epd = fen.split(' ').slice(0, 4).join(' ');
  const moves = MOVES.flatMap((u) => after(epd, u) ?? []).slice(0, 3).map((s, i) => ({ uci: s.uci, san: s.san, white: n / 2 / (i + 1), draws: 0, black: 0, averageRating: 2400 }));
  return n ? { white: n, draws: 0, black: 0, moves } : { white: 0, draws: 0, black: 0, moves: [] };
};
const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status });
const offline = () => Promise.reject(new TypeError('Failed to fetch'));

let asked: string[] = [];
let lichess: (fen: string, nr: number) => Response | Promise<Response>;
let chessdb: () => Response | Promise<Response>;
// Eine Uhr für alle Tests: Die Warteschlange in sources.ts lebt weiter und wartet sonst auf eine Uhr, die es nicht mehr gibt
beforeAll(() => void vi.useFakeTimers());
afterAll(() => void vi.useRealTimers());
beforeEach(() => {
  cache.clear();
  asked = [];
  lichess = (fen) => json(answer(fen));
  chessdb = () => json({ status: 'unknown' });
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const u = new URL(url);
    if (u.hostname === 'www.chessdb.cn') return chessdb();
    asked.push(u.searchParams.get('fen')!);
    expect(init?.signal, 'jede Anfrage hat eine Zeitgrenze').toBeInstanceOf(AbortSignal);
    return lichess(u.searchParams.get('fen')!, asked.length);
  });
});
afterEach(async () => {
  await vi.runAllTimersAsync();
  vi.unstubAllGlobals();
});

/** Ergebnis oder Fehler, ohne die Wartezeiten wirklich abzuwarten */
async function run<T>(p: Promise<T>): Promise<{ ok?: T; err?: Error; ms: number }> {
  const t0 = Date.now();
  let out: { ok?: T; err?: Error; ms: number } | null = null;
  p.then((ok) => (out = { ok, ms: Date.now() - t0 }), (err: Error) => (out = { err, ms: Date.now() - t0 }));
  for (let i = 0; i < 20000 && !out; i++) await vi.advanceTimersByTimeAsync(50);
  if (!out) throw new Error('kommt nie zu einem Ergebnis');
  return out;
}
const kind = (e?: Error) => (e instanceof SourceError ? e.kind : `anderer Fehler: ${e?.message}`);

describe('Meisterdatenbank fragen', () => {
  it('überbrückt eine kurze Störung, wenn der Aufrufer das will', async () => {
    lichess = (fen, nr) => (nr <= 2 ? offline() : json(answer(fen)));
    expect((await run(masters(START, { retry: [1000, 3000] }))).ok?.n).toBeGreaterThan(0);
    expect(asked.length).toBe(3);
  });
  it('fragt sonst nur einmal', async () => {
    lichess = offline;
    expect(kind((await run(masters(START))).err)).toBe('weg');
    expect(asked.length).toBe(1);
  });
  it('fragt nicht weiter, wenn Lichess eine Anmeldung verlangt', async () => {
    lichess = () => json({}, 401);
    expect(kind((await run(masters(START, { retry: [1000, 3000] }))).err)).toBe('login');
    expect(asked.length).toBe(1);
  });
  it('wartet bei zu vielen Anfragen eine Minute und fragt dann genau einmal neu', async () => {
    lichess = () => json({}, 429);
    const r = await run(masters(START, { retry: [1000, 3000] }));
    expect(kind(r.err)).toBe('voll');
    expect(asked.length).toBe(2);
    expect(r.ms).toBeGreaterThanOrEqual(60_000);
  });
  it.each([
    ['eine HTML-Seite', () => new Response('<html>Anmeldung im WLAN</html>')],
    ['Daten ohne Züge', () => json({ status: 'wartung' })],
    ['Serverfehler', () => json({}, 503)],
  ])('erkennt eine unbrauchbare Antwort: %s', async (_, res) => {
    lichess = res;
    expect(kind((await run(masters(START))).err)).toBe('weg');
    expect(cache.size).toBe(0);
  });
  it('versucht es nach einer hängenden Anfrage nicht noch einmal', async () => {
    lichess = () => new Promise((_, no) => setTimeout(() => no(new DOMException('zu lang', 'TimeoutError')), 15_000));
    const r = await run(masters(START, { retry: [1000, 3000] }));
    expect(kind(r.err)).toBe('weg');
    expect(asked.length).toBe(1);
  });
  it('nimmt bei einem Ausfall eine abgelaufene Antwort statt gar keiner', async () => {
    cache.set(`m|${START}`, { key: `m|${START}`, at: 0, data: { n: 77, moves: [], top: [] } });
    lichess = offline;
    expect((await run(masters(START))).ok?.n).toBe(77);
    lichess = (fen) => json(answer(fen));
    expect((await run(masters(START))).ok?.n).toBe(1000);
  });
});

describe('Kurs erstellen', () => {
  const italian = () => allOpenings().find((o) => o.name === 'Italian Game')!;
  /** Stockfish: nimmt den ersten möglichen Zug aus MOVES */
  const best = async (epd: string) => MOVES.find((u) => after(epd, u));
  const build = (opt: Partial<Parameters<typeof buildCourse>[3]> = {}) => run(buildCourse(italian(), 'white', 'Italienische Partie', { own: null, bestMove: best, ...opt }));
  const shape = (c?: { lines: { sans: string[] }[] }) => c?.lines.map((l) => l.sans.join(' '));

  it('liefert mit Meisterdatenbank mehrere vollständige Varianten', async () => {
    const { ok } = await build();
    expect(ok!.lines.length).toBeGreaterThan(4);
    for (const l of ok!.lines) expect(turnOf(walk(l.sans).at(-1)!.epd)).toBe('black');
  });
  it('bricht ab, wenn die Datenbank von Anfang an fehlt, ohne sie weiter zu bestürmen', async () => {
    lichess = offline;
    const r = await build();
    expect(kind(r.err)).toBe('weg');
    expect(asked.length).toBe(3);
    expect(r.ms).toBeLessThan(10_000);
    expect(courseError(r.err)).toMatch(/nicht erstellt.*Meisterdatenbank.*später/);
  });
  it('bricht auch ab, wenn sie mittendrin wegbleibt, und fragt für die übrigen Stellungen nicht mehr', async () => {
    lichess = (fen, nr) => (nr > 12 ? offline() : json(answer(fen)));
    const r = await build();
    expect(kind(r.err)).toBe('weg');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(asked.length).toBe(15);
  });
  it('macht beim nächsten Versuch dort weiter und kommt zum selben Kurs', async () => {
    const whole = shape((await build()).ok);
    const all = asked.length;
    cache.clear();
    asked = [];
    lichess = (fen, nr) => (nr > 12 ? offline() : json(answer(fen)));
    await build();
    asked = [];
    lichess = (fen) => json(answer(fen));
    expect(shape((await build()).ok)).toEqual(whole);
    expect(asked.length).toBe(all - 12);
  });
  it('merkt von einer kurzen Störung nichts im Kurs', async () => {
    const whole = shape((await build()).ok);
    cache.clear();
    asked = [];
    lichess = (fen, nr) => (nr === 5 || nr === 20 ? offline() : json(answer(fen)));
    expect(shape((await build()).ok)).toEqual(whole);
  });
  it('nennt bei Drosselung und Anmeldepflicht den richtigen Grund', async () => {
    lichess = () => json({}, 429);
    const r = await build();
    expect(courseError(r.err)).toMatch(/nimmt gerade keine weiteren Anfragen an/);
    expect(asked.length).toBe(2);
    lichess = () => json({}, 401);
    expect(courseError((await build()).err)).toMatch(/verlangt inzwischen eine Anmeldung/);
  });
  it('hört auf, wenn man abbricht', async () => {
    const c = new AbortController();
    setTimeout(() => c.abort(), 2000);
    const r = await build({ signal: c.signal });
    expect(r.err?.name).toBe('AbortError');
    const n = asked.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(asked.length).toBe(n);
  });
  it('nimmt in seltenen Stellungen Stockfish, wenn auch chessdb.cn nichts weiß oder ausfällt', async () => {
    lichess = (fen) => json(answer(fen, 0));
    for (const res of [() => json({ status: 'unknown' }), offline]) {
      cache.clear();
      chessdb = res;
      const { ok } = await build();
      expect(ok!.lines[0].sans.length).toBeGreaterThan(italian().sans.length + 8);
    }
  });
  it('legt keinen Kurs an, der nur aus den Startzügen besteht', async () => {
    lichess = (fen) => json(answer(fen, 0));
    chessdb = offline;
    const r = await build({ bestMove: async () => undefined });
    expect(courseError(r.err)).toBe('Der Kurs wurde nicht erstellt. Ab dieser Stellung sind keine weiteren Züge bekannt.');
  });
});
