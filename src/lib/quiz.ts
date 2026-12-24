// Varianten-Quiz: Stellung erkennen und den Plan dazu wissen. Die Fragen entstehen aus den Varianten eines
// Pakets, deshalb gibt es das Quiz für jede Eröffnung ohne eigene Inhalte.
import { START, walk } from './chess';
import type { Pack, PackLine } from './pack';
import { misfits } from './planfit';

export type QuizKind = 'name' | 'plan';

export interface QuizOption {
  text: string;
  ok: boolean;
  /** Variante, zu der diese Antwort gehört */
  line: string;
}

export interface QuizQuestion {
  kind: QuizKind;
  line: PackLine;
  /** Züge bis zur gezeigten Stellung */
  sans: string[];
  prompt: string;
  options: QuizOption[];
}

/** Gleichverteilt mischen mit gegebener Zufallsquelle */
function shuffle<T>(xs: T[], rand: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Zugumstellungen haben keinen eigenen Plan, sondern einen Verweis: weder Frage noch falsche Antwort */
const planOf = (l: PackLine) => (l.plan.startsWith('Zugumstellung:') ? '' : l.plan);

const norm = (t: string) => t.trim().toLowerCase();

/**
 * Antwortmöglichkeiten: die richtige und bis zu drei andere mit verschiedenem Text.
 * fits sortiert falsche Antworten aus, die man schon an einem unmöglichen Zug erkennt.
 */
function options(line: PackLine, pool: PackLine[], text: (l: PackLine) => string, rand: () => number, fits: (t: string) => boolean = () => true): QuizOption[] | null {
  const right = text(line).trim();
  if (!right) return null;
  const seen = new Set([norm(right)]);
  const wrong: QuizOption[] = [];
  // Geschwister und nahe Verwandte zuerst: Sie sehen ähnlich aus und machen die Frage lehrreich
  const near = (l: PackLine) => (l.parent === line.parent ? 0 : l.parent === line.id || line.parent === l.id ? 1 : 2);
  const others = shuffle(pool.filter((l) => l.id !== line.id), rand).sort((a, b) => near(a) - near(b));
  for (const l of others) {
    const t = text(l).trim();
    if (!t || seen.has(norm(t))) continue;
    seen.add(norm(t));
    if (!fits(t)) continue;
    wrong.push({ text: t, ok: false, line: l.id });
    if (wrong.length === 3) break;
  }
  if (wrong.length < 2) return null;
  return shuffle([{ text: right, ok: true, line: line.id }, ...wrong], rand);
}

/** Alle Fragen, die ein Paket hergibt */
export function quizQuestions(pack: Pack, rand: () => number = Math.random): QuizQuestion[] {
  const lines = pack.lines.filter((l) => l.sans.length > pack.start.length);
  const out: QuizQuestion[] = [];
  for (const line of lines) {
    const name = options(line, lines, (l) => l.name, rand);
    if (name) out.push({ kind: 'name', line, sans: line.sans, prompt: 'Welche Variante ist das?', options: name });
    // Falsche Pläne nur, wenn jeder Zug darin in der gezeigten Stellung möglich ist. Sonst verrät ein Zug wie
    // `...Bxd3` ohne Läufer, der nach d3 kommt, die falsche Antwort, und die Frage prüft kein Verständnis.
    const epd = walk(line.sans).at(-1)?.epd ?? START;
    const plan = options(line, lines, planOf, rand, (t) => misfits(t, epd, pack.side).length === 0);
    if (plan) out.push({ kind: 'plan', line, sans: line.sans, prompt: 'Wie geht es hier weiter?', options: plan });
  }
  return out;
}

/**
 * Eine Runde: n Fragen, jede Variante höchstens einmal, wichtige Varianten (Priorität 1) bevorzugt.
 * known: IDs der Varianten, die du schon lernst; die kommen zuerst dran, damit das Quiz festigt, was du übst.
 */
export function quizRound(pack: Pack, n = 6, known: Set<string> = new Set(), rand: () => number = Math.random): QuizQuestion[] {
  const all = shuffle(quizQuestions(pack, rand), rand);
  const rank = (q: QuizQuestion) => (known.has(q.line.id) ? 0 : 2) + (q.line.priority === 1 ? 0 : 1);
  const sorted = all.sort((a, b) => rank(a) - rank(b));
  const used = new Set<string>();
  const out: QuizQuestion[] = [];
  for (const q of sorted) {
    if (used.has(q.line.id)) continue;
    used.add(q.line.id);
    out.push(q);
    if (out.length === n) break;
  }
  return shuffle(out, rand);
}
