/** Test doubles: a Web Audio context that records what was scheduled, and an AppContext. */
import type { AppContext } from '../../core/module';

export class MockParam {
  value = 0;
  /** [method, value, time] */
  events: Array<[string, number, number]> = [];
  setValueAtTime(v: number, t: number) {
    this.value = v;
    this.events.push(['set', v, t]);
    return this;
  }
  linearRampToValueAtTime(v: number, t: number) {
    this.events.push(['linear', v, t]);
    return this;
  }
  exponentialRampToValueAtTime(v: number, t: number) {
    this.events.push(['exp', v, t]);
    return this;
  }
  cancelScheduledValues(t: number) {
    this.events.push(['cancel', 0, t]);
    return this;
  }
}

export class MockNode {
  outputs: MockNode[] = [];
  connect(dest: MockNode) {
    this.outputs.push(dest);
    return dest;
  }
  disconnect() {
    this.outputs = [];
  }
}

export class MockOscillator extends MockNode {
  type = 'sine';
  frequency = new MockParam();
  startedAt: number | null = null;
  stops: number[] = [];
  start(t = 0) {
    this.startedAt = t;
  }
  stop(t = 0) {
    this.stops.push(t);
  }
}

export class MockGain extends MockNode {
  gain = new MockParam();
}

export class MockAudioContext {
  currentTime = 0;
  state = 'running';
  destination = new MockNode();
  oscillators: MockOscillator[] = [];
  gains: MockGain[] = [];
  createOscillator() {
    const o = new MockOscillator();
    this.oscillators.push(o);
    return o;
  }
  createGain() {
    const g = new MockGain();
    this.gains.push(g);
    return g;
  }
  createBiquadFilter() {
    return Object.assign(new MockNode(), { type: 'lowpass', frequency: new MockParam() });
  }
  createStereoPanner() {
    return Object.assign(new MockNode(), { pan: new MockParam() });
  }
  resume() {
    return Promise.resolve();
  }
}

export function mockContext() {
  const audio = new MockAudioContext();
  const spoken: string[] = [];
  const earcons: string[] = [];
  const listeners = new Set<() => void>();
  const ctx: AppContext = {
    speak: (t) => void spoken.push(t),
    speakQueued: (t) => void spoken.push(t),
    stopSpeech: () => {},
    earcon: (n) => void earcons.push(n),
    focus: () => {},
    audio: () => audio as unknown as AudioContext,
    onStopAll(l) {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
  };
  return {
    ctx,
    audio,
    spoken,
    earcons,
    listeners,
    /** What the core does on Ctrl or Ctrl+Shift+S. */
    stopAll: () => [...listeners].forEach((l) => l()),
  };
}
