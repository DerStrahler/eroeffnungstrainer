import { after, posFrom, toFen, turnOf } from './chess';
import type { Eval, Line } from './types';

interface Job {
  epd: string;
  depth: number;
  prio: number;
  /** so viele verschiedene Züge soll Stockfish bewerten */
  lines: number;
  resolve: (e: Eval, lines: Line[]) => void;
  reject: (e: Error) => void;
}

class Runner {
  private w: Worker;
  private job: Job | null = null;
  /** letzter Stand je Rang (MultiPV) */
  private got: Partial<Eval>[] = [];
  ready: Promise<void>;
  constructor(private done: () => void, private onFail: (e: Error) => void) {
    this.w = new Worker('./engine/stockfish.js');
    let ok!: () => void;
    let fail!: (e: Error) => void;
    this.ready = new Promise((r, j) => ([ok, fail] = [r, j]));
    this.w.onmessage = (ev: MessageEvent) => {
      const line = String(ev.data);
      if (line === 'uciok') {
        this.w.postMessage('setoption name Hash value 16');
        this.w.postMessage('isready');
      } else if (line === 'readyok') ok();
      else if (line.startsWith('info') && line.includes(' pv ')) this.info(line);
      else if (line.startsWith('bestmove')) this.finish(line.split(' ')[1]);
    };
    this.w.onerror = (e) => {
      const err = new Error(`Stockfish konnte nicht laufen: ${e.message || 'unbekannter Fehler'}`);
      fail(err);
      this.job?.reject(err);
      this.job = null;
      this.onFail(err);
    };
    this.w.postMessage('uci');
  }
  get busy(): boolean {
    return this.job !== null;
  }
  private info(line: string): void {
    if (!this.job || /\b(upperbound|lowerbound)\b/.test(line)) return;
    const s = /score (cp|mate) (-?\d+)/.exec(line);
    const d = / depth (\d+)/.exec(line);
    if (!s || !d) return;
    const sign = turnOf(this.job.epd) === 'white' ? 1 : -1;
    const rank = +(/ multipv (\d+)/.exec(line)?.[1] ?? 1) - 1;
    const row: Partial<Eval> = { depth: +d[1], pv: line.split(' pv ')[1].trim().split(' ') };
    if (s[1] === 'cp') row.cp = +s[2] * sign;
    else row.mate = +s[2] * sign;
    this.got[rank] = row;
  }
  private finish(best: string): void {
    const j = this.job;
    if (!j) return;
    this.job = null;
    const ev: Eval = { epd: j.epd, pv: [], depth: j.depth, ...this.got[0] };
    // Rochaden auf die interne Schreibweise bringen (e1g1 -> e1h1)
    if (best && best !== '(none)') ev.best = after(j.epd, best)?.uci ?? best;
    if (ev.cp === undefined && ev.mate === undefined) {
      // Matt oder Patt auf dem Brett: Stockfish nennt dann keinen Zug
      if (posFrom(j.epd).isCheckmate()) ev.mate = turnOf(j.epd) === 'white' ? -1 : 1;
      else ev.cp = 0;
    }
    const lines = this.got.flatMap((g): Line[] => {
      const uci = g?.pv?.[0] && after(j.epd, g.pv[0])?.uci;
      return uci ? [{ uci, cp: g.cp, mate: g.mate, pv: g.pv! }] : [];
    });
    j.resolve(ev, lines);
    this.done();
  }
  run(j: Job): void {
    this.job = j;
    this.got = [];
    // Zwischenspeicher leeren: Sonst hinge die Bewertung davon ab, welche Stellung vorher dran war
    this.w.postMessage('ucinewgame');
    this.w.postMessage(`setoption name MultiPV value ${j.lines}`);
    this.w.postMessage(`position fen ${toFen(j.epd)}`);
    this.w.postMessage(`go depth ${j.depth}`);
  }
  stop(): void {
    this.w.terminate();
  }
}

/** Mehrere Stockfish-Instanzen mit gemeinsamer Warteschlange. */
export class EnginePool {
  private runners: Runner[] = [];
  private queue: Job[] = [];
  private failed: Error | null = null;
  constructor(private size: number) {}

  private ensure(): void {
    while (this.runners.length < this.size) {
      const r = new Runner(() => this.pump(), (e) => this.fail(e));
      this.runners.push(r);
      r.ready.then(() => this.pump(), () => undefined);
    }
  }
  private fail(e: Error): void {
    this.failed = e;
    for (const j of this.queue.splice(0)) j.reject(e);
  }
  private started = new Set<Runner>();
  private pump(): void {
    for (const r of this.runners) {
      if (!this.queue.length) return;
      if (r.busy) continue;
      if (!this.started.has(r)) {
        r.ready.then(() => {
          this.started.add(r);
          this.pump();
        }, () => undefined);
        continue;
      }
      r.run(this.queue.shift()!);
    }
  }
  evaluate(epd: string, depth: number, prio = 0): Promise<Eval> {
    return new Promise((resolve, reject) => this.add({ epd, depth, prio, lines: 1, resolve, reject }));
  }
  /** Die besten n Züge einer Stellung, bester zuerst. */
  best(epd: string, depth: number, n: number, prio = 0): Promise<Line[]> {
    return new Promise((resolve, reject) => this.add({ epd, depth, prio, lines: n, resolve: (_, l) => resolve(l), reject }));
  }
  private add(j: Job): void {
    if (this.failed) return j.reject(this.failed);
    this.ensure();
    const i = this.queue.findIndex((q) => q.prio < j.prio);
    if (i < 0) this.queue.push(j);
    else this.queue.splice(i, 0, j);
    this.pump();
  }
  resize(n: number): void {
    if (n === this.size) return;
    this.size = n;
    while (this.runners.length > n) {
      const i = this.runners.findIndex((r) => !r.busy);
      if (i < 0) break;
      const [r] = this.runners.splice(i, 1);
      this.started.delete(r);
      r.stop();
    }
  }
}
