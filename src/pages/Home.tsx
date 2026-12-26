import './repertoire.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { moveLabel } from '../lib/chess';
import { ECHO_DAYS, answerTo, counts } from '../lib/echo';
import { STAGE_NAME } from '../lib/growth';
import type { Pack } from '../lib/pack';
import { DAY_GOAL, SLOT_NAME, dayKey, dailyPlan, packSummary, slotOf, streakOf, treeModel, type EchoItem } from '../lib/repertoire';
import { LAST_IMPORT, useStore } from '../lib/store';
import type { Game, TimeClass } from '../lib/types';
import { Prose, TC, num } from '../ui/bits';
import { EchoOptions } from '../ui/EchoOptions';
import { GrowthTree } from '../ui/GrowthTree';
import { useGrowth } from '../ui/growth';
import { MedalCounts } from '../ui/medal';
import { Help } from '../ui/Help';
import { InstallHint } from '../ui/InstallHint';
import { ModeHelp } from '../ui/ModeInfo';
import { go, href } from '../ui/router';

export function usePacks(): Pack[] {
  const packs = useStore((s) => s.packs);
  const ids = useStore((s) => s.settings.repertoire);
  return useMemo(() => ids.map((id) => packs.get(id)).filter((p): p is Pack => !!p), [ids, packs]);
}

/** Dein Repertoire, geteilt in Eröffnungen für die Tagesrunde und solche, die gerade Pause haben */
export function useRound(): { active: Pack[]; paused: Pack[] } {
  const packs = usePacks();
  const off = useStore((s) => s.settings.paused);
  return useMemo(() => ({ active: packs.filter((p) => !off.includes(p.id)), paused: packs.filter((p) => off.includes(p.id)) }), [packs, off]);
}

export function StreakBadge() {
  const activity = useStore((s) => s.progress.activity);
  const s = streakOf(activity);
  const label = s.days === 1 ? '1 Tag in Folge' : `${s.days} Tage in Folge`;
  return (
    <div className={`streak${s.frozen.length ? ' frozen' : ''}${s.days ? '' : ' cold'}`} title={s.frozen.length ? `Frostschutz hat ${s.frozen.length === 1 ? 'einen Tag' : `${s.frozen.length} Tage`} gerettet` : undefined}>
      <span className="flame" aria-hidden="true" />
      <span>
        {s.days ? (
          <span aria-label={label}>
            <b>{s.days}</b> {s.days === 1 ? 'Tag' : 'Tage'} in Folge
          </span>
        ) : (
          <span>Starte deine Serie</span>
        )}
        <span className="small muted">
          {s.todayDone ? 'Heute geschafft' : `Heute ${Math.min(s.today, DAY_GOAL)} von ${DAY_GOAL} Stellungen`}
          {s.freezes > 0 && `, ${s.freezes}× Frostschutz`}
        </span>
      </span>
    </div>
  );
}

function DailyCard() {
  const cards = useStore((s) => s.cards);
  const setPaused = useStore((s) => s.setPaused);
  const { active, paused } = useRound();
  if (!active.length)
    return (
      <section className="daily">
        <div>
          <h2>Tagesrunde</h2>
          <p>Alle deine Eröffnungen haben gerade Pause. Schalte unten mindestens eine für die Tagesrunde ein.</p>
        </div>
        <button className="primary big" onClick={() => setPaused(paused.map((p) => p.id), false)}>
          Alle einschalten
        </button>
      </section>
    );
  const plan = dailyPlan(active, cards, undefined, paused);
  const due = plan.due.length;
  const fresh = plan.fresh?.line;
  const minutes = Math.max(3, Math.round(due * 0.4 + (fresh ? 4 : 0)));
  return (
    <section className="daily">
      <div>
        <div className="with-help">
          <h2>Tagesrunde</h2>
          <ModeHelp id="tagesrunde" />
        </div>
        <p>
          {due ? `${num(due)} ${due === 1 ? 'Stellung wartet' : 'Stellungen warten'} auf Wiederholung` : 'Keine Wiederholung fällig'}
          {fresh && (
            <>
              , dazu eine neue Variante: <Prose text={fresh.name} />
            </>
          )}
          . Etwa {minutes} Minuten.
        </p>
        {paused.length > 0 && <p className="small muted">Im Fokus: {active.map((p) => p.name).join(', ')}. {paused.length === 1 ? 'Eine Eröffnung hat' : `${paused.length} Eröffnungen haben`} Pause.</p>}
      </div>
      <a className="button primary big" href={href('tagesrunde')}>
        {due || fresh ? 'Tagesrunde starten' : 'Freies Üben'}
      </a>
    </section>
  );
}

