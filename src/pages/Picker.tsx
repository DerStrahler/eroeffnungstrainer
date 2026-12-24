import { useMemo, useState } from 'react';
import { buildCourse, courseError } from '../lib/course';
import { allOpenings, de } from '../lib/openings';
import type { Pack } from '../lib/pack';
import { coursePack } from '../lib/repertoire';
import { getEval, getLines, useStore } from '../lib/store';
import { GROUPS, MAIN, advise, baseGames, fitText, groupOfFit, groupsOf, newcomers, tally, type Fit, type Group, type MainSlot } from '../lib/suggest';
import { buildTree } from '../lib/tree';
import type { Color, Opening } from '../lib/types';
import { AnalysisStatus, Progress, Seg, num } from '../ui/bits';
import { useData } from '../ui/data';
import { go, href } from '../ui/router';
import { ImportForm, MissingMonths } from './Overview';

const SIDE: Record<Color, { title: string; text: string; groups: Record<Group, { name: string; hint: string }> }> = {
  white: {
    title: 'Mit Weiß',
    text: 'Du machst den ersten Zug.',
    groups: {
      e4: { name: '1.e4', hint: 'Du beginnst mit dem Königsbauern: oft offene Stellungen, in denen es schnell zur Sache geht.' },
      d4: { name: '1.d4', hint: 'Du beginnst mit dem Damenbauern: oft ein ruhiger Aufbau mit langfristigen Plänen.' },
      andere: { name: 'Andere', hint: 'Du beginnst weder mit 1.e4 noch mit 1.d4.' },
    },
  },
  black: {
    title: 'Mit Schwarz',
    text: 'Dein Gegner macht den ersten Zug, du antwortest.',
    groups: {
      e4: { name: 'Gegen 1.e4', hint: 'Dein Gegner beginnt mit dem Königsbauern.' },
      d4: { name: 'Gegen 1.d4', hint: 'Dein Gegner beginnt mit dem Damenbauern.' },
      andere: { name: 'Gegen andere', hint: 'Dein Gegner beginnt weder mit 1.e4 noch mit 1.d4.' },
    },
  },
};
const ORIGIN: Record<Pack['origin'], string> = { kuratiert: 'ausgearbeitet', basis: 'Grundkurs', automatisch: 'selbst erstellt' };
const rank = (p: Pack) => (p.origin === 'kuratiert' ? 0 : p.origin === 'basis' ? 1 : 2);

/** Eröffnungen aus der Liste für diese Farbe; als Schwarzer braucht es mindestens deine erste Antwort */
const fits = (o: Opening, side: Color): boolean => o.sans.length >= (side === 'white' ? 1 : 2);

function PackOption({ p, on, toggle, played, fit }: { p: Pack; on: boolean; toggle: () => void; played?: number; fit?: Fit }) {
  const hint = fit && fitText(fit);
  return (
    <button type="button" className={`option-card${on ? ' selected' : ''}${fit ? ` fit ${fit.reason}` : ''}`} aria-pressed={on} onClick={toggle}>
      <b>{p.name}</b>
      <span className="tags">
        {hint && <span className="badge fit-tag">{hint.badge}</span>}
        <span className={`badge origin${p.origin === 'kuratiert' ? ' curated' : ''}`}>{ORIGIN[p.origin]}</span>
      </span>
      {hint && <span className="why">{hint.text}</span>}
      <span className="muted small">
        {p.lines.length} Varianten{p.traps.length ? `, ${p.traps.length} Fallen` : ''}
        {played && !fit?.n ? `, ${num(played)} deiner Partien` : ''}
      </span>
    </button>
  );
}

/** Aus einer Eröffnung der Liste ein Paket erzeugen */
function useMakePack(color: Color, onDone: (p: Pack) => void) {
  const save = useStore((s) => s.savePack);
  const games = useStore((s) => s.games);
  const [busy, setBusy] = useState<{ v: number; max: number } | null>(null);
  const [failed, setFailed] = useState<{ o: Opening; text: string } | null>(null);
  const make = async (o: Opening) => {
    setFailed(null);
    setBusy({ v: 0, max: 1 });
    try {
      const own = buildTree(games.filter((g) => g.color === color), color, 30);
      const course = await buildCourse(o, color, de(o.name), { own, bestMove: async (e) => (await getEval(e, 16)).best, lines: getLines, onProgress: (v, max) => setBusy({ v, max }) });
      const pack = coursePack(course, o.name);
      await save(pack);
      onDone(pack);
    } catch (e) {
      setFailed({ o, text: courseError(e) });
    } finally {
      setBusy(null);
    }
  };
  return { busy, failed, make, forget: () => setFailed(null) };
}

