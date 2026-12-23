// Lernstand als Datei sichern und wieder laden: zum Umzug auf ein anderes Gerät oder nach dem Leeren des Browserspeichers.
// Partien gehören nicht dazu, die lädt die App wieder von chess.com.
import { db } from './db';
import type { Pack } from './pack';
import type { Card, Course, Eval, Settings } from './types';

export const BACKUP_APP = 'eroeffnungstrainer';

export interface Backup {
  app: typeof BACKUP_APP;
  version: 1;
  /** ISO-Zeitpunkt der Sicherung */
  exported: string;
  settings: Settings;
  cards: Card[];
  courses: Course[];
  /** von der App erzeugte Eröffnungen */
  packs: Pack[];
  /** Fortschritt außerhalb der Karten: Übungstage, Fallen, Rätsel, eigene Äste … */
  meta: { key: string; value: unknown }[];
  /** Stockfish-Bewertungen, nur wenn gewünscht */
  evals?: Eval[];
}

export async function makeBackup(settings: Settings, withEvals: boolean): Promise<Backup> {
  const d = await db();
  const [cards, courses, packs, meta, evals] = await Promise.all([
    d.getAll('cards'),
    d.getAll('courses'),
    d.getAll('packs'),
    d.getAll('meta'),
    withEvals ? d.getAll('evals') : Promise.resolve(undefined),
  ]);
  return { app: BACKUP_APP, version: 1, exported: new Date().toISOString(), settings, cards, courses, packs, meta, ...(evals && { evals }) };
}

export const backupName = (b: Pick<Backup, 'exported'>): string => `eroeffnungstrainer-lernstand-${b.exported.slice(0, 10)}.json`;

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const arr = (x: unknown, ok: (r: Record<string, unknown>) => boolean): boolean => Array.isArray(x) && x.every((r) => isObj(r) && ok(r));
const str = (r: Record<string, unknown>, k: string) => typeof r[k] === 'string';

/** Liest eine Sicherung; wirft einen verständlichen Fehler, wenn die Datei keine ist. */
export function readBackup(text: string): Backup {
  let b: unknown;
  try {
    b = JSON.parse(text);
  } catch {
    throw new Error('Die Datei ist keine Sicherung dieser App (kein gültiges JSON).');
  }
  if (!isObj(b) || b.app !== BACKUP_APP) throw new Error('Die Datei ist keine Sicherung dieser App.');
  if (b.version !== 1) throw new Error('Diese Sicherung stammt aus einer neueren Version der App.');
  const s = b.settings;
  if (!isObj(s) || !Array.isArray(s.repertoire) || typeof s.user !== 'string') throw new Error('In der Sicherung fehlen die Einstellungen.');
  if (!arr(b.cards, (c) => str(c, 'id') && str(c, 'epd') && str(c, 'best') && typeof c.box === 'number' && typeof c.due === 'number'))
    throw new Error('Die Karten in der Sicherung sind beschädigt.');
  if (!arr(b.courses, (c) => str(c, 'id'))) throw new Error('Die Kurse in der Sicherung sind beschädigt.');
  if (!arr(b.packs, (p) => str(p, 'id') && Array.isArray(p.lines))) throw new Error('Die Eröffnungen in der Sicherung sind beschädigt.');
  if (!arr(b.meta, (m) => str(m, 'key'))) throw new Error('Der Fortschritt in der Sicherung ist beschädigt.');
  if (b.evals !== undefined && !arr(b.evals, (e) => str(e, 'epd'))) throw new Error('Die Analyse in der Sicherung ist beschädigt.');
  if (typeof b.exported !== 'string') throw new Error('In der Sicherung fehlt das Datum.');
  return b as unknown as Backup;
}

/** Ersetzt Karten, Kurse, eigene Eröffnungen und Fortschritt; Bewertungen kommen dazu. Einstellungen setzt der Aufrufer. */
export async function restoreBackup(b: Backup): Promise<void> {
  const d = await db();
  const tx = d.transaction(['cards', 'courses', 'packs', 'meta', 'evals'], 'readwrite');
  await Promise.all([tx.objectStore('cards').clear(), tx.objectStore('courses').clear(), tx.objectStore('packs').clear(), tx.objectStore('meta').clear()]);
  for (const c of b.cards) void tx.objectStore('cards').put(c);
  for (const c of b.courses) void tx.objectStore('courses').put(c);
  for (const p of b.packs) void tx.objectStore('packs').put(p);
  for (const m of b.meta) void tx.objectStore('meta').put(m);
  for (const e of b.evals ?? []) void tx.objectStore('evals').put(e);
  await tx.done;
}