/** Aufstiegsmeldung; verschwindet nach sechs Sekunden von selbst */
export function Toast({ text }: { text: string }) {
  const [open, setOpen] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setOpen(false), 6000);
    return () => clearTimeout(t);
  }, []);
  if (!open) return null;
  return (
    <p className="celebrate toast" role="status">
      {text}{' '}
      <button className="ghost" onClick={() => setOpen(false)}>
        Schließen
      </button>
    </p>
  );
}

function PackCard({ p }: { p: Pack }) {
  const { model, events, done } = useGrowth(p);
  const paused = useStore((s) => s.settings.paused.includes(p.id));
  const setPaused = useStore((s) => s.setPaused);
  if (!model) return null;
  const sum = packSummary(model);
  const grown = model.branches.filter((b) => b.stage !== 'knospe').length;
  const up = events.filter((e) => e.kind === 'stufe' || e.kind === 'spross');
  const nameOf = (id: string) => model?.branches.find((b) => b.id === id)?.name ?? '';
  return (
    <article className={`pack-card${paused ? ' paused' : ''}`}>
      <div className="cover">
        <GrowthTree model={model} events={events} onEventsPlayed={done} size="small" onSelect={() => go('repertoire', p.id)} />
      </div>
      <div className="body">
        <div className="card-tags">
          <span className={`side ${p.side}`}>{SLOT_NAME[slotOf(p)]}</span>
          {paused && <span className="badge pause">Pause</span>}
        </div>
        <h3>
          <a href={href('repertoire', p.id)}>{p.name}</a>
        </h3>
        <p className="small muted">
          {grown} von {sum.total} Ästen gewachsen
          {sum.due > 0 && <>, {sum.due} brauchen Wasser</>}
        </p>
        <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={sum.total} aria-valuenow={grown} aria-label={`${grown} von ${sum.total} Varianten begonnen`}>
          <span style={{ width: `${(100 * grown) / Math.max(1, sum.total)}%` }} />
        </div>
        <MedalCounts c={sum} />
        <button type="button" className="switch" role="switch" aria-checked={!paused} aria-label={`${p.name} in der Tagesrunde`} onClick={() => setPaused([p.id], !paused)}>
          In der Tagesrunde
        </button>
        {up.length > 0 && <Toast text={up.length === 1 ? (up[0].kind === 'spross' ? `Neuer Ast: ${nameOf(up[0].branch)}` : `${nameOf(up[0].branch)} ist jetzt ${STAGE_NAME[up[0].to!]}!`) : `${up.length} Äste sind gewachsen!`} />}
      </div>
    </article>
  );
}

/** Die drei Ergebnisse des Partie-Echos: Schild, Farbe und was sie bedeuten */
const ECHO: Record<EchoItem['kind'], { name: string; tag: string; tone: string; text: string }> = {
  gehalten: { name: 'Im Repertoire', tag: 'ok', tone: 'good', text: 'Jeder deiner Züge war der aus deinem Repertoire, bis die Variante zu Ende war. Nichts zu tun.' },
  abgewichen: { name: 'Du bist abgewichen', tag: 'inaccuracy', tone: 'warn', text: 'Du hast anders gezogen, als dein Repertoire es vorsieht. Die App legt die Stellung in deine nächste Tagesrunde.' },
  neuland: { name: 'Neuer Gegnerzug', tag: 'fresh', tone: 'new', text: 'Dein Gegner hat etwas gespielt, wofür dein Repertoire noch keine Antwort hat. „Neuen Ast anlegen“ sucht mit Stockfish eine Antwort und nimmt sie als neue Variante in deinen Baum auf. Mit dem Schalter macht die App das von selbst.' },
};