/** Suche über alle Eröffnungen dieser Farbe: zuerst fertige Kurse, dann alles, woraus die App einen Kurs bauen kann */
function OtherOpening({ side, packs, onDone }: { side: Color; packs: Pack[]; onDone: (p: Pack) => void }) {
  const [q, setQ] = useState('');
  const done = (p: Pack) => {
    setQ('');
    onDone(p);
  };
  const { busy, failed, make, forget } = useMakePack(side, done);
  const hits = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (t.length < 2) return { ready: [], list: [] };
    const has = (...xs: string[]) => xs.some((x) => x.toLowerCase().includes(t));
    // Selbst erstellte Kurse stehen nicht hier: Über die Liste lassen sie sich neu zusammenstellen
    const mine = packs.filter((p) => p.origin !== 'automatisch');
    const ready = mine.filter((p) => has(p.name, p.nameEn)).slice(0, 5);
    const names = new Set(mine.map((p) => p.nameEn));
    const list = allOpenings()
      .filter((o) => fits(o, side) && !names.has(o.name) && (has(o.name, de(o.name)) || o.eco.toLowerCase() === t))
      .slice(0, 8 - ready.length);
    return { ready, list };
  }, [q, side, packs]);
  return (
    <div className="other">
      <label>
        Andere Eröffnung suchen
        <input type="search" value={q} onChange={(e) => (setQ(e.target.value), forget())} placeholder={side === 'white' ? 'z. B. Italienisch, Bird, A02' : 'z. B. Sizilianisch, Aljechin, B12'} disabled={!!busy} />
      </label>
      {busy ? (
        <Progress value={busy.v} max={busy.max} label="Varianten werden zusammengestellt …" />
      ) : (
        hits.ready.length + hits.list.length > 0 && (
          <ul className="hits">
            {hits.ready.map((p) => (
              <li key={p.id}>
                <button type="button" className="ghost" onClick={() => done(p)}>
                  {p.name} <span className="muted small">{ORIGIN[p.origin]}</span>
                </button>
              </li>
            ))}
            {hits.list.map((o) => (
              <li key={o.epd}>
                <button type="button" className="ghost" onClick={() => void make(o)}>
                  {de(o.name)} <span className="muted small">{o.eco}</span>
                </button>
              </li>
            ))}
          </ul>
        )
      )}
      {failed && (
        <div className="note bad" role="alert">
          <b>{de(failed.o.name)}:</b> {failed.text}
          <br />
          <button type="button" onClick={() => void make(failed.o)}>
            Nochmal versuchen
          </button>
        </div>
      )}
    </div>
  );
}

/** Du spielst etwas, wofür es noch keinen Kurs gibt: Die App stellt einen zusammen */
function OwnOption({ fit, onDone }: { fit: Fit; onDone: (p: Pack) => void }) {
  const { busy, failed, make } = useMakePack(fit.slot === 'white' ? 'white' : 'black', onDone);
  const hint = fitText(fit);
  const o = fit.opening!;
  return (
    <div className={`option-card fit own ${fit.reason}`}>
      <b>{de(o.name)}</b>
      <span className="tags">
        <span className="badge fit-tag">{hint.badge}</span>
      </span>
      <span className="why">{hint.text} Einen fertigen Kurs gibt es dafür noch nicht. Die App kann dir einen zusammenstellen, das kann eine Minute dauern.</span>
      {failed && (
        <span className="note bad" role="alert">
          {failed.text}
        </span>
      )}
      {busy ? (
        <Progress value={busy.v} max={busy.max} label="Varianten werden zusammengestellt …" />
      ) : (
        <button type="button" onClick={() => void make(o)}>
          {failed ? 'Nochmal versuchen' : 'Kurs dafür erstellen'}
        </button>
      )}
    </div>
  );
}

const TCS = ['bullet', 'blitz', 'rapid', 'daily'];

