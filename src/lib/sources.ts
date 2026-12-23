import { after, toFen } from './chess';
import { cached } from './db';

/* Freie Wissensquellen. Übertragen wird immer nur die Stellung, nie der Benutzername. */

/** weg = nicht erreichbar oder unbrauchbare Antwort, voll = zu viele Anfragen, login = nur noch mit Anmeldung */
export type Outage = 'weg' | 'voll' | 'login';
export class SourceError extends Error {
  readonly kind: Outage;
  constructor(message: string, kind: Outage = 'weg') {
    super(message);
    this.kind = kind;
  }
}

/** So lange auf eine Antwort warten; ohne Grenze hält eine hängende Anfrage alle folgenden auf */
const WAIT = 15_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Lichess bittet darum, Anfragen nacheinander zu stellen. */
function serial(gap: number) {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(fn: () => Promise<T>): Promise<T> => {
    const p = tail.then(fn);
    tail = p.catch(() => undefined).then(() => sleep(gap));
    return p;
  };
}
const lichess = serial(250);
const cdb = serial(120);

export interface BookMove {
  uci: string;
  san: string;
  w: number;
  d: number;
  b: number;
  n: number;
  avg: number;
}
export interface Masters {
  n: number;
  moves: BookMove[];
  top: { id: string; white: string; black: string; year: number; winner: 'white' | 'black' | null; wr: number; br: number }[];
}

interface RawMasters {
  white: number;
  draws: number;
  black: number;
  moves: { uci: string; san: string; white: number; draws: number; black: number; averageRating: number }[];
  topGames?: { id: string; winner: 'white' | 'black' | null; white: { name: string; rating: number }; black: { name: string; rating: number }; year: number }[];
}

async function askMasters(epd: string): Promise<Masters> {
  const url = `https://explorer.lichess.org/masters?moves=12&topGames=4&fen=${encodeURIComponent(toFen(epd))}`;
  const get = () => fetch(url, { signal: AbortSignal.timeout(WAIT) });
  const gone = 'Die Meisterdatenbank ist gerade nicht erreichbar.';
  let r: Response;
  try {
    r = await get();
    if (r.status === 429) {
      await sleep(60_000);
      r = await get();
    }
  } catch {
    throw new SourceError(gone);
  }
  if (r.status === 401) throw new SourceError('Lichess verlangt für die Meisterdatenbank inzwischen eine Anmeldung.', 'login');
  if (r.status === 429) throw new SourceError('Lichess nimmt gerade keine weiteren Anfragen an.', 'voll');
  if (!r.ok) throw new SourceError(`Die Meisterdatenbank antwortet mit Fehler ${r.status}.`);
  try {
    const j = (await r.json()) as RawMasters;
    return {
      n: j.white + j.draws + j.black,
      moves: j.moves.map((m) => ({ uci: m.uci, san: m.san, w: m.white, d: m.draws, b: m.black, n: m.white + m.draws + m.black, avg: m.averageRating })),
      top: (j.topGames ?? []).map((g) => ({ id: g.id, white: g.white.name, black: g.black.name, wr: g.white.rating, br: g.black.rating, year: g.year, winner: g.winner })),
    };
  } catch {
    // Mitten in der Antwort abgerissen oder gar keine Daten, etwa die Anmeldeseite eines WLANs
    throw new SourceError(gone);
  }
}

/**
 * Meisterpartien zu einer Stellung.
 * retry: Pausen in ms, nach denen bei einer kurzen Störung neu gefragt wird (ohne: gar nicht).
 * signal: Wer nicht mehr wartet, gibt damit seine Plätze in der Warteschlange frei.
 */