function EchoHelp() {
  return (
    <Help about="Partie-Echo">
      <b className="help-title">Partie-Echo</b>
      <p>
        Hast du in deinen echten Partien gespielt, was du hier lernst? Das Echo geht deine neuen chess.com-Partien Zug für Zug durch und vergleicht sie mit deinem Repertoire. Beim <b>ersten Unterschied</b> hält es an. Es gibt drei Ergebnisse:
      </p>
      {(['gehalten', 'abgewichen', 'neuland'] as const).map((k) => (
        <p key={k}>
          <span className={`tag ${ECHO[k].tag}`}>{ECHO[k].name}</span> {ECHO[k].text}
        </p>
      ))}
      <p className="muted">Gezählt werden nur Partien, die mit einer deiner Eröffnungen beginnen, höchstens drei Wochen alt sind und eine der gewählten Bedenkzeiten haben. Ob du gewonnen hast, spielt keine Rolle. Einen Ast, den du nicht möchtest, entfernst du auf der Seite der Eröffnung.</p>
    </Help>
  );
}

/** answer: dein Repertoirezug auf den neuen Gegnerzug, sobald es ihn gibt */
function echoText(e: EchoItem, paused: boolean, answer?: string): string {
  const opp = e.oppName || 'deinen Gegner';
  if (e.kind === 'gehalten') return `Gegen ${opp} bist du bis ${moveLabel(e.san, e.ply)} im Repertoire geblieben.`;
  if (e.kind === 'abgewichen') return `Gegen ${opp} hast du ${moveLabel(e.san, e.ply)} gespielt, dein Repertoire sagt ${moveLabel(e.expected ?? '', e.ply)}. ${paused ? 'Die Eröffnung hat gerade Pause: Die Stellung kommt dran, sobald du sie wieder einschaltest.' : 'Die Stellung kommt in deine nächste Tagesrunde.'}`;
  if (answer) return `${opp} hat ${moveLabel(e.san, e.ply)} gespielt. Das war neu. Dein Repertoire antwortet jetzt mit ${moveLabel(answer, e.ply + 1)}.`;
  return `${opp} hat ${moveLabel(e.san, e.ply)} gespielt. Das kennt dein Repertoire noch nicht.`;
}

function EchoRow({ e, pack, fresh }: { e: EchoItem; pack?: Pack; fresh: boolean }) {
  const growBranch = useStore((s) => s.growBranch);
  const paused = useStore((s) => s.settings.paused.includes(e.pack));
  const [state, setState] = useState<'idle' | 'busy' | 'fail'>('idle');
  const answer = useMemo(() => (e.kind === 'neuland' && pack ? answerTo(pack, e) : undefined), [e, pack]);
  const done = !!answer;
  const grow = async () => {
    setState('busy');
    setState((await growBranch(e)) ? 'idle' : 'fail');
  };
  const kind = ECHO[e.kind];
  return (
    <li className={`echo-item ${kind.tone}`}>
      <div>
        <span className="small muted">
          <span className={`tag ${kind.tag}`}>{kind.name}</span> {fresh && <span className="tag new">Neu</span>} {pack?.name} · {new Date(e.t).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })} · {e.tc && `${TC[e.tc]} · `}{e.score === 1 ? 'gewonnen' : e.score === 0 ? 'verloren' : 'remis'}
        </span>
        <p>{echoText(e, paused, answer)}</p>
      </div>
      <div className="row">
        {e.kind === 'neuland' && pack && (
          <button className={done ? 'ghost' : 'primary'} disabled={state === 'busy' || done} onClick={() => void grow()}>
            {state === 'busy' ? 'Ast wächst …' : done ? 'Neuer Ast angelegt' : state === 'fail' ? 'Nochmal versuchen' : 'Neuen Ast anlegen'}
          </button>
        )}
        <a className="button ghost" href={href('baum', pack?.side ?? 'white', e.line.length ? e.line.join('_') : 'start')}>
          Im Zugbaum
        </a>
        <a className="button ghost" href={e.url} target="_blank" rel="noreferrer">
          Partie
        </a>
      </div>
    </li>
  );
}

