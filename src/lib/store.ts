import { create } from 'zustand';
import { positionsToEvaluate, toRecheck, type Evals } from './analysis';
import { importGames, loadGames, type ImportProgress } from './chesscom';
import { cached, db, getMeta, putMany, setMeta } from './db';
import { EnginePool } from './engine';
import { GUIDES } from './guides';
import { loadOpenings } from './openings';
import { loadPacks, type Pack, type PackLine } from './pack';
import { dayKey, echoGame, guidePack, inferParents, migrateIds, moveBranches, supersede, type EchoItem, type Snapshot } from './repertoire';
import { START_ELO, nextElo, recordResult, type PuzzleRec } from './puzzles';
import { cardFor, cardIdFor, review } from './srs';
import { applyFilter, buildTree } from './tree';
import type { Card, Course, Eval, Game, Line, Settings } from './types';

const KEY = 'eroeffnungstrainer.settings';
const cores = navigator.hardwareConcurrency || 4;
export const DEFAULTS: Settings = {
  user: '',
  depth: 14,
  maxMove: 12,
  workers: Math.max(1, Math.min(6, Math.floor(cores / 2))),
  theme: 'light',
  filter: { months: 12, tcs: ['bullet', 'blitz', 'rapid', 'daily'] },
  repertoire: [],
  paused: [],
  sound: true,
  volume: 60,
  boardSize: 560,
  pieces: 'cburnett',
  board: 'holz',
};

/** Lernfortschritt neben den Karten */
export interface Progress {
  /** geübte Stellungen je Tag (JJJJ-MM-TT) */
  activity: Record<string, number>;
  /** Meldungen zu deinen Partien, neueste zuerst */
  echo: EchoItem[];
  /** bis hierhin sind Partien schon ausgewertet (ms) */
  echoSeen: number;
  /** gesammelte Fallen: "<paket>|<falle>" */
  traps: string[];
  /** Baumstand beim letzten Ansehen je Paket */
  snaps: Record<string, Snapshot>;
  /** Äste, die aus deinen Partien entstanden sind, je Paket */
  extra: Record<string, PackLine[]>;
  /** Rätsel: Lernstand je Rätsel-ID und dein Rätselwert */
  puz: Record<string, PuzzleRec>;
  puzElo: number;
}
const PROGRESS: Progress = { activity: {}, echo: [], echoSeen: 0, traps: [], snaps: {}, extra: {}, puz: {}, puzElo: START_ELO };
const ECHO_DAYS = 21;
const ECHO_MAX = 40;

/** Paket mit den Ästen aus deinen Partien */
function withExtra(p: Pack, extra: PackLine[] | undefined): Pack {
  if (!extra?.length) return p;
  const ids = new Set(p.lines.map((l) => l.id));
  return { ...p, lines: [...p.lines, ...extra.filter((l) => !ids.has(l.id))] };
}

function readSettings(): Settings {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
    return { ...DEFAULTS, ...s, filter: { ...DEFAULTS.filter, ...s.filter } };
  } catch {
    return DEFAULTS;
  }
}