/** Woher die Vorschläge kommen; ohne Partien steht hier das Feld für den Namen */
function Basis({ count, everything }: { count: number; everything: boolean }) {
  const total = useStore((s) => s.games.length);
  const filter = useStore((s) => s.settings.filter);
  if (!total)
    return (
      <section className="picker-basis">
        <h2>Noch keine Idee, was zu dir passt?</h2>
        <p>Gib deinen Namen von chess.com ein. Die App sieht sich deine Partien an und schlägt dir für Weiß und Schwarz Eröffnungen vor. Ein Passwort brauchst du nicht.</p>
        <ImportForm compact />
        <p className="muted small">Ohne Konto geht es auch: Mit „Gut zum Einstieg“ sind unten Eröffnungen markiert, mit denen du leicht anfangen kannst.</p>
      </section>
    );
  const some = !everything && filter.tcs.length < TCS.length;
  return (
    <section className="picker-basis">
      <p>
        Die Vorschläge kommen aus {everything ? (count === 1 ? 'deiner einzigen Partie' : `allen deinen ${num(count)} Partien`) : `${num(count)} deiner Partien${filter.months ? ` der letzten ${filter.months} Monate` : ''}${some ? ' mit den Bedenkzeiten, die du auf der Seite Analyse gewählt hast' : ''}`}.{' '}
        <a href={href('analyse')}>{everything ? 'Zur Analyse' : 'Auswahl ändern'}</a>
      </p>
      <MissingMonths />
      <AnalysisStatus />
    </section>
  );
}

/** Eines der beiden Hauptfelder: links Weiß, rechts Schwarz, darin die Rubriken nach dem ersten Zug */
function SideField({ side, packs, chosen, advice, played, toggle, add }: { side: Color; packs: Pack[]; chosen: string[]; advice: Fit[]; played: ReadonlyMap<string, number>; toggle: (id: string) => void; add: (id: string) => void }) {
  const byId = useStore((s) => s.packs);
  const [picked, setPicked] = useState<Group | null>(null);
  const t = SIDE[side];
  const mine = packs.filter((p) => p.side === side);
  const on = mine.filter((p) => chosen.includes(p.id));
  const tips = advice.map((f) => ({ f, group: groupOfFit(f, byId) }));
  const groups = GROUPS.filter((g) => mine.some((p) => groupsOf(p).includes(g)));
  // Solange du keine Rubrik angeklickt hast: die mit deiner Wahl, sonst die mit dem Vorschlag
  const group = picked ?? (on[0] ? groupsOf(on[0])[0] : tips[0]?.group) ?? 'e4';
  const here = tips.filter((x) => x.group === group).map((x) => x.f);
  const click = (id: string) => {
    setPicked(group);
    toggle(id);
  };
  const found = (p: Pack) => {
    setPicked(groupsOf(p)[0]);
    add(p.id);
  };
  return (
    <section className={`picker-side ${side}`} aria-label={t.title}>
      <header>
        {/* <piece> ist das Element des Bretts: So zeigt das Feld deinen gewählten Figurensatz */}
        <span className="cg-wrap side-king" aria-hidden="true" dangerouslySetInnerHTML={{ __html: `<piece class="king ${side}"></piece>` }} />
        <div>
          <h2>{t.title}</h2>
          <p className="muted">{t.text}</p>
        </div>
        <span className={`side-count${on.length ? ' some' : ''}`}>{on.length} gewählt</span>
      </header>
      <Seg
        label={`${t.title}: Rubrik`}
        value={group}
        onChange={setPicked}
        options={groups.map((g) => {
          const n = on.filter((p) => groupsOf(p).includes(g)).length;
          const tip = !n && tips.some((x) => x.group === g);
          return [
            g,
            <>
              {t.groups[g].name}
              {n > 0 && <span className="seg-n" aria-label={`${n} gewählt`}>{n}</span>}
              {tip && <span className="seg-tip">Tipp</span>}
            </>,
          ];
        })}
      />
      <p className="muted">{t.groups[group].hint}</p>
      <div className="pack-grid">
        {here.map((f) => {
          const p = f.pack ? byId.get(f.pack) : undefined;
          if (p) return <PackOption key={p.id} p={p} fit={f} on={chosen.includes(p.id)} toggle={() => click(p.id)} />;
          return <OwnOption key={f.opening!.epd} fit={f} onDone={found} />;
        })}
        {mine
          .filter((p) => groupsOf(p).includes(group) && !here.some((f) => f.pack === p.id))
          .map((p) => (
            <PackOption key={p.id} p={p} on={chosen.includes(p.id)} toggle={() => click(p.id)} played={played.get(`${side === 'white' ? 'white' : group}|${p.id}`)} />
          ))}
      </div>
      <OtherOpening side={side} packs={mine} onDone={found} />
    </section>
  );
}

