// Töne beim Ziehen und für richtig/falsch. Die App erzeugt sie selbst (Web Audio), ohne Klangdateien:
// So gibt es keine Lizenzfragen, und nichts muss geladen werden.
import { useEffect } from 'react';
import { useStore } from '../lib/store';
import { KNOCKS, knock } from './knock';

export type MoveSound = 'move' | 'capture';
export type Cue = MoveSound | 'right' | 'wrong';

let ctx: AudioContext | null = null;
const wood = new Map<string, AudioBuffer>();

function audio(): AudioContext | null {
  if (typeof AudioContext === 'undefined') return null;
  ctx ??= new AudioContext();
  // Browser erlauben Ton erst nach einer Bedienung; ein Zug ist eine
  if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
  return ctx;
}

// Das Audiosystem beim ersten Klick oder Tastendruck starten, nicht erst beim ersten Zug: Der Start hält die Seite
// 50 bis 90 ms an, und die erste Figur würde sichtbar haken.
if (typeof document !== 'undefined')
  for (const ev of ['pointerdown', 'keydown'])
    addEventListener(
      ev,
      () => {
        if (useStore.getState().settings.sound) audio();
      },
      { once: true, capture: true, passive: true },
    );

/** Klopfton, einmal berechnet und dann behalten */
function woodBuffer(c: BaseAudioContext, cue: MoveSound): AudioBuffer {
  const key = `${cue}@${c.sampleRate}`;
  let b = wood.get(key);
  if (!b) {
    const data = knock(c.sampleRate, KNOCKS[cue].strikes, KNOCKS[cue].peak);
    b = c.createBuffer(1, data.length, c.sampleRate);
    b.copyToChannel(data, 0);
    wood.set(key, b);
  }
  return b;
}

/** Abklingende Teiltöne [Frequenz, Lautstärke, Dauer]. Der weiche Anfang (1,5 ms) verhindert ein Knacken. */
function ring(c: BaseAudioContext, out: AudioNode, at: number, gain: number, partials: [number, number, number][]) {
  for (const [freq, level, len] of partials) {
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.value = freq;
    const g = c.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(gain * level, at + 0.0015);
    g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    o.connect(g).connect(out);
    o.start(at);
    o.stop(at + len + 0.02);
  }
}

/** Baut einen Ton auf; auch für Messungen ohne Lautsprecher (OfflineAudioContext) */
export function render(c: BaseAudioContext, out: AudioNode, t: number, cue: Cue): void {
  switch (cue) {
    case 'move':
    case 'capture': {
      const src = c.createBufferSource();
      src.buffer = woodBuffer(c, cue);
      src.connect(out);
      src.start(t);
      break;
    }
    case 'right':
      ring(c, out, t, 0.14, [[600, 1, 0.22]]);
      ring(c, out, t + 0.08, 0.14, [[800, 1, 0.26]]);
      break;
    case 'wrong':
      ring(c, out, t, 0.2, [[330, 1, 0.2], [660, 0.2, 0.1]]);
      break;
  }
}

/** Spielt einen Ton, wenn Töne eingeschaltet sind */
export function play(cue: Cue): void {
  const { sound, volume } = useStore.getState().settings;
  if (!sound || volume <= 0) return;
  const c = audio();
  if (!c) return;
  try {
    const out = c.createGain();
    out.gain.value = Math.min(1, volume / 100);
    out.connect(c.destination);
    const t = c.currentTime + 0.01;
    render(c, out, t, cue);
  } catch {
    // Ton ist Zugabe: Fehler im Audiosystem dürfen das Üben nicht stören
  }
}

/** Ton zu einem Zug in Schachschreibweise; Schach und Rochade klingen wie bei Lichess wie ein normaler Zug */
export const moveSound = (san: string): MoveSound => (san.includes('x') ? 'capture' : 'move');

/** Ton zu einer neuen Meldung: gut = richtig, schlecht = falsch */
export function useMsgCue(msg: { tone: string } | null | undefined): void {
  useEffect(() => {
    if (msg?.tone === 'bad') play('wrong');
    else if (msg?.tone === 'good') play('right');
  }, [msg]);
}