interface State {
  ready: boolean;
  fatal: string | null;
  settings: Settings;
  games: Game[];
  evals: Evals;
  /** zählt hoch, sobald neue Bewertungen sichtbar werden sollen */
  evalsV: number;
  cards: Map<string, Card>;
  courses: Map<string, Course>;
  /** alle Wissenspakete: ausgearbeitet, aus alpha 1.0 und selbst erzeugt, mit Ästen aus deinen Partien */
  packs: Map<string, Pack>;
  progress: Progress;
  importing: ImportProgress | null;
  importError: string | null;
  lastImport: { added: number; skipped: number; missing: number } | null;
  analysing: { done: number; total: number; phase: 1 | 2 } | null;
  engineError: string | null;
  init: () => Promise<void>;
  set: (p: Partial<Settings>) => void;
  runImport: (user: string) => Promise<void>;
  runAnalysis: () => Promise<void>;
  stopAnalysis: () => void;
  saveCards: (c: Card[]) => Promise<void>;
  saveCourse: (c: Course) => Promise<void>;
  removeCourse: (id: string) => Promise<void>;
  wipe: () => Promise<void>;
  setRepertoire: (ids: string[]) => void;
  /** Eröffnungen für die Tagesrunde aus- (true) oder einschalten (false) */
  setPaused: (ids: string[], on: boolean) => void;
  savePack: (p: Pack) => Promise<void>;
  saveProgress: (p: Partial<Progress>) => Promise<void>;
  addBranch: (packId: string, line: PackLine) => Promise<void>;
  runEcho: () => Promise<number>;
  /** Echo-Einträge als gesehen merken, damit „Neu“ beim nächsten Besuch verschwindet */
  readEcho: (ids: string[]) => Promise<void>;
  /** Ergebnis eines Rätsels; nur der erste Versuch ändert den Rätselwert */
  savePuzzle: (id: string, rating: number, solved: boolean) => Promise<void>;
  /** Stellungen, in denen du vom Repertoire abgewichen bist: sofort fällig, bekannte Karten fallen zurück */
  markMissed: (pack: Pack, misses: Miss[]) => Promise<void>;
  /** geübte Züge außerhalb der Karten (Sparring, Fallen) für die Serie zählen */
  logActivity: (n: number) => Promise<void>;
}

/** Abweichung vom Repertoire: Stellung, Züge bis dahin und der richtige Zug */
export interface Miss {
  epd: string;
  line: string[];
  uci: string;
  san: string;
}

let basePacks = new Map<string, Pack>();
/** ersetzte Grundkurse → ausgearbeitetes Paket (für alte Lesezeichen) */
let replacedPacks = new Map<string, string>();
export const replacedPack = (id: string): string | undefined => replacedPacks.get(id);
/** Der Kurs zu einer deutschen Erklärung: ausgearbeitet, sonst der Grundkurs */
export const guidePackId = (guide: string): string => replacedPacks.get(`basis-${guide}`) ?? `basis-${guide}`;
const merge = (extra: Progress['extra']) => new Map([...basePacks].map(([k, p]) => [k, withExtra(p, extra[k])]));

export const pool = new EnginePool(readSettings().workers);
let run = 0;
/** Gesetzt, solange eine Analyse läuft: Nach einem Schließen mittendrin geht sie beim nächsten Öffnen weiter. */
const RESUME = `${KEY}.resume`;
/** Zeitpunkt des letzten erfolgreichen Imports; die Startseite holt danach regelmäßig neue Partien */
export const LAST_IMPORT = `${KEY}.lastImport`;

