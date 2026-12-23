import type { Color, Game, Opening } from './types';

let list: Opening[] = [];
let byEpd = new Map<string, Opening>();

export function setOpenings(raw: string[][]): void {
  list = raw.map(([eco, name, sans, epd]) => ({ eco, name, sans: sans.split(' '), epd }));
  byEpd = new Map(list.map((o) => [o.epd, o]));
}

export async function loadOpenings(): Promise<void> {
  if (!list.length) setOpenings((await import('../data/openings.json')).default as string[][]);
}

export const allOpenings = (): Opening[] => list;
export const openingAt = (epd: string): Opening | undefined => byEpd.get(epd);

/** Letzte benannte Stellung in einer Stellungsfolge. */
export function nameOf(epds: string[]): Opening | undefined {
  for (let i = epds.length - 1; i >= 0; i--) {
    const o = byEpd.get(epds[i]);
    if (o) return o;
  }
  return undefined;
}

export const family = (name: string): string => name.split(':')[0].trim();

/**
 * Sammelname für die Statistik. Systemeröffnungen (London, Jobava) tragen je nach
 * Gegnerzug viele Namen und werden deshalb am Aufbau von Weiß erkannt.
 */
export function groupOf(epds: string[], sans: string[], color: Color): string {
  // Mit Schwarz zählt der eigene Aufbau: 1…g6 bleibt "Modern", egal was Weiß spielt.
  if (color === 'black' && sans[1] === 'g6') {
    const f = family(nameOf(epds)?.name ?? '');
    return /^(King's Indian|Grünfeld|Pirc|Sicilian|Benoni|Dutch|Caro-Kann)/.test(f) ? f : 'Modern Defense';
  }
  const white = sans.filter((_, i) => i % 2 === 0).slice(0, 4);
  if (white[0] === 'd4' && sans[1] !== 'e5' && !white.includes('c4') && !white.includes('e4')) {
    const bf4 = white.indexOf('Bf4');
    // Nach einem Schlagzug davor (z. B. 1.d4 e5 2.dxe5) ist es kein London-Aufbau mehr
    if (bf4 > 0 && !white.slice(0, bf4).some((m) => m.includes('x'))) {
      const nc3 = white.indexOf('Nc3');
      if (nc3 > 0 && nc3 <= 2 && bf4 <= 2) return 'Rapport-Jobava System';
      if (bf4 <= 2) return 'London System';
    }
  }
  const o = nameOf(epds);
  if (!o) return 'Sonstige';
  if (/^Queen's Pawn Game: (Englund|Zukertort)/.test(o.name)) return o.name.split(',')[0].replace("Queen's Pawn Game: ", '');
  // Abgelehntes/angenommenes Englund-, Benko-Gambit usw. zusammenfassen; bei Damen- und Königsgambit sind es eigene Eröffnungen
  const f = family(o.name);
  return /^(Queen's|King's) Gambit/.test(f) ? f : f.replace(/ (Accepted|Declined)$/, '');
}

export const gameGroup = (g: Game): string => groupOf(g.epds, g.sans, g.color);

const DE: Record<string, string> = {
  "Alekhine Defense": 'Aljechin-Verteidigung',
  'Amar Opening': 'Amar-Eröffnung',
  "Anderssen's Opening": 'Anderssen-Eröffnung',
  'Barnes Defense': 'Barnes-Verteidigung',
  'Benko Gambit': 'Wolga-Benkö-Gambit',
  'Benoni Defense': 'Benoni-Verteidigung',
  'Bird Opening': 'Bird-Eröffnung',
  "Bishop's Opening": 'Läuferspiel',
  'Blackmar-Diemer Gambit': 'Blackmar-Diemer-Gambit',
  'Blumenfeld Countergambit': 'Blumenfeld-Gambit',
  'Bogo-Indian Defense': 'Bogoljubow-Indische Verteidigung',
  'Caro-Kann Defense': 'Caro-Kann-Verteidigung',
  'Catalan Opening': 'Katalanische Eröffnung',
  'Center Game': 'Mittelgambit',
  'Danish Gambit': 'Nordisches Gambit',
  'Dutch Defense': 'Holländische Verteidigung',
  'East Indian Defense': 'Ostindische Verteidigung',
  'Elephant Gambit': 'Elefantengambit',
  'English Defense': 'Englische Verteidigung',
  'English Opening': 'Englische Eröffnung',
  'Englund Gambit': 'Englund-Gambit',
  'Four Knights Game': 'Vierspringerspiel',
  'French Defense': 'Französische Verteidigung',
  'Grob Opening': 'Grob-Eröffnung',
  'Grünfeld Defense': 'Grünfeld-Indische Verteidigung',
  'Horwitz Defense': 'Horwitz-Verteidigung',
  'Hungarian Opening': 'Ungarische Eröffnung (1.g3)',
  'Indian Defense': 'Indische Verteidigung',
  'Italian Game': 'Italienische Partie',
  "King's Gambit": 'Königsgambit',
  "King's Gambit Accepted": 'Angenommenes Königsgambit',
  "King's Gambit Declined": 'Abgelehntes Königsgambit',
  "King's Indian Attack": 'Königsindischer Angriff',
  "King's Indian Defense": 'Königsindische Verteidigung',
  "King's Knight Opening": 'Königsspringerspiel',
  "King's Pawn Game": 'Königsbauernspiel',
  'Latvian Gambit': 'Lettisches Gambit',
  'London System': 'London-System',
  'Mieses Opening': 'Mieses-Eröffnung',
  'Modern Defense': 'Moderne Verteidigung',
  'Neo-Grünfeld Defense': 'Neo-Grünfeld-Verteidigung',
  'Nimzo-Indian Defense': 'Nimzowitsch-Indische Verteidigung',
  'Nimzo-Larsen Attack': 'Larsen-Eröffnung (1.b3)',
  'Nimzowitsch Defense': 'Nimzowitsch-Verteidigung',
  'Old Indian Defense': 'Altindische Verteidigung',
  'Owen Defense': 'Owen-Verteidigung',
  "Petrov's Defense": 'Russische Verteidigung',
  'Philidor Defense': 'Philidor-Verteidigung',
  'Pirc Defense': 'Pirc-Verteidigung',
  'Polish Opening': 'Orang-Utan-Eröffnung (1.b4)',
  'Ponziani Opening': 'Ponziani-Eröffnung',
  "Queen's Gambit": 'Damengambit',
  "Queen's Gambit Accepted": 'Angenommenes Damengambit',
  "Queen's Gambit Declined": 'Abgelehntes Damengambit',
  "Queen's Indian Defense": 'Damenindische Verteidigung',
  "Queen's Pawn Game": 'Damenbauernspiel',
  'Rapport-Jobava System': 'Jobava-London-System',
  'Richter-Veresov Attack': 'Weressow-Eröffnung',
  'Ruy Lopez': 'Spanische Partie',
  'Scandinavian Defense': 'Skandinavische Verteidigung',
  'Scotch Game': 'Schottische Partie',
  'Semi-Slav Defense': 'Halbslawische Verteidigung',
  'Sicilian Defense': 'Sizilianische Verteidigung',
  'Slav Defense': 'Slawische Verteidigung',
  'St. George Defense': 'St.-Georgs-Verteidigung',
  'Tarrasch Defense': 'Tarrasch-Verteidigung',
  'Three Knights Opening': 'Dreispringerspiel',
  'Torre Attack': 'Torre-Angriff',
  'Trompowsky Attack': 'Trompowsky-Angriff',
  "Van Geet Opening": 'Van-Geet-Eröffnung (1.Sc3)',
  "Van't Kruijs Opening": "Van't-Kruijs-Eröffnung (1.e3)",
  'Vienna Game': 'Wiener Partie',
  'Ware Opening': 'Ware-Eröffnung (1.a4)',
  'Zukertort Opening': 'Réti/Zukertort (1.Sf3)',
  'Réti Opening': 'Réti-Eröffnung',
  Sonstige: 'Sonstige',
};

// Ganze Bestandteile mit eigenem deutschen Namen
const PART: Record<string, string> = {
  'Exchange Variation': 'Abtauschvariante',
  'Advance Variation': 'Vorstoßvariante',
  'Classical Variation': 'Klassische Variante',
  'Modern Variation': 'Moderne Variante',
  'Closed Variation': 'Geschlossene Variante',
  'Open Variation': 'Offene Variante',
  'Normal Variation': 'Normale Variante',
  'Dragon Variation': 'Drachenvariante',
  'Accelerated Dragon': 'Beschleunigter Drache',
  'Two Knights Variation': 'Zweispringervariante',
  'Four Knights Variation': 'Vierspringervariante',
  'Two Knights Attack': 'Zweispringerangriff',
  'Two Knights Defense': 'Zweispringerspiel',
  'Four Pawns Attack': 'Vierbauernangriff',
  'Three Pawns Attack': 'Dreibauernangriff',
  'Poisoned Pawn Variation': 'Variante mit vergiftetem Bauern',
  'English Attack': 'Englischer Angriff',
  'Accelerated London System': 'Beschleunigtes London-System',
  'Symmetrical Variation': 'Symmetrische Variante',
  'Symmetrical Defense': 'Symmetrische Verteidigung',
  'Main Line': 'Hauptvariante',
  Closed: 'Geschlossen',
  Open: 'Offen',
  Accepted: 'angenommen',
  Declined: 'abgelehnt',
};
const KIND: Record<string, string> = { Variation: 'Variante', Attack: 'Angriff', Defense: 'Verteidigung', System: 'System', Gambit: 'Gambit', Countergambit: 'Gegengambit', Line: 'Variante' };

/** Herkunftswörter werden zum deutschen Adjektiv („Scandinavian Variation“ → „Skandinavische Variante“) */
const ADJ: Record<string, string> = {
  Scandinavian: 'Skandinavisch', Spanish: 'Spanisch', Scotch: 'Schottisch', Czech: 'Tschechisch', Russian: 'Russisch',
  Austrian: 'Österreichisch', Dutch: 'Holländisch', English: 'Englisch', Portuguese: 'Portugiesisch', Polish: 'Polnisch',
  Hungarian: 'Ungarisch', Baltic: 'Baltisch', French: 'Französisch', Norwegian: 'Norwegisch', Italian: 'Italienisch',
  Sicilian: 'Sizilianisch', Catalan: 'Katalanisch', Siberian: 'Sibirisch', American: 'Amerikanisch', Indian: 'Indisch',
  Ukrainian: 'Ukrainisch', Chinese: 'Chinesisch', Swedish: 'Schwedisch', German: 'Deutsch', Lithuanian: 'Litauisch',
  Finnish: 'Finnisch', Romanian: 'Rumänisch', Danish: 'Dänisch', Icelandic: 'Isländisch', Armenian: 'Armenisch',
  Bavarian: 'Bayerisch', Australian: 'Australisch', Bulgarian: 'Bulgarisch', Irish: 'Irisch', Argentinian: 'Argentinisch',
  Arctic: 'Arktisch', Symmetric: 'Symmetrisch', Dynamic: 'Dynamisch', Westphalian: 'Westfälisch',
};
/** unveränderliche Ortsadjektive */
const FIXED: Record<string, string> = { Viennese: 'Wiener', Zurich: 'Zürcher' };
const ENDING: Record<string, string> = { Variation: 'e', Line: 'e', Defense: 'e', Attack: 'er', System: 'es', Gambit: 'es', Countergambit: 'es' };

function dePart(part: string): string {
  if (PART[part]) return PART[part];
  const m = /^(.+) (Variation|Attack|Defense|System|Gambit|Countergambit|Line)( Accepted| Declined)?$/.exec(part);
  if (!m) return part;
  const tail = m[3] ? ` ${PART[m[3].trim()]}` : '';
  const anglo = /^Anglo-(.+)$/.exec(m[1]);
  if (anglo && ADJ[anglo[1]]) return `Anglo-${ADJ[anglo[1]].toLowerCase()}${ENDING[m[2]]} ${KIND[m[2]]}${tail}`;
  if (ADJ[m[1]]) return `${ADJ[m[1]]}${ENDING[m[2]]} ${KIND[m[2]]}${tail}`;
  if (FIXED[m[1]]) return `${FIXED[m[1]]} ${KIND[m[2]]}${tail}`;
  const who = m[1].replace(/'s$/, '').replace(/ /g, '-');
  return `${who}-${KIND[m[2]]}${tail}`;
}

/** Deutscher Name, soweit geläufig; Eigennamen von Varianten bleiben international. */
export function de(name: string): string {
  const [fam, ...rest] = name.split(':');
  const head = DE[fam.trim()] ?? dePart(fam.trim());
  if (!rest.length) return head;
  return `${head}: ${rest.join(':').split(',').map((x) => dePart(x.trim())).join(', ')}`;
}

export interface FamilyInfo {
  name: string;
  count: number;
  root: Opening;
  eco: string;
}

export function families(): FamilyInfo[] {
  const m = new Map<string, Opening[]>();
  for (const o of list) {
    const f = family(o.name);
    const a = m.get(f);
    if (a) a.push(o);
    else m.set(f, [o]);
  }
  return [...m.entries()]
    .map(([name, os]) => {
      const root = os.find((o) => o.name === name) ?? os.reduce((a, b) => (b.sans.length < a.sans.length ? b : a));
      const ecos = os.map((o) => o.eco).sort();
      return { name, count: os.length, root, eco: ecos[0] === ecos.at(-1) ? ecos[0] : `${ecos[0]}–${ecos.at(-1)}` };
    })
    .sort((a, b) => b.count - a.count);
}

export const variationsOf = (fam: string): Opening[] =>
  list.filter((o) => family(o.name) === fam).sort((a, b) => a.sans.length - b.sans.length || a.name.localeCompare(b.name));

/** Für welche Seite lernt man diese Eröffnung üblicherweise? */
export const defaultSide = (o: Opening): Color =>
  /Defense|Countergambit|Englund|Benko|Benoni|Elephant|Latvian/.test(family(o.name)) ? 'black' : 'white';