export function masters(epd: string, { retry = [], signal }: { retry?: number[]; signal?: AbortSignal } = {}): Promise<Masters> {
  return cached(`m|${epd}`, 60, () =>
    lichess(async () => {
      const t0 = Date.now();
      for (let i = 0; ; i++) {
        signal?.throwIfAborted();
        try {
          return await askMasters(epd);
        } catch (e) {
          // Hing die Anfrage schon bis zur Zeitgrenze, wäre jeder weitere Versuch genauso lang
          if (!(e instanceof SourceError) || e.kind !== 'weg' || i >= retry.length || Date.now() - t0 >= WAIT) throw e;
          await sleep(retry[i]);
        }
      }
    }),
  );
}

export interface CloudMove {
  uci: string;
  san: string;
  /** Centipawns aus Sicht der Seite am Zug */
  cp: number;
}

/** Zugbewertungen der chinesischen Cloud-Datenbank chessdb.cn. */
export function cloudMoves(epd: string): Promise<CloudMove[]> {
  return cached(`c|${epd}`, 60, () =>
    cdb(async () => {
      let r: Response;
      try {
        r = await fetch(`https://www.chessdb.cn/cdb.php?action=queryall&json=1&board=${encodeURIComponent(toFen(epd))}`, { signal: AbortSignal.timeout(WAIT) });
      } catch {
        throw new SourceError('chessdb.cn ist gerade nicht erreichbar.');
      }
      if (!r.ok) throw new SourceError(`chessdb.cn antwortet mit Fehler ${r.status}.`);
      const j = (await r.json()) as { status: string; moves?: { uci: string; score: number }[] };
      if (j.status !== 'ok' || !j.moves) return [];
      return j.moves
        .filter((m) => typeof m.score === 'number')
        .flatMap((m) => {
          const st = after(epd, m.uci);
          return st ? [{ uci: st.uci, san: st.san, cp: m.score }] : [];
        });
    }),
  );
}

export interface WikiPage {
  title: string;
  url: string;
  plies: number;
  text: string;
}

const wikiTitle = (sans: string[]): string =>
  ['Chess Opening Theory', ...sans.map((s, i) => `${Math.floor(i / 2) + 1}${i % 2 ? '...' : '. '}${s}`)].join('/');

/** Sucht die tiefste vorhandene Wikibooks-Seite entlang der Zugfolge. */
export async function wiki(sans: string[]): Promise<WikiPage | null> {
  if (!sans.length) return null;
  const line = sans.slice(0, 24);
  return cached(`w|${line.join(' ')}`, 60, async () => {
    const api = 'https://en.wikibooks.org/w/api.php?format=json&formatversion=2&origin=*&redirects=1&action=query';
    const titles = line.map((_, i) => wikiTitle(line.slice(0, i + 1)));
    try {
      const found = new Map<string, number>();
      const r = await fetch(`${api}&titles=${encodeURIComponent(titles.join('|'))}`);
      const j = (await r.json()) as { query?: { redirects?: { from: string; to: string }[]; pages?: { title: string; missing?: boolean }[] } };
      const exists = new Set((j.query?.pages ?? []).filter((p) => !p.missing).map((p) => p.title));
      const redir = new Map((j.query?.redirects ?? []).map((x) => [x.from, x.to]));
      titles.forEach((t, i) => {
        const to = redir.get(t) ?? t;
        if (exists.has(to)) found.set(to, i + 1);
      });
      for (const [title, plies] of [...found.entries()].reverse()) {
        const r2 = await fetch(`${api}&prop=extracts&explaintext=1&titles=${encodeURIComponent(title)}`);
        const j2 = (await r2.json()) as { query?: { pages?: { extract?: string }[] } };
        const text = (j2.query?.pages?.[0]?.extract ?? '').trim();
        if (text.length < 80) continue;
        return { title, plies, text, url: `https://en.wikibooks.org/wiki/${encodeURIComponent(title.replace(/ /g, '_')).replace(/%2F/g, '/')}` };
      }
      return null;
    } catch {
      throw new SourceError('Wikibooks ist gerade nicht erreichbar.');
    }
  });
}
