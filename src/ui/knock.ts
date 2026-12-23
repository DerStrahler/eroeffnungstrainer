// Klopfen auf massivem Holz, berechnet statt aufgenommen.
// Ein massiver Block hat keinen Luftraum, der nachhallt. Er schwingt in vielen dicht liegenden Eigenfrequenzen, und
// alle klingen schnell ab, die hohen zuerst. Klingt einer der Töne zu lange oder zu laut, wirkt der Klang hohl.

export interface Strike {
  /** Sekunden nach Beginn */
  after: number;
  gain: number;
  /** Tiefste Eigenfrequenz in Hz: kleiner = größerer, schwererer Block */
  pitch: number;
  /** Nachklang: 1 = dickes Hartholz auf fester Unterlage */
  decay: number;
  /** Dauer der Berührung in Sekunden: kürzer = härter und heller */
  contact: number;
}

const MODES = 40;

/** Feste Zufallsfolge, damit jeder Zug gleich klingt */
function rng(seed: number) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

/** Eigenfrequenzen eines Blocks: unregelmäßig und nach oben dichter, ohne Obertonreihe */
export function modes(pitch: number): { freq: number; level: number }[] {
  const r = rng(11);
  return Array.from({ length: MODES }, (_, k) => {
    const freq = pitch * (1 + 0.42 * k ** 1.1) * (1 + (r() - 0.5) * 0.12);
    // Je nach Stelle, an der man klopft, sind die Schwingungen verschieden stark und gegenläufig. Hohe strahlt ein
    // Brett besser ab als tiefe; ohne das wäre der Grundton zu mächtig und der Klang dumpf.
    const level = (0.6 + 0.4 * r()) * (k % 2 ? -1 : 1) * (freq / pitch) ** 0.25;
    return { freq, level };
  });
}

/** Rechnet die Schläge aus und bringt sie auf die gewünschte Spitze (1 = Vollaussteuerung) */
export function knock(rate: number, strikes: Strike[], peak: number): Float32Array<ArrayBuffer> {
  const end = Math.max(...strikes.map((s) => s.after)) + 0.16;
  const out = new Float32Array(Math.ceil(end * rate));
  for (const s of strikes) {
    const from = Math.round(s.after * rate);
    const press = Math.max(2, Math.round(s.contact * rate));
    for (const { freq, level } of modes(s.pitch)) {
      if (freq > rate * 0.45) continue;
      const w = (2 * Math.PI * freq) / rate;
      const damp = Math.exp(-(75 + 0.11 * freq) / s.decay / rate);
      const a = 2 * damp * Math.cos(w);
      const b = damp * damp;
      // Die Figur drückt kurz auf das Holz (halbe Sinuswelle); jede Eigenfrequenz antwortet darauf
      const g = ((s.gain * level * Math.PI) / (2 * press)) * Math.sin(w);
      let y1 = 0;
      let y2 = 0;
      for (let i = from; i < out.length; i++) {
        const n = i - from;
        const y = a * y1 - b * y2 + (n < press ? g * Math.sin((Math.PI * (n + 0.5)) / press) : 0);
        y2 = y1;
        y1 = y;
        out[i] += y;
      }
    }
  }
  let max = 0;
  for (const v of out) max = Math.max(max, Math.abs(v));
  // Die letzten 10 ms ausblenden, damit das Ende nicht knackt
  const fade = Math.round(rate * 0.01);
  for (let i = 0; i < out.length; i++) out[i] *= (peak / (max || 1)) * Math.min(1, (out.length - 1 - i) / fade);
  return out;
}

/** Das Brett, vom Nutzer nach Gehör eingestellt: eher hoch, sehr trocken, weich berührt */
const BOARD = { pitch: 250, decay: 0.6, contact: 0.0016 };

/** Zug: ein Klopfen. Schlagen: Figur trifft Figur (kleiner, härter), dann ein festerer Schlag auf dasselbe Holz. */
export const KNOCKS: Record<'move' | 'capture', { strikes: Strike[]; peak: number }> = {
  move: { peak: 0.6, strikes: [{ after: 0, gain: 1, ...BOARD }] },
  capture: {
    peak: 0.8,
    strikes: [
      { after: 0, gain: 0.45, pitch: BOARD.pitch * 3.26, decay: BOARD.decay * 0.615, contact: BOARD.contact * 0.5 },
      { after: 0.016, gain: 1, ...BOARD, contact: BOARD.contact * 0.625 },
    ],
  },
};
