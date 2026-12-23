import { afterEach, describe, expect, it, vi } from 'vitest';

const months = new Map<string, unknown>();
vi.mock('../src/lib/db', () => ({
  db: async () => ({ get: async (_: string, k: string) => months.get(k), getAllKeysFromIndex: async () => [], put: async (_: string, v: { key: string }) => void months.set(v.key, v) }),
  putMany: async () => undefined,
}));
const { importGames } = await import('../src/lib/chesscom');

const url = (m: number) => `https://api.chess.com/pub/player/me/games/2026/${m}`;
const json = (d: unknown) => ({ ok: true, status: 200, json: async () => d });
/** bad: Monate, die nie antworten */
function serve(bad: (m: number, call: number) => boolean) {
  const calls = new Map<string, number>();
  vi.stubGlobal('fetch', async (u: string) => {
    if (u.endsWith('archives')) return json({ archives: [1, 2, 3, 4, 5].map(url) });
    const n = (calls.get(u) ?? 0) + 1;
    calls.set(u, n);
    // Abbruch erst beim Lesen der Antwort
    if (bad(+u.split('/').at(-1)!, n)) return { ok: true, status: 200, json: async () => Promise.reject(new TypeError('Failed to fetch')) };
    return json({ games: [] });
  });
  return calls;
}

describe('Import von chess.com', () => {
  afterEach(() => {
    months.clear();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  const run = async () => {
    vi.useFakeTimers();
    const p = importGames('me', () => undefined).then(
      (r) => r,
      (e: Error) => e,
    );
    await vi.runAllTimersAsync();
    return p;
  };

  it('versucht es nach einem Abbruch noch einmal', async () => {
    const calls = serve((m, n) => m === 5 && n === 1);
    expect(await run()).toMatchObject({ missing: 0 });
    expect(calls.get(url(5))).toBe(2);
  });
  it('lässt einen einzelnen Monat aus und merkt ihn sich nicht als geladen', async () => {
    serve((m) => m === 3);
    expect(await run()).toMatchObject({ missing: 1 });
    expect(months.size).toBe(4);
    expect(months.has(`me|${url(3)}`)).toBe(false);
  });
  it('hört auf, wenn die Verbindung ganz weg ist', async () => {
    serve(() => true);
    expect(await run()).toBeInstanceOf(Error);
    expect(months.size).toBe(0);
  });
});
