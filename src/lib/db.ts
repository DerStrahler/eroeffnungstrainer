import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Pack } from './pack';
import type { Card, Course, Eval, Game } from './types';

interface Schema extends DBSchema {
  games: { key: string; value: Game; indexes: { user: string } };
  months: { key: string; value: { key: string; user: string; url: string; count: number; at: number } };
  evals: { key: string; value: Eval };
  cards: { key: string; value: Card };
  courses: { key: string; value: Course };
  cache: { key: string; value: { key: string; at: number; data: unknown } };
  /** von der App erzeugte Wissenspakete */
  packs: { key: string; value: Pack };
  /** Lernfortschritt außerhalb der Karten: Übungstage, Partie-Echo, Fallen, Baumstand */
  meta: { key: string; value: { key: string; value: unknown } };
}

let dbp: Promise<IDBPDatabase<Schema>> | null = null;
export const db = (): Promise<IDBPDatabase<Schema>> =>
  (dbp ??= openDB<Schema>('eroeffnungstrainer', 2, {
    upgrade(d, old) {
      if (old < 1) {
        d.createObjectStore('games', { keyPath: 'id' }).createIndex('user', 'user');
        d.createObjectStore('months', { keyPath: 'key' });
        d.createObjectStore('evals', { keyPath: 'epd' });
        d.createObjectStore('cards', { keyPath: 'id' });
        d.createObjectStore('courses', { keyPath: 'id' });
        d.createObjectStore('cache', { keyPath: 'key' });
      }
      // alpha 1.1: Daten aus alpha 1.0 bleiben erhalten
      if (old < 2) {
        d.createObjectStore('packs', { keyPath: 'id' });
        d.createObjectStore('meta', { keyPath: 'key' });
      }
    },
  }));

export async function getMeta<T>(key: string, fallback: T): Promise<T> {
  const r = await (await db()).get('meta', key);
  return r ? (r.value as T) : fallback;
}
export async function setMeta(key: string, value: unknown): Promise<void> {
  await (await db()).put('meta', { key, value });
}

export async function putMany(store: 'games' | 'evals' | 'cards', rows: (Game | Eval | Card)[]): Promise<void> {
  const tx = (await db()).transaction(store, 'readwrite');
  for (const r of rows) void tx.store.put(r as never);
  await tx.done;
}

/** Antwort aus dem Zwischenspeicher oder frisch laden. Klappt das Laden nicht, ist eine abgelaufene Antwort besser als keine. */
export async function cached<T>(key: string, days: number, load: () => Promise<T>): Promise<T> {
  const d = await db();
  const hit = await d.get('cache', key);
  if (hit && Date.now() - hit.at < days * 86400e3) return hit.data as T;
  let data: T;
  try {
    data = await load();
  } catch (e) {
    if (hit) return hit.data as T;
    throw e;
  }
  await d.put('cache', { key, at: Date.now(), data });
  return data;
}
