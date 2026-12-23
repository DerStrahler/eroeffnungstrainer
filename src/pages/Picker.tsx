import { useMemo, useState } from 'react';
import { buildCourse, courseError } from '../lib/course';
import { allOpenings, de } from '../lib/openings';
import type { Pack } from '../lib/pack';
import { SLOT_NAME, coursePack, slotOf, type Slot } from '../lib/repertoire';
import { getEval, getLines, useStore } from '../lib/store';
import { MAIN, advise, baseGames, fitText, tally, type Fit, type MainSlot } from '../lib/suggest';
import { buildTree } from '../lib/tree';
import type { Color, Opening } from '../lib/types';
import { AnalysisStatus, Progress, num } from '../ui/bits';
import { useData } from '../ui/data';
import { go, href } from '../ui/router';
import { ImportForm, MissingMonths } from './Overview';

const HINT: Record<Slot, string> = {
  white: 'Deine Eröffnung, wenn du die weißen Steine hast.',
  e4: 'Deine Antwort als Schwarzer, wenn der Gegner mit dem Königsbauern beginnt.',
  d4: 'Deine Antwort als Schwarzer, wenn der Gegner mit dem Damenbauern beginnt.',
  andere: 'Alles, was du zusätzlich vertiefen möchtest.',
};
const ORIGIN: Record<Pack['origin'], string> = { kuratiert: 'ausgearbeitet', basis: 'Grundkurs', automatisch: 'selbst erstellt' };
const rank = (p: Pack) => (p.origin === 'kuratiert' ? 0 : p.origin === 'basis' ? 1 : 2);

/** Passt eine Eröffnung aus der Liste zu diesem Platz? */
function fits(o: Opening, slot: Slot): Color | null {
  const s = o.sans;
  if (slot === 'white') return s.length >= 1 ? 'white' : null;
  if (slot === 'e4') return s[0] === 'e4' && s.length >= 2 ? 'black' : null;
  if (slot === 'd4') return s[0] === 'd4' && s.length >= 2 ? 'black' : null;
  return null;
}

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
function useMakePack(slot: Slot, onDone: (id: string) => void) {
  const save = useStore((s) => s.savePack);
  const games = useStore((s) => s.games);
  const [busy, setBusy] = useState<{ v: number; max: number } | null>(null);
  const [failed, setFailed] = useState<{ o: Opening; text: string } | null>(null);
  const make = async (o: Opening) => {
    const color = fits(o, slot) ?? 'white';
    setFailed(null);
    setBusy({ v: 0, max: 1 });
    try {
      const own = buildTree(games.filter((g) => g.color === color), color, 30);
      const course = await buildCourse(o, color, de(o.name), { own, bestMove: async (e) => (await getEval(e, 16)).best, lines: getLines, onProgress: (v, max) => setBusy({ v, max }) });
      const pack = coursePack(course, o.name);
      await save(pack);
      onDone(pack.id);
    } catch (e) {
      setFailed({ o, text: courseError(e) });
    } finally {
      setBusy(null);
    }
  };
  return { busy, failed, make, forget: () => setFailed(null) };
}