/** Warum nichts im Echo steht */
function echoEmpty(user: string, tcs: TimeClass[], games: Game[]): string {
  if (!user) return 'Verbinde deinen chess.com-Namen, dann zeigt dir die App nach jeder Partie, wo du dein Repertoire verlassen hast.';
  if (!tcs.length) return 'Du hast keine Bedenkzeit ausgewählt. Wähle oben aus, welche Partien zählen sollen.';
  const since = Date.now() - ECHO_DAYS * 86400e3;
  const recent = [...new Set(games.filter((g) => g.t > since).map((g) => g.tc))];
  if (recent.length && !recent.some((tc) => tcs.includes(tc))) return `Deine Partien der letzten drei Wochen zählen hier gerade nicht: ${recent.map((tc) => TC[tc]).join(' und ')}. Wähle es oben aus, wenn du sie im Echo sehen möchtest.`;
  return 'Hier erscheint, wie deine neuen Partien zu deinem Repertoire gepasst haben: wo du gut warst, wo du abgewichen bist und welche Züge neu waren.';
}

function Echo({ packs }: { packs: Pack[] }) {
  const echo = useStore((s) => s.progress.echo);
  const user = useStore((s) => s.settings.user);
  const importing = useStore((s) => s.importing);
  const importError = useStore((s) => s.importError);
  const runImport = useStore((s) => s.runImport);
  const all = useStore((s) => s.packs);
  const tcs = useStore((s) => s.settings.echoTcs);
  const games = useStore((s) => s.games);
  const mine = new Set(packs.map((p) => p.id));
  const list = echo.filter((e) => mine.has(e.pack) && counts(e, tcs)).slice(0, 8);
  const readEcho = useStore((s) => s.readEcho);
  const box = useRef<HTMLElement>(null);
  /** Was bei diesem Besuch neu war, bleibt so beschriftet, bis du die Seite verlässt */
  const fresh = useRef(new Set<string>());
  for (const e of list) if (!e.read) fresh.current.add(e.id);
  const unread = list.flatMap((e) => (e.read ? [] : [e.id])).join('\n');
  // Gesehen ist ein Eintrag erst, wenn das Echo im Bild war
  useEffect(() => {
    if (!unread || !box.current) return;
    const io = new IntersectionObserver((xs) => {
      if (xs.some((x) => x.isIntersecting)) void readEcho(unread.split('\n'));
    }, { rootMargin: '0px 0px -80px' });
    io.observe(box.current);
    return () => io.disconnect();
  }, [unread, readEcho]);
  return (
    <section className="echo" ref={box}>
      <div className="row between">
        <div className="with-help">
          <h2>Partie-Echo</h2>
          <EchoHelp />
        </div>
        {user ? (
          <button className="ghost" disabled={!!importing} onClick={() => void runImport(user)}>
            {importing ? `Lade Partien … ${importing.games ? num(importing.games) : ''}` : 'Neue Partien holen'}
          </button>
        ) : (
          <a className="button ghost" href={href('analyse')}>
            chess.com verbinden
          </a>
        )}
      </div>
      {user && <EchoOptions />}
      {importError && <p className="note bad">{importError}</p>}
      {list.length ? (
        <ul>
          {list.map((e) => (
            <EchoRow key={e.id} e={e} pack={all.get(e.pack)} fresh={fresh.current.has(e.id)} />
          ))}
        </ul>
      ) : (
        <p className="empty">{echoEmpty(user, tcs, games)}</p>
      )}
    </section>
  );
}

function Welcome() {
  return (
    <section className="hero welcome">
      <div className="welcome-text">
        <h1>Willkommen beim Eröffnungstrainer</h1>
        <p>Lerne deine Eröffnungen Zug für Zug. Mit jeder Variante, die du dir merkst, wächst dein Baum. Kurze tägliche Wiederholungen sorgen dafür, dass das Wissen bleibt.</p>
        <InstallHint />
        <div className="row">
          <a className="button primary big" href={href('start')}>
            Eröffnungen wählen
          </a>
          <a className="button ghost" href={href('analyse')}>
            Erst meine Partien analysieren
          </a>
        </div>
      </div>
      <ol className="welcome-steps" aria-label="So funktioniert es">
        <li>
          <strong>Eröffnungen wählen</strong>
          <span>So viele du möchtest, für Weiß und für Schwarz. Weißt du nicht, welche? Mit deinem chess.com-Namen schlägt dir die App welche vor.</span>
        </li>
        <li>
          <strong>Varianten lernen</strong>
          <span>Du spielst jede Variante Zug für Zug nach. Jede gelernte Variante lässt einen Ast wachsen.</span>
        </li>
        <li>
          <strong>Täglich gießen</strong>
          <span>Die Tagesrunde fragt Stellungen ab, kurz bevor du sie vergessen würdest. So werden Äste zu Bronze, Silber und Gold.</span>
        </li>
      </ol>
    </section>
  );
}

