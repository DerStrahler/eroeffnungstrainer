// Was Spieler deiner Stärke in den Stellungen eines Pakets ziehen (Lichess-Spielerdatenbank).
// Daten: src/data/club/<paket>.json, erzeugt von scripts/club-stats.mjs.
import type { ClubStats } from './sparring';

interface ClubFile {
  schema: 1;
  pack: string;
  /** je Stellung: n Partien, Züge als [san, uci, Anteil in %, Punkte in %] */
  positions: Record<string, { n: number; moves: [string, string, number, number][] }>;
}

const files = import.meta.glob<ClubFile>('../data/club/*.json', { import: 'default' });
const byKey = new Map(Object.entries(files).map(([p, load]) => [p.replace(/^.*\/|\.json$/g, ''), load]));

export function toClubStats(f: ClubFile): ClubStats {
  const out: ClubStats = {};
  for (const [epd, p] of Object.entries(f.positions)) out[epd] = { total: p.n, moves: p.moves.map(([san, uci, share]) => ({ san, uci, share })) };
  return out;
}

const cache = new Map<string, Promise<ClubStats>>();
/** Statistik zum Paket oder null, wenn es keine gibt (dann wählt der Gegner nach Priorität) */
export function loadClub(packId: string): Promise<ClubStats> | null {
  const k = [packId, packId.replace(/^basis-/, '')].find((x) => byKey.has(x));
  if (!k) return null;
  if (!cache.has(k)) cache.set(k, byKey.get(k)!().then(toClubStats));
  return cache.get(k)!;
}