const listed = (names: string[]): string => {
  const xs = names.length > 3 ? [...names.slice(0, 2), `${names.length - 2} weitere`] : names;
  return xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} und ${xs.at(-1)}`;
};

export function Picker() {
  const packs = useStore((s) => s.packs);
  const settings = useStore((s) => s.settings);
  const allGames = useStore((s) => s.games);
  const cards = useStore((s) => s.cards);
  const evals = useStore((s) => s.evals);
  const evalsV = useStore((s) => s.evalsV);
  const { games: selected } = useData();
  const setRep = useStore((s) => s.setRepertoire);
  const [chosen, setChosen] = useState<string[]>(() => settings.repertoire.filter((id) => packs.has(id)));
  /** Zu so vielen neuen Eröffnungen hast du den Hinweis schon weggeklickt */
  const [seen, setSeen] = useState(0);
  const all = useMemo(() => [...packs.values()].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'de')), [packs]);
  // Wie oft du eine Eröffnung schon gespielt hast, und was die App daraus vorschlägt
  const base = useMemo(() => baseGames(selected, allGames), [selected, allGames]);
  const tallies = useMemo(() => Object.fromEntries(MAIN.map((slot) => [slot, tally(base.games, all, slot)])) as Record<MainSlot, ReturnType<typeof tally>>, [base, all]);
  const played = useMemo(() => new Map(MAIN.flatMap((slot) => tallies[slot].played.filter((t) => t.pack).map((t) => [`${slot}|${t.pack}`, t.n] as const))), [tallies]);
  const advice = useMemo(
    () => MAIN.flatMap((slot) => advise(tallies[slot], packs, evals)),
    // evalsV zeigt an, dass sich der Inhalt von evals geändert hat
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tallies, packs, evals, evalsV],
  );
  const toggle = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  const add = (id: string) => setChosen((c) => (c.includes(id) ? c : [...c, id]));
  // Weiß vor Schwarz, darin nach dem ersten Zug; sonst bleibt deine Reihenfolge
  const order = (p: Pack) => (p.side === 'white' ? 0 : 3) + GROUPS.indexOf(groupsOf(p)[0]);
  const mine = chosen.flatMap((id) => packs.get(id) ?? []).sort((a, b) => order(a) - order(b));
  const fresh = useMemo(
    () => newcomers(chosen.flatMap((id) => (settings.paused.includes(id) ? [] : (packs.get(id) ?? []))), all, allGames, cards),
    [chosen, settings.paused, packs, all, allGames, cards],
  );
  const finish = () => {
    setRep(mine.map((p) => p.id));
    go('');
  };
  return (
    <div className="picker">
      <header className="hero">
        <h1>Welche Eröffnungen willst du lernen?</h1>
        <p>Such dir für Weiß und für Schwarz aus, was du spielen willst, so viele du möchtest. Du kannst das jederzeit ändern.</p>
      </header>
      <Basis count={base.games.length} everything={base.everything} />
      <div className="picker-sides">
        {(['white', 'black'] as const).map((side) => (
          <SideField key={side} side={side} packs={all} chosen={chosen} advice={advice.filter((f) => (f.slot === 'white') === (side === 'white'))} played={played} toggle={toggle} add={add} />
        ))}
      </div>
      <div className={`picker-bar${mine.length ? ' some' : ''}`}>
        {fresh.length > 1 && fresh.length > seen && (
          <div className="note warn" role="status">
            <p>
              <b>{fresh.length} neue Eröffnungen auf einmal.</b>{' '}
              {allGames.length ? `${listed(fresh.map((p) => p.name))} hast du fast noch nie gespielt.` : `${listed(fresh.map((p) => p.name))} hast du hier noch nicht geübt.`} Das wird schnell unübersichtlich: Fang am besten mit einer an und pausiere die anderen im Repertoire, bis sie sitzt.
            </p>
            <button type="button" className="ghost" onClick={() => setSeen(fresh.length)}>
              Verstanden
            </button>
          </div>
        )}
        <div className="row between">
          {mine.length > 0 && (
            <ul className="picker-chosen" aria-label="Deine Auswahl">
              {mine.map((p) => (
                <li key={p.id}>
                  <button type="button" className={`side ${p.side}`} aria-label={`${p.name} abwählen`} title="Abwählen" onClick={() => toggle(p.id)}>
                    {p.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="row end">
            {settings.repertoire.length > 0 && (
              <a className="button ghost" href={href('')}>
                Abbrechen
              </a>
            )}
            <button className="primary big" disabled={!mine.length} onClick={finish}>
              {mine.length ? `Mit ${mine.length} ${mine.length === 1 ? 'Eröffnung' : 'Eröffnungen'} loslegen` : 'Wähle mindestens eine Eröffnung'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