function OtherOpening({ slot, onDone }: { slot: Slot; onDone: (id: string) => void }) {
  const [q, setQ] = useState('');
  const { busy, failed, make, forget } = useMakePack(slot, (id) => {
    setQ('');
    onDone(id);
  });
  const hits = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (t.length < 2) return [];
    return allOpenings()
      .filter((o) => fits(o, slot) && (o.name.toLowerCase().includes(t) || de(o.name).toLowerCase().includes(t) || o.eco.toLowerCase() === t))
      .slice(0, 8);
  }, [q, slot]);
  return (
    <div className="other">
      <label>
        Andere Eröffnung suchen
        <input type="search" value={q} onChange={(e) => (setQ(e.target.value), forget())} placeholder="z. B. Italienisch, Sizilianisch, B12" disabled={!!busy} />
      </label>
      {busy ? (
        <Progress value={busy.v} max={busy.max} label="Varianten werden zusammengestellt …" />
      ) : (
        hits.length > 0 && (
          <ul className="hits">
            {hits.map((o) => (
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
function OwnOption({ fit, onDone }: { fit: Fit; onDone: (id: string) => void }) {
  const { busy, failed, make } = useMakePack(fit.slot, onDone);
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
        <p>Gib deinen Namen von chess.com ein. Die App sieht sich deine Partien an und schlägt dir für jede Situation eine Eröffnung vor. Ein Passwort brauchst du nicht.</p>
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

export function Picker() {
  const packs = useStore((s) => s.packs);
  const settings = useStore((s) => s.settings);
  const allGames = useStore((s) => s.games);
  const evals = useStore((s) => s.evals);
  const evalsV = useStore((s) => s.evalsV);
  const { games: selected } = useData();
  const setRep = useStore((s) => s.setRepertoire);
  // Die drei festen Plätze und die zusätzlichen Eröffnungen getrennt: sonst könnte eine zusätzliche
  // Eröffnung derselben Seite im Feld als gewählt erscheinen
  const [slots, setSlots] = useState<Partial<Record<Slot, string>>>(() => {
    const out: Partial<Record<Slot, string>> = {};
    for (const id of settings.repertoire) {
      const p = packs.get(id);
      const sl = p && slotOf(p);
      if (sl && sl !== 'andere' && !out[sl]) out[sl] = id;
    }
    return out;
  });
  const [extra, setExtra] = useState<string[]>(() => settings.repertoire.filter((id) => packs.has(id) && !Object.values(slots).includes(id)));
  const all = [...packs.values()].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'de'));
  // Wie oft du eine Eröffnung schon gespielt hast, und was die App daraus vorschlägt
  const base = useMemo(() => baseGames(selected, allGames), [selected, allGames]);
  const tallies = useMemo(() => {
    const list = [...packs.values()].sort((a, b) => rank(a) - rank(b));
    return Object.fromEntries(MAIN.map((slot) => [slot, tally(base.games, list, slot)])) as Record<MainSlot, ReturnType<typeof tally>>;
  }, [base, packs]);
  const advice = useMemo(
    () => Object.fromEntries(MAIN.map((slot) => [slot, advise(tallies[slot], packs, evals)])) as Record<MainSlot, Fit[]>,
    // evalsV zeigt an, dass sich der Inhalt von evals geändert hat
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tallies, packs, evals, evalsV],
  );
  const slotPick = (slot: Slot) => slots[slot];
  const pick = (slot: Slot, id: string) => {
    setSlots((sl) => ({ ...sl, [slot]: sl[slot] === id ? undefined : id }));
    setExtra((e) => e.filter((x) => x !== id));
  };
  const toggle = (id: string) => setExtra((e) => (e.includes(id) ? e.filter((x) => x !== id) : [...e, id]));
  const mainIds = MAIN.map(slotPick).filter((x): x is string => !!x && packs.has(x));
  const main = new Set(mainIds);
  // Hauptplätze zuerst, dann die zusätzlichen
  const chosen = [...mainIds, ...extra.filter((id) => !main.has(id) && packs.has(id))];
  /** Ist der Vorschlag gewählt? Ein Kurs ohne festen Platz (Moderne Verteidigung) steht bei den zusätzlichen Eröffnungen. */
  const taken = (slot: MainSlot, p: Pack) => (slotOf(p) === slot ? slotPick(slot) === p.id : chosen.includes(p.id));
  const filled = (slot: MainSlot) => !!slotPick(slot) || advice[slot].some((f) => { const p = f.pack && packs.get(f.pack); return !!p && taken(slot, p); });
  const finish = () => {
    setRep(chosen);
    go('');
  };
  return (
    <div className="picker">
      <header className="hero">
        <h1>Welche Eröffnungen willst du lernen?</h1>
        <p>Wähle für jede Situation eine Eröffnung. Du kannst das später jederzeit ändern und weitere dazunehmen.</p>
      </header>
      <Basis count={base.games.length} everything={base.everything} />
      {MAIN.map((slot, i) => (
        <section key={slot} className={`picker-step${filled(slot) ? ' done' : ''}`} aria-label={`Schritt ${i + 1}: ${SLOT_NAME[slot]}`}>
          <h2>{SLOT_NAME[slot]}</h2>
          <p className="muted">{HINT[slot]}</p>
          <div className="pack-grid">
            {advice[slot].map((f) => {
              const p = f.pack ? packs.get(f.pack) : undefined;
              if (p) return <PackOption key={p.id} p={p} fit={f} on={taken(slot, p)} toggle={() => (slotOf(p) === slot ? pick(slot, p.id) : toggle(p.id))} />;
              return <OwnOption key={f.opening!.epd} fit={f} onDone={(id) => pick(slot, id)} />;
            })}
            {all
              .filter((p) => slotOf(p) === slot && !advice[slot].some((f) => f.pack === p.id))
              .map((p) => (
                <PackOption key={p.id} p={p} on={slotPick(slot) === p.id} toggle={() => pick(slot, p.id)} played={tallies[slot].played.find((t) => t.pack === p.id)?.n} />
              ))}
          </div>
          <OtherOpening slot={slot} onDone={(id) => pick(slot, id)} />
        </section>
      ))}
      <section className={`picker-step${extra.some((id) => !main.has(id)) ? ' done' : ' later'}`} aria-label="Schritt 4: Noch mehr vertiefen?">
        <h2>Noch mehr vertiefen?</h2>
        <p className="muted">Optional: weitere Eröffnungen, die du zusätzlich üben willst.</p>
        <div className="chips">
          {all
            .filter((p) => !main.has(p.id))
            .map((p) => (
              <button key={p.id} type="button" className={`chip${chosen.includes(p.id) ? ' on' : ''}`} aria-pressed={chosen.includes(p.id)} onClick={() => toggle(p.id)}>
                {p.name} <span className="muted small">{p.side === 'white' ? 'Weiß' : 'Schwarz'}</span>
              </button>
            ))}
        </div>
      </section>
      <div className="row end">
        {settings.repertoire.length > 0 && (
          <a className="button ghost" href={href('')}>
            Abbrechen
          </a>
        )}
        <button className="primary big" disabled={!chosen.length} onClick={finish}>
          {chosen.length ? `Mit ${chosen.length} ${chosen.length === 1 ? 'Eröffnung' : 'Eröffnungen'} loslegen` : 'Wähle mindestens eine Eröffnung'}
        </button>
      </div>
    </div>
  );
}
