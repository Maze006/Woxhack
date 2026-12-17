import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SonifySpec } from '../../core/navnode';
import { getPlaybackState, panFor, pitchFor, player, playSpec, stopPlayback } from './sonify';
import { mockContext } from './test-mocks';

const spec: SonifySpec = {
  series: [
    { name: 'a', points: [[0, 0], [1, 5], [2, 10]] },
    { name: 'b', points: [[0, 10], [1, 5], [2, 0]] },
  ],
  xRange: [0, 2],
  yRange: [0, 10],
  markers: [
    { x: 1, y: 0, kind: 'gridline' },
    { x: 2, y: 10, kind: 'max' },
  ],
  durationMs: 4000,
};

afterEach(() => stopPlayback());

describe('mapping', () => {
  it('maps y to pitch on a log scale from 220 to 880 hertz', () => {
    expect(pitchFor(0, [0, 10])).toBe(220);
    expect(pitchFor(5, [0, 10])).toBeCloseTo(440);
    expect(pitchFor(10, [0, 10])).toBeCloseTo(880);
    expect(pitchFor(3, [3, 3])).toBeCloseTo(440);
    expect(pitchFor(-10, [-10, -2])).toBe(220);
  });
  it('pans from left to right with x', () => {
    expect(panFor(0, [0, 2])).toBeCloseTo(-0.9);
    expect(panFor(1, [0, 2])).toBeCloseTo(0);
    expect(panFor(2, [0, 2])).toBeCloseTo(0.9);
  });
});

describe('player', () => {
  it('plays each series with its own timbre, one after another', () => {
    const m = mockContext();
    const seconds = playSpec(m.ctx, { ...spec, markers: [] });
    expect(seconds).toBeGreaterThan(3.9);
    const [a, b] = m.audio.oscillators;
    expect(a.type).not.toBe(b.type);
    expect(b.startedAt!).toBeGreaterThan(a.stops[0]);
    expect(a.frequency.events.map((e) => e[1])).toEqual([220, expect.closeTo(440), expect.closeTo(880)]);
  });
  it('can play them together', () => {
    const m = mockContext();
    playSpec(m.ctx, { ...spec, markers: [] }, { mode: 'together' });
    const [a, b] = m.audio.oscillators;
    expect(a.startedAt).toBe(b.startedAt);
  });
  it('adds chimes for markers', () => {
    const m = mockContext();
    playSpec(m.ctx, spec);
    // 2 melodies, a gridline tick in each, and the two-note max chime for series a.
    expect(m.audio.oscillators).toHaveLength(2 + 2 + 2);
  });
  it('ramps every gain so nothing clicks', () => {
    const m = mockContext();
    playSpec(m.ctx, spec);
    for (const g of m.audio.gains.slice(1)) {
      expect(g.gain.events[0].slice(0, 2)).toEqual(['set', 0]);
      expect(g.gain.events.at(-1)![1]).toBeLessThan(0.001);
      expect(g.gain.events.at(-1)![0]).not.toBe('set');
    }
  });
  it('ends playback even when no animation frames arrive (hidden page)', () => {
    vi.useFakeTimers();
    vi.stubGlobal('requestAnimationFrame', () => 0);
    try {
      const m = mockContext();
      playSpec(m.ctx, spec);
      m.audio.currentTime = 10;
      vi.advanceTimersByTime(300);
      expect(player.isPlaying()).toBe(false);
      expect(getPlaybackState().playing).toBe(false);
      expect(m.listeners.size).toBe(0);
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
  it('fades out the old sound when a new one starts', () => {
    const m = mockContext();
    playSpec(m.ctx, spec);
    const oldMaster = m.audio.gains[0];
    const oldOsc = m.audio.oscillators[0];
    playSpec(m.ctx, spec);
    expect(oldMaster.gain.events.at(-1)).toEqual(['linear', 0, expect.closeTo(0.04)]);
    expect(oldOsc.stops.at(-1)).toBeLessThan(0.1);
  });
});

describe('stop everything (core onStopAll)', () => {
  it('stops playback with a ramp and then unsubscribes', () => {
    const m = mockContext();
    playSpec(m.ctx, spec);
    expect(player.isPlaying()).toBe(true);
    expect(getPlaybackState().playing).toBe(true);
    expect(m.listeners.size).toBe(1);
    const master = m.audio.gains[0];

    m.stopAll();

    expect(player.isPlaying()).toBe(false);
    expect(getPlaybackState()).toMatchObject({ playing: false, x: null });
    expect(master.gain.events.slice(-3).map((e) => e[0])).toEqual(['cancel', 'set', 'linear']);
    expect(master.gain.events.at(-1)![1]).toBe(0);
    for (const o of m.audio.oscillators) expect(o.stops.at(-1)).toBeLessThan(0.1);
    expect(m.listeners.size).toBe(0);
  });
  it('keeps only one subscription however often it plays', () => {
    const m = mockContext();
    for (let i = 0; i < 5; i++) playSpec(m.ctx, spec);
    expect(m.listeners.size).toBe(1);
    stopPlayback();
    expect(m.listeners.size).toBe(0);
  });
});
