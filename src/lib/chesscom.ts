import { db, putMany } from './db';
import { convertGame, type RawGame } from './pgn';
import type { Game } from './types';

export class ImportError extends Error {}

/** So lange darf eine Antwort dauern; manche Verbindungen bleiben sonst ohne Fehler hängen. */
const TIMEOUT = 20_000;

async function get<T>(url: string, tries = 3): Promise<T> {
  for (let i = 0; ; i++) {
    let r: Response;
    try {
      r = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT) });
      // Im selben Block, weil die Verbindung auch beim Lesen noch abbrechen kann
      if (r.ok) return (await r.json()) as T;
    } catch {
      if (i + 1 < tries) {
        await new Promise((f) => setTimeout(f, 1500 * (i + 1)));
        continue;
      }
      throw new ImportError('chess.com antwortet nicht. Entweder fehlt die Internetverbindung, oder chess.com sperrt den Zugriff gerade. Versuche es später noch einmal.');
    }
    if (r.status === 404 || r.status === 410) throw new ImportError('Diesen Benutzernamen gibt es auf chess.com nicht. Prüfe die Schreibweise.');
    if (i + 1 < tries && (r.status === 429 || r.status >= 500)) {
      await new Promise((f) => setTimeout(f, 3000 * (i + 1)));
      continue;
    }
    throw new ImportError(`chess.com antwortet mit einem Fehler (${r.status}). Versuche es in ein paar Minuten noch einmal.`);
  }
}

export interface ImportProgress {
  done: number;
  total: number;
  games: number;
}

/**
 * Lädt alle Monatsarchive. Schon geladene, abgeschlossene Monate werden übersprungen;
 * die beiden jüngsten Monate werden immer neu geholt.
 */
export async function importGames(user: string, onProgress: (p: ImportProgress) => void): Promise<{ added: number; skipped: number; missing: number }> {
  const me = user.trim().toLowerCase();
  if (!/^[a-z0-9_-]{2,40}$/.test(me)) throw new ImportError('Bitte gib einen gültigen chess.com-Benutzernamen ein.');
  const { archives } = await get<{ archives: string[] }>(`https://api.chess.com/pub/player/${me}/games/archives`);
  const d = await db();
  const todo: string[] = [];
  for (const [i, url] of archives.entries()) {
    if (i >= archives.length - 2 || !(await d.get('months', `${me}|${url}`))) todo.push(url);
  }
  // Neueste zuerst: so sind die wichtigen Partien sofort da
  todo.reverse();
  const known = new Set(await d.getAllKeysFromIndex('games', 'user', me));
  let added = 0;
  let skipped = 0;
  let missing = 0;
  let inRow = 0;
  onProgress({ done: 0, total: todo.length, games: 0 });
  for (const [i, url] of todo.entries()) {
    let games: RawGame[];
    try {
      ({ games } = await get<{ games: RawGame[] }>(url));
      inRow = 0;
    } catch (e) {
      // Ein einzelner Monat darf fehlen und wird beim nächsten Laden nachgeholt; bei zweien hintereinander liegt es an der Verbindung
      if (++inRow >= 2) throw e;
      missing++;
      continue;
    }
    const rows: Game[] = [];
    for (const raw of games) {
      const g = convertGame(raw, me);
      if (!g) skipped++;
      else if (!known.has(g.id)) rows.push(g);
    }
    await putMany('games', rows);
    await d.put('months', { key: `${me}|${url}`, user: me, url, count: games.length, at: Date.now() });
    added += rows.length;
    onProgress({ done: i + 1, total: todo.length, games: added });
  }
  return { added, skipped, missing };
}

export async function loadGames(user: string): Promise<Game[]> {
  const rows = await (await db()).getAllFromIndex('games', 'user', user.toLowerCase());
  return rows.sort((a, b) => b.t - a.t);
}