export const useStore = create<State>((set, get) => ({
  ready: false,
  fatal: null,
  settings: readSettings(),
  games: [],
  evals: new Map(),
  evalsV: 0,
  cards: new Map(),
  courses: new Map(),
  packs: new Map(),
  progress: PROGRESS,
  importing: null,
  importError: null,
  lastImport: null,
  analysing: null,
  engineError: null,

  async init() {
    try {
      await loadOpenings();
      const d = await db();
      const [evals, cards, courses, games, curated, own, ...meta] = await Promise.all([
        d.getAll('evals'),
        d.getAll('cards'),
        d.getAll('courses'),
        get().settings.user ? loadGames(get().settings.user) : Promise.resolve([]),
        loadPacks(),
        d.getAll('packs'),
        ...(Object.keys(PROGRESS) as (keyof Progress)[]).map((k) => getMeta(k, PROGRESS[k])),
      ]);
      const progress = Object.fromEntries(Object.keys(PROGRESS).map((k, i) => [k, meta[i]])) as unknown as Progress;
      // Kurse aus alpha 1.0 nur, wenn es die Eröffnung nicht schon ausgearbeitet gibt
      const { basis, replaced } = supersede(curated, GUIDES.map(guidePack));
      replacedPacks = replaced;
      basePacks = new Map([...curated, ...basis, ...own].map((p) => [p.id, p]));
      // Wer einen ersetzten Grundkurs im Repertoire hat, bekommt das ausgearbeitete Paket; eigene Äste ziehen mit um
      const rep = get().settings.repertoire;
      const moved = migrateIds(rep, replaced);
      if (moved.join() !== rep.join()) get().set({ repertoire: moved, paused: migrateIds(get().settings.paused, replaced) });
      const gone = Object.keys(progress.extra).filter((k) => replaced.has(k));
      if (gone.length) {
        const extra = { ...progress.extra };
        for (const k of gone) {
          const to = replaced.get(k)!;
          const target = [...(basePacks.get(to)?.lines ?? []), ...(extra[to] ?? [])];
          extra[to] = [...(extra[to] ?? []), ...moveBranches(extra[k], target)];
          delete extra[k];
        }
        progress.extra = extra;
        await setMeta('extra', extra);
      }
      set({
        evals: new Map(evals.map((e) => [e.epd, e])),
        cards: new Map(cards.map((c) => [c.id, c])),
        courses: new Map(courses.map((c) => [c.id, c])),
        packs: merge(progress.extra),
        progress,
        games,
        ready: true,
        evalsV: 1,
      });
      if (games.length && localStorage.getItem(RESUME)) void get().runAnalysis();
    } catch (e) {
      set({ fatal: `Der lokale Speicher lässt sich nicht öffnen: ${(e as Error).message}` });
    }
  },

  set(p) {
    const settings = { ...get().settings, ...p };
    localStorage.setItem(KEY, JSON.stringify(settings));
    pool.resize(settings.workers);
    set({ settings });
  },

  async runImport(user) {
    if (get().importing) return;
    get().stopAnalysis();
    set({ importing: { done: 0, total: 0, games: 0 }, importError: null, lastImport: null });
    try {
      const name = user.trim();
      const res = await importGames(name, (p) => set({ importing: p }));
      get().set({ user: name });
      localStorage.setItem(LAST_IMPORT, String(Date.now()));
      set({ games: await loadGames(name), importing: null, lastImport: res });
      await get().runEcho();
      void get().runAnalysis();
    } catch (e) {
      // Schon geladene Monate bleiben erhalten; der nächste Versuch macht dort weiter
      set({ importing: null, importError: (e as Error).message });
    }
  },

  async runAnalysis() {
    const id = ++run;
    localStorage.setItem(RESUME, '1');
    const { settings, evals } = get();
    const games = applyFilter(get().games, settings.filter);
    const colors = ['white', 'black'] as const;
    const trees = colors.map((c) => buildTree(games, c, settings.maxMove * 2));
    let lastShown = 0;

    const batch = async (epds: string[], depth: number, phase: 1 | 2) => {
      const todo = [...new Set(epds)].filter((e) => (evals.get(e)?.depth ?? 0) < depth);
      if (!todo.length) return;
      let done = 0;
      let next = 0;
      let buf: Eval[] = [];
      set({ analysing: { done: 0, total: todo.length, phase }, engineError: null });
      const worker = async () => {
        while (next < todo.length && run === id) {
          const ev = await pool.evaluate(todo[next++], depth);
          evals.set(ev.epd, { ...ev, depth: Math.max(ev.depth, depth) });
          buf.push(evals.get(ev.epd)!);
          done++;
          if (buf.length >= 40) await putMany('evals', buf.splice(0));
          if (run === id && performance.now() - lastShown > 1200) {
            lastShown = performance.now();
            set((s) => ({ analysing: { done, total: todo.length, phase }, evalsV: s.evalsV + 1 }));
          }
        }
      };
      await Promise.all(Array.from({ length: settings.workers }, worker));
      if (buf.length) await putMany('evals', buf);
      buf = [];
    };

    try {
      await batch(colors.flatMap((c, i) => positionsToEvaluate(trees[i], games, c)), settings.depth, 1);
      if (run !== id) return;
      // Zweiter Durchgang: alles, was nach Fehler aussieht, genauer nachrechnen
      const suspects = colors.flatMap((c, i) => toRecheck(trees[i], c, evals));
      await batch(suspects, settings.depth + 4, 2);
    } catch (e) {
      if (run === id) set({ engineError: (e as Error).message });
    }
    if (run === id) {
      localStorage.removeItem(RESUME);
      set((s) => ({ analysing: null, evalsV: s.evalsV + 1 }));
    }
  },

  stopAnalysis() {
    run++;
    localStorage.removeItem(RESUME);
    set((s) => ({ analysing: null, evalsV: s.evalsV + 1 }));
  },

  async saveCards(list) {
    const cards = new Map(get().cards);
    for (const c of list) cards.set(c.id, c);
    set({ cards });
    await putMany('cards', list);
    // Jede geübte Stellung zählt für die Serie
    const k = dayKey(Date.now());
    const activity = { ...get().progress.activity, [k]: (get().progress.activity[k] ?? 0) + list.length };
    await get().saveProgress({ activity });
  },

  async savePuzzle(id, rating, solved) {
    const { puz, puzElo, activity } = get().progress;
    const rec = puz[id];
    const tries = Object.keys(puz).length;
    const k = dayKey(Date.now());
    await get().saveProgress({
      puz: { ...puz, [id]: recordResult(rec, solved) },
      puzElo: rec ? puzElo : nextElo(puzElo, rating, solved, tries),
      activity: { ...activity, [k]: (activity[k] ?? 0) + 1 },
    });
  },

  async markMissed(pack, misses) {
    const cards = get().cards;
    const out = new Map<string, Card>();
    const now = Date.now();
    for (const m of misses) {
      const id = cardIdFor(cards, pack.side, m.epd, m.uci);
      // Eine Stellung, die in derselben Partie zweimal vorkommt, fällt nur einmal zurück
      if (out.has(id)) continue;
      const old = cardFor(cards, pack.side, m.epd, m.uci);
      out.set(id, old ? { ...review(old, false, now), due: now } : { id, color: pack.side, epd: m.epd, line: m.line, source: 'kurs', course: `pack|${pack.id}`, opening: pack.name, best: m.uci, bestSan: m.san, box: 0, due: now, reps: 0, lapses: 0, added: now });
    }
    if (!out.size) return;
    const all = new Map(get().cards);
    for (const c of out.values()) all.set(c.id, c);
    set({ cards: all });
    await putMany('cards', [...out.values()]);
  },

  async logActivity(n) {
    if (n <= 0) return;
    const k = dayKey(Date.now());
    const activity = get().progress.activity;
    await get().saveProgress({ activity: { ...activity, [k]: (activity[k] ?? 0) + n } });
  },

  setRepertoire(ids) {
    // Wer eine Eröffnung herausnimmt und später wieder wählt, fängt ohne Pause an
    get().set({ repertoire: [...new Set(ids)], paused: get().settings.paused.filter((id) => ids.includes(id)) });
  },

  setPaused(ids, on) {
    const rest = get().settings.paused.filter((id) => !ids.includes(id));
    get().set({ paused: on ? [...rest, ...ids] : rest });
  },

  async savePack(p) {
    basePacks.set(p.id, p);
    set({ packs: merge(get().progress.extra) });
    await (await db()).put('packs', p);
  },

  async saveProgress(p) {
    const progress = { ...get().progress, ...p };
    set({ progress, ...(p.extra && { packs: merge(progress.extra) }) });
    for (const [k, v] of Object.entries(p)) await setMeta(k, v);
  },

  async addBranch(packId, line) {
    const pack = get().packs.get(packId);
    if (!pack) return;
    // Elternast: die Variante mit dem längsten gemeinsamen Anfang
    const all = [...pack.lines, line];
    const p = inferParents(all).at(-1);
    const extra = { ...get().progress.extra, [packId]: [...(get().progress.extra[packId] ?? []), { ...line, parent: p === null || p === undefined ? null : all[p].id }] };
    await get().saveProgress({ extra });
  },

  /** Wertet neue Partien gegen das Repertoire aus; Abweichungen kommen gleich in die Wiederholung. */
  async runEcho() {
    const { games, settings, packs, progress } = get();
    const mine = settings.repertoire.map((id) => packs.get(id)).filter((p): p is Pack => !!p);
    const from = Math.max(progress.echoSeen, Date.now() - ECHO_DAYS * 86400e3);
    const fresh = games.filter((g) => g.t > from).sort((a, b) => b.t - a.t);
    const known = new Set(progress.echo.map((e) => e.id));
    const items: EchoItem[] = [];
    const missed = new Map<Pack, Miss[]>();
    for (const g of fresh)
      for (const p of mine) {
        const e = echoGame(p, g);
        if (!e || known.has(e.id)) continue;
        items.push(e);
        if (e.kind === 'abgewichen' && e.expectedUci) missed.set(p, [...(missed.get(p) ?? []), { epd: e.epd, line: e.line, uci: e.expectedUci, san: e.expected! }]);
      }
    const newest = games.reduce((m, g) => Math.max(m, g.t), progress.echoSeen);
    const echo = [...items, ...progress.echo].sort((a, b) => b.t - a.t).slice(0, ECHO_MAX);
    for (const [p, list] of missed) await get().markMissed(p, list);
    await get().saveProgress({ echo, echoSeen: newest });
    return items.length;
  },

  async readEcho(ids) {
    const seen = new Set(ids);
    const { echo } = get().progress;
    if (echo.some((e) => !e.read && seen.has(e.id))) await get().saveProgress({ echo: echo.map((e) => (seen.has(e.id) ? { ...e, read: true } : e)) });
  },

  async saveCourse(c) {
    set({ courses: new Map(get().courses).set(c.id, c) });
    await (await db()).put('courses', c);
  },

  async removeCourse(id) {
    const courses = new Map(get().courses);
    courses.delete(id);
    const gone = [...get().cards.values()].filter((c) => c.source === 'kurs' && c.course === id);
    const cards = new Map(get().cards);
    const d = await db();
    for (const c of gone) {
      cards.delete(c.id);
      await d.delete('cards', c.id);
    }
    await d.delete('courses', id);
    set({ courses, cards });
  },

  async wipe() {
    get().stopAnalysis();
    const d = await db();
    for (const s of ['games', 'months', 'evals', 'cards', 'courses', 'cache', 'packs', 'meta'] as const) await d.clear(s);
    get().set({ user: '', repertoire: [], paused: [] });
    localStorage.removeItem(LAST_IMPORT);
    basePacks = new Map([...basePacks].filter(([, p]) => p.origin !== 'automatisch'));
    set({ games: [], evals: new Map(), cards: new Map(), courses: new Map(), packs: merge({}), progress: PROGRESS, lastImport: null, evalsV: 0 });
  },
}));

