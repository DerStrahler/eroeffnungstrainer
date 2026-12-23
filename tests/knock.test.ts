import { describe, expect, it } from 'vitest';
import { KNOCKS, knock, modes } from '../src/ui/knock';

const RATE = 44100;
const move = knock(RATE, KNOCKS.move.strikes, KNOCKS.move.peak);
const capture = knock(RATE, KNOCKS.capture.strikes, KNOCKS.capture.peak);

const energy = (d: Float32Array, from = 0, to = d.length) => d.slice(from, to).reduce((a, v) => a + v * v, 0);
const peak = (d: Float32Array) => d.reduce((a, v) => Math.max(a, Math.abs(v)), 0);
/** Leistung in 10-Hz-Schritten von 60 bis 6000 Hz */
const spectrum = (d: Float32Array) =>
  Array.from({ length: 595 }, (_, i) => {
    const freq = 60 + i * 10;
    const w = (2 * Math.PI * freq) / RATE;
    let re = 0;
    let im = 0;
    for (let n = 0; n < d.length; n++) {
      re += d[n] * Math.cos(w * n);
      im += d[n] * Math.sin(w * n);
    }
    return { freq, power: re * re + im * im };
  });
const centre = (s: { freq: number; power: number }[]) => s.reduce((a, x) => a + x.freq * x.power, 0) / s.reduce((a, x) => a + x.power, 0);

describe('Klopfen auf Holz', () => {
  it('übersteuert nicht und endet ohne Knacken', () => {
    for (const [d, k] of [[move, KNOCKS.move], [capture, KNOCKS.capture]] as const) {
      expect(d.every(Number.isFinite)).toBe(true);
      expect(peak(d)).toBeCloseTo(k.peak, 3);
      expect(peak(d)).toBeLessThan(0.9);
      expect(Math.abs(d[0])).toBeLessThan(0.05);
      expect(Math.abs(d[d.length - 1])).toBeLessThan(1e-6);
    }
  });

  it('hallt nicht nach: massives Holz ist nach wenigen Hundertsteln still', () => {
    const at = (s: number) => Math.round(s * RATE);
    expect(energy(move, 0, at(0.02)) / energy(move)).toBeGreaterThan(0.99);
    expect(energy(capture, 0, at(0.035)) / energy(capture)).toBeGreaterThan(0.99);
    expect(energy(move, at(0.08)) / energy(move)).toBeLessThan(1e-5);
  });

  // Die Werte in knock.ts hat der Nutzer nach Gehör gewählt; die Grenze fängt nur grobe Fehler ab
  it('ist ein Klopfen und kein Piepton: kein einzelner Ton trägt die Hälfte', () => {
    for (const d of [move, capture]) {
      const s = spectrum(d);
      const all = s.reduce((a, x) => a + x.power, 0);
      for (const x of s) expect(s.filter((y) => Math.abs(y.freq - x.freq) <= 40).reduce((a, y) => a + y.power, 0) / all).toBeLessThan(0.5);
    }
  });

  it('Schlagen klingt fester und heller als ein Zug, aber nach demselben Holz', () => {
    expect(energy(capture)).toBeGreaterThan(energy(move));
    expect(centre(spectrum(capture))).toBeGreaterThan(centre(spectrum(move)));
    expect(KNOCKS.capture.strikes.at(-1)!.pitch).toBe(KNOCKS.move.strikes[0].pitch);
  });

  it('klingt bei jeder Abtastrate gleich und jedes Mal gleich', () => {
    expect(knock(RATE, KNOCKS.move.strikes, KNOCKS.move.peak)).toEqual(move);
    const hi = knock(96000, KNOCKS.move.strikes, KNOCKS.move.peak);
    expect(hi.length / 96000).toBeCloseTo(move.length / RATE, 3);
    expect(energy(hi) / 96000 / (energy(move) / RATE)).toBeCloseTo(1, 1);
    expect(modes(200).every((m) => m.freq > 150)).toBe(true);
  });
});
