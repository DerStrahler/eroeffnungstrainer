import { useMemo, useState } from 'react';
import { buildCourse } from '../lib/course';
import { allOpenings, de, family, gameGroup } from '../lib/openings';
import type { Pack } from '../lib/pack';
import { SLOT_NAME, coursePack, slotOf, type Slot } from '../lib/repertoire';
import { getEval, getLines, useStore } from '../lib/store';
import { buildTree } from '../lib/tree';
import type { Color, Opening } from '../lib/types';
import { Progress, num } from '../ui/bits';
import { go, href } from '../ui/router';

const MAIN: Slot[] = ['white', 'e4', 'd4'];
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

function PackOption({ p, on, toggle, played }: { p: Pack; on: boolean; toggle: () => void; played?: number }) {
  return (
    <button type="button" className={`option-card${on ? ' selected' : ''}`} aria-pressed={on} onClick={toggle}>
      <b>{p.name}</b>
      <span className={`badge origin${p.origin === 'kuratiert' ? ' curated' : ''}`}>{ORIGIN[p.origin]}</span>
      <span className="muted small">
        {p.lines.length} Varianten{p.traps.length ? `, ${p.traps.length} Fallen` : ''}
        {played ? `, ${num(played)} deiner Partien` : ''}
      </span>
    </button>
  );
}

/** Eine beliebige Eröffnung aus der Liste als Paket erzeugen */
function OtherOpening({ slot, onDone }: { slot: Slot; onDone: (id: string) => void }) {
  const save = useStore((s) => s.savePack);
  const games = useStore((s) => s.games);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<{ v: number; max: number } | null>(null);
  const [err, setErr] = useState('');
  const hits = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (t.length < 2) return [];
    return allOpenings()
      .filter((o) => fits(o, slot) && (o.name.toLowerCase().includes(t) || de(o.name).toLowerCase().includes(t) || o.eco.toLowerCase() === t))
      .slice(0, 8);
  }, [q, slot]);
  const make = async (o: Opening) => {
    const color = fits(o, slot) ?? 'white';
    setErr('');
    setBusy({ v: 0, max: 1 });
    try {
      const own = buildTree(games.filter((g) => g.color === color), color, 30);
      const course = await buildCourse(o, color, de(o.name), { own, bestMove: async (e) => (await getEval(e, 16)).best, lines: getLines, onProgress: (v, max) => setBusy({ v, max }) });
      const pack = coursePack(course, o.name);
      await save(pack);
      setQ('');
      onDone(pack.id);
    } catch (e) {
      setErr(`Das hat nicht geklappt: ${(e as Error).message}`);
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="other">
      <label>
        Andere Eröffnung suchen
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="z. B. Italienisch, Sizilianisch, B12" disabled={!!busy} />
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
      {err && <p className="note bad">{err}</p>}
    </div>
  );
}

export function Picker() {
  const packs = useStore((s) => s.packs);
  const settings = useStore((s) => s.settings);
  const games = useStore((s) => s.games);
  const setRep = useStore((s) => s.setRepertoire);
  // Die drei festen Plätze und die zusätzlichen Eröffnungen getrennt: sonst könnte eine zusätzliche
  // Eröffnung derselben Seite im Feld als gewählt erscheinen
  const [slots, setSlots] = useState<Partial<Record<Slot, string>>>(() => {
    const out: Partial<Record<Slot, string>> = {};
    for (const id of settings.repertoire) {
      const p = packs.get(id);
      const sl = p && slotOf(p);
      if (sl && MAIN.includes(sl) && !out[sl]) out[sl] = id;
    }
    return out;
  });
  const [extra, setExtra] = useState<string[]>(() => settings.repertoire.filter((id) => packs.has(id) && !Object.values(slots).includes(id)));
  const all = [...packs.values()].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'de'));
  // Wie oft du eine Eröffnung schon gespielt hast
  const played = useMemo(() => {
    const m = new Map<string, number>();
    for (const g of games) {
      const k = `${g.color}|${family(gameGroup(g))}`;
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    return m;
  }, [games]);
  const count = (p: Pack) => played.get(`${p.side}|${family(p.nameEn)}`);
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
      {MAIN.map((slot, i) => (
        <section key={slot} className={`picker-step${slotPick(slot) ? ' done' : ''}`} aria-label={`Schritt ${i + 1}: ${SLOT_NAME[slot]}`}>
          <h2>{SLOT_NAME[slot]}</h2>
          <p className="muted">{HINT[slot]}</p>
          <div className="pack-grid">
            {all
              .filter((p) => slotOf(p) === slot)
              .map((p) => (
                <PackOption key={p.id} p={p} on={slotPick(slot) === p.id} toggle={() => pick(slot, p.id)} played={count(p)} />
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