const evaluating = new Map<string, Promise<Eval>>();

/** Bewertung aus dem Speicher oder frisch von Stockfish, mit Vorrang vor der Hintergrundanalyse. */
export async function getEval(epd: string, depth = 16): Promise<Eval> {
  const { evals } = useStore.getState();
  const hit = evals.get(epd);
  if (hit && hit.depth >= depth) return hit;
  // Läuft dieselbe Berechnung schon, auf sie warten statt doppelt zu rechnen
  const key = `${depth}|${epd}`;
  let p = evaluating.get(key);
  if (!p) {
    p = pool
      .evaluate(epd, depth, 10)
      .then((ev) => {
        const row = { ...ev, depth: Math.max(ev.depth, depth) };
        evals.set(epd, row);
        void putMany('evals', [row]);
        return row;
      })
      .finally(() => evaluating.delete(key));
    evaluating.set(key, p);
  }
  return p;
}

export const LINES = 5;
export const LINES_DEPTH = 16;
const lines = new Map<string, Line[]>();
const pending = new Map<string, Promise<Line[]>>();
/** Schon berechnete Zugliste, ohne zu rechnen */
export const knownLines = (epd: string): Line[] | undefined => lines.get(epd);

/** Die besten Züge einer Stellung; einmal berechnet, bleiben sie gespeichert. */
export function getLines(epd: string): Promise<Line[]> {
  const hit = lines.get(epd);
  if (hit) return Promise.resolve(hit);
  let p = pending.get(epd);
  if (!p) {
    p = cached(`z|${LINES_DEPTH}|${epd}`, 3650, () => pool.best(epd, LINES_DEPTH, LINES, 10))
      .then((l) => (lines.set(epd, l), l))
      .finally(() => pending.delete(epd));
    pending.set(epd, p);
  }
  return p;
}

// Für Oberflächentests: im Entwicklungsserver ist der laufende Speicher von außen erreichbar
if (import.meta.env.DEV) Object.assign(globalThis, { __store: useStore });
