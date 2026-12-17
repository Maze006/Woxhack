/**
 * Earcons: short, distinct UI sounds (plan.md §6.1). Synthesised with Web Audio, no files.
 */
import type { EarconName } from './module';
import { audioSupported, getAudioContext } from './audio';

interface Tone {
  freq: number;
  /** Frequency at the end (glide). */
  to?: number;
  start: number;
  dur: number;
  type?: OscillatorType;
  gain?: number;
}

const SOUNDS: Record<EarconName, Tone[]> = {
  // rising: going into children
  enter: [{ freq: 520, to: 780, start: 0, dur: 0.09, type: 'sine' }],
  // falling: back to parent
  exit: [{ freq: 780, to: 520, start: 0, dur: 0.09, type: 'sine' }],
  // soft click: first/last sibling, can't go further
  edge: [{ freq: 1800, start: 0, dur: 0.025, type: 'triangle', gain: 0.6 }],
  // buzz: invalid move / error
  error: [
    { freq: 140, start: 0, dur: 0.12, type: 'sawtooth', gain: 0.45 },
    { freq: 120, start: 0.13, dur: 0.12, type: 'sawtooth', gain: 0.45 },
  ],
  // two-note hop: jumped along a link
  jump: [
    { freq: 660, start: 0, dur: 0.06, type: 'triangle' },
    { freq: 990, start: 0.07, dur: 0.08, type: 'triangle' },
  ],
  // major arpeggio: success / accepted
  success: [
    { freq: 523.25, start: 0, dur: 0.09, type: 'sine' },
    { freq: 659.25, start: 0.09, dur: 0.09, type: 'sine' },
    { freq: 783.99, start: 0.18, dur: 0.16, type: 'sine' },
  ],
  // tick: one simulation step / gridline
  tick: [{ freq: 1200, start: 0, dur: 0.02, type: 'square', gain: 0.25 }],
};

export class Earcons {
  enabled = true;
  volume = 0.4;

  play(name: EarconName): void {
    if (!this.enabled || this.volume <= 0 || !audioSupported()) return;
    let ac: AudioContext;
    try {
      ac = getAudioContext();
    } catch {
      return;
    }
    const t0 = ac.currentTime + 0.005;
    for (const tone of SOUNDS[name]) {
      const osc = ac.createOscillator();
      const g = ac.createGain();
      osc.type = tone.type ?? 'sine';
      osc.frequency.setValueAtTime(tone.freq, t0 + tone.start);
      if (tone.to) osc.frequency.exponentialRampToValueAtTime(tone.to, t0 + tone.start + tone.dur);
      const peak = this.volume * (tone.gain ?? 1) * 0.5;
      // Short attack/release ramps: no clicks.
      g.gain.setValueAtTime(0.0001, t0 + tone.start);
      g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t0 + tone.start + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + tone.start + tone.dur);
      osc.connect(g).connect(ac.destination);
      osc.start(t0 + tone.start);
      osc.stop(t0 + tone.start + tone.dur + 0.02);
    }
  }
}