/** Neue Partien höchstens alle sechs Stunden von selbst holen */
const AUTO_CHECK = 6 * 3600e3;

const WEEKDAY = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

/** Was du schon gesammelt hast: Fallen, goldene Äste, Rätselwert, die letzten sieben Tage */
function Collection({ packs }: { packs: Pack[] }) {
  const cards = useStore((s) => s.cards);
  const progress = useStore((s) => s.progress);
  const traps = packs.reduce((n, p) => n + p.traps.length, 0);
  const got = packs.reduce((n, p) => n + p.traps.filter((t) => progress.traps.includes(`${p.id}|${t.id}`)).length, 0);
  const sums = packs.map((p) => packSummary(treeModel(p, cards)));
  const gold = sums.reduce((n, x) => n + x.gold, 0);
  const total = sums.reduce((n, x) => n + x.total, 0);
  const tried = Object.values(progress.puz);
  const solved = tried.filter((r) => r.box > 0).length;
  const days = Array.from({ length: 7 }, (_, i) => {
    const t = Date.now() - (6 - i) * 86400e3;
    const n = progress.activity[dayKey(t)] ?? 0;
    return { day: WEEKDAY[new Date(t).getDay()], n, done: n >= DAY_GOAL, today: i === 6 };
  });
  return (
    <section className="collection">
      <h2>Deine Sammlung</h2>
      <div className="stat-row">
        {traps > 0 && (
          <div className="stat accent">
            <b>
              {got}
              <small> von {traps}</small>
            </b>
            <span>Fallen gesammelt</span>
          </div>
        )}
        <div className="stat good">
          <b>
            {gold}
            <small> von {total}</small>
          </b>
          <span>Äste aus Gold</span>
        </div>
        {tried.length > 0 && (
          <div className="stat">
            <b>{Math.round(progress.puzElo)}</b>
            <span>
              Rätselwert, {num(solved)} Rätsel gelöst
            </span>
          </div>
        )}
        <div className="stat">
          <ol className="week" aria-label="Die letzten sieben Tage">
            {days.map((d) => (
              <li key={d.day + d.today} className={`day${d.done ? ' goal' : d.n ? ' part' : ''}${d.today ? ' now' : ''}`} title={d.n ? `${d.n} Übungen` : 'Nicht geübt'}>
                <span aria-hidden="true" />
                <span>
                  {d.day}
                  <span className="sr">{d.done ? ', Tagesziel geschafft' : d.n ? `, ${d.n} Übungen` : ', nicht geübt'}</span>
                </span>
              </li>
            ))}
          </ol>
          <span>Die letzten sieben Tage</span>
        </div>
      </div>
    </section>
  );
}

export function Home() {
  const packs = usePacks();
  const user = useStore((s) => s.settings.user);
  useEffect(() => {
    const st = useStore.getState();
    const last = Number(localStorage.getItem(LAST_IMPORT) ?? 0);
    if (user && packs.length && !st.importing && !st.analysing && Date.now() - last > AUTO_CHECK) void st.runImport(user);
    // nur beim Öffnen der Startseite
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!packs.length) return <Welcome />;
  const h = new Date().getHours();
  return (
    <>
      <header className="hero">
        <div>
          <h1>{h < 11 ? 'Guten Morgen' : h < 18 ? 'Schön, dass du da bist' : 'Guten Abend'}</h1>
          <p>Dein Repertoire wächst mit jeder Runde.</p>
        </div>
        <StreakBadge />
      </header>
      <InstallHint learned />
      <DailyCard />
      <section>
        <div className="row between">
          <h2>Dein Repertoire</h2>
          <a href={href('start')}>Eröffnungen ändern</a>
        </div>
        {packs.length > 1 && <p className="muted">Du willst dich auf eine oder zwei Eröffnungen konzentrieren? Schalte die anderen für die Tagesrunde aus. Ihr Lernstand bleibt erhalten.</p>}
        <div className="pack-grid">
          {packs.map((p) => (
            <PackCard key={p.id} p={p} />
          ))}
        </div>
      </section>
      <Collection packs={packs} />
      <Echo packs={packs} />
    </>
  );
}
