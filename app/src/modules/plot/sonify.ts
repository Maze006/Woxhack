/**
 * Sonification player (plan.md §6.3). x → time, y → pitch on a log scale (220–880 Hz),
 * x → stereo pan, one timbre per series, gridline ticks and chimes at max / min / zero
 * crossings / series crossings. Uses only the AudioContext from `ctx.audio()`.
 *
 * Every gain change is ramped (no clicks), and starting any new sound fades out the old one.
 * A tiny store publishes the playback / audio-cursor position so the View can draw a cursor.
 */
import type { AppContext } from '../../core/module';
import type { SonifyMarker, SonifySpec } from '../../core/navnode';
import { interpolate, type XY } from './stats';

export const F_LOW = 220;
export const F_HIGH = 880;
export const DEFAULT_MS = 4000;
const FADE = 0.04;
const GAP = 0.3;
const MAX_EVENTS = 600;

export const TIMBRES: ReadonlyArray<{ type: OscillatorType; level: number; lowpass?: number }> = [
  { type: 'triangle', level: 0.22 },
  { type: 'square', level: 0.07, lowpass: 1800 },
  { type: 'sawtooth', level: 0.08, lowpass: 2200 },
  { type: 'sine', level: 0.25 },
];

/** y → frequency: log scale between F_LOW and F_HIGH. Flat ranges sit in the middle. */
export function pitchFor(y: number, yRange: [number, number]): number {
  const [lo, hi] = yRange;
  const t = hi > lo ? Math.min(1, Math.max(0, (y - lo) / (hi - lo))) : 0.5;
  return F_LOW * Math.pow(F_HIGH / F_LOW, t);
}

/** x → stereo pan in [-0.9, 0.9]. */
export function panFor(x: number, xRange: [number, number]): number {
  const [lo, hi] = xRange;
  if (!(hi > lo)) return 0;
  return -0.9 + 1.8 * Math.min(1, Math.max(0, (x - lo) / (hi - lo)));
}

/** Evenly thin points for automation (keeps first and last). */
function thin(points: readonly XY[], max: number): XY[] {
  if (points.length <= max) return [...points];
  const out: XY[] = [];
  for (let i = 0; i < max; i++) out.push(points[Math.round((i * (points.length - 1)) / (max - 1))]);
  return out;
}

// ---------------------------------------------------------------------------
// Store for the View's cursor
// ---------------------------------------------------------------------------

export interface PlaybackState {
  /** True while a sonification is playing. */
  playing: boolean;
  /** Current cursor position (during playback, or the audio cursor's point), or null. */
  x: number | null;
  y: number | null;
  /** Name of the series under the cursor. */
  series: string | null;
  source: 'play' | 'cursor' | null;
}

let state: PlaybackState = { playing: false, x: null, y: null, series: null, source: null };
const listeners = new Set<() => void>();

export function getPlaybackState(): PlaybackState {
  return state;
}
export function subscribePlayback(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export function setPlaybackState(next: Partial<PlaybackState>): void {
  state = { ...state, ...next };
  for (const l of listeners) l();
}

// ---------------------------------------------------------------------------
// Player
// ---------------------------------------------------------------------------

interface Lane {
  name: string;
  t0: number;
  t1: number;
  points: XY[];
}

export interface PlayOptions {
  /** Several series: one after another (default) or together. */
  mode?: 'sequence' | 'together';
  /** Timbre index for each entry of spec.series, so every series keeps its own voice. */
  timbres?: number[];
  /** An audio-cursor tone: the cursor position stays on screen after the tone ends. */
  cursor?: boolean;
}

function reducedMotion(): boolean {
  try {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

class Player {
  private ac: AudioContext | null = null;
  private master: GainNode | null = null;
  private sources: AudioScheduledSourceNode[] = [];
  private lanes: Lane[] = [];
  private endAt = 0;
  private frame: number | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastPublish = 0;
  private source: 'play' | 'cursor' = 'play';
  private release: (() => void) | null = null;

  /** Called once when the current sound ends or is stopped. */
  onDone(fn: () => void): void {
    this.release = fn;
  }

  private done(): void {
    const fn = this.release;
    this.release = null;
    fn?.();
  }

  /** Play a spec. Returns the total length in seconds. */
  play(ac: AudioContext, spec: SonifySpec, opts: PlayOptions = {}): number {
    this.stop();
    if (ac.state === 'suspended') void ac.resume();
    this.ac = ac;
    const master = ac.createGain();
    master.gain.setValueAtTime(0.9, ac.currentTime);
    master.connect(ac.destination);
    this.master = master;

    const series = spec.series
      .map((s, j) => ({ ...s, timbre: opts.timbres?.[j] ?? j }))
      .filter((s) => s.points.length > 0);
    const k = series.length;
    if (k === 0) return 0;
    const together = opts.mode === 'together' || k === 1;
    const total = (spec.durationMs ?? DEFAULT_MS * (together ? 1 : k)) / 1000;
    const per = together ? total : Math.max(0.3, (total - GAP * (k - 1)) / k);
    const start = ac.currentTime + 0.05;
    const yRange = spec.yRange;
    const xRange = spec.xRange;
    const markers = spec.markers ?? [];
    this.lanes = [];

    series.forEach((s, j) => {
      const t0 = together ? start : start + j * (per + GAP);
      const pts = thin(s.points, MAX_EVENTS);
      const single = pts.length === 1 || pts[pts.length - 1][0] === pts[0][0];
      const dur = single ? Math.min(per, 0.4) : per;
      const t1 = t0 + dur;
      const timbre = TIMBRES[s.timbre % TIMBRES.length];
      const osc = ac.createOscillator();
      osc.type = timbre.type;
      const g = ac.createGain();
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(timbre.level, t0 + 0.03);
      g.gain.setValueAtTime(timbre.level, Math.max(t0 + 0.03, t1 - FADE));
      g.gain.linearRampToValueAtTime(0, t1);
      let tail: AudioNode = g;
      if (timbre.lowpass) {
        const f = ac.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.setValueAtTime(timbre.lowpass, t0);
        osc.connect(f);
        f.connect(g);
      } else osc.connect(g);
      const panner = typeof ac.createStereoPanner === 'function' ? ac.createStereoPanner() : null;
      if (panner) {
        g.connect(panner);
        tail = panner;
      }
      tail.connect(master);

      const px0 = pts[0][0];
      const px1 = pts[pts.length - 1][0];
      const timeOf = (x: number) => (single ? t0 : t0 + ((x - px0) / (px1 - px0)) * dur);
      osc.frequency.setValueAtTime(pitchFor(pts[0][1], yRange), t0);
      if (!single) {
        let last = t0;
        for (let i = 1; i < pts.length; i++) {
          const t = timeOf(pts[i][0]);
          if (t <= last) continue;
          osc.frequency.exponentialRampToValueAtTime(pitchFor(pts[i][1], yRange), t);
          last = t;
        }
      }
      if (panner) {
        panner.pan.setValueAtTime(panFor(px0, xRange), t0);
        if (!single) panner.pan.linearRampToValueAtTime(panFor(px1, xRange), t1);
      }
      osc.start(t0);
      osc.stop(t1 + 0.05);
      this.sources.push(osc);
      this.lanes.push({ name: s.name, t0, t1, points: s.points });

      if (!single) {
        const yr = yRange[1] - yRange[0];
        for (const mk of markers) {
          if (mk.x < px0 || mk.x > px1) continue;
          // In a sequence, value markers belong to the series that passes through them.
          const own = together || mk.kind === 'gridline' || mk.kind === 'crossing' || Math.abs(interpolate(s.points, mk.x) - mk.y) <= 0.02 * (yr || 1);
          if (!own || (together && j > 0 && mk.kind === 'gridline')) continue;
          if (together && j > 0 && mk.kind === 'crossing') continue;
          this.chime(ac, master, timeOf(mk.x), mk.kind, panFor(mk.x, xRange));
        }
      }
    });
    this.endAt = Math.max(...this.lanes.map((l) => l.t1));
    this.source = opts.cursor ? 'cursor' : 'play';
    this.lastPublish = 0;
    setPlaybackState({ playing: true, source: this.source });
    this.tick();
    return this.endAt - ac.currentTime;
  }

  /** Short sounds for markers. */
  private chime(ac: AudioContext, dest: AudioNode, t: number, kind: SonifyMarker['kind'], pan: number): void {
    const spec: Record<SonifyMarker['kind'], { freqs: number[]; type: OscillatorType; level: number; len: number }> = {
      gridline: { freqs: [1600], type: 'sine', level: 0.04, len: 0.03 },
      max: { freqs: [1318.5, 1975.5], type: 'sine', level: 0.09, len: 0.35 },
      min: { freqs: [329.6, 246.9], type: 'sine', level: 0.12, len: 0.35 },
      zero: { freqs: [880], type: 'triangle', level: 0.08, len: 0.08 },
      crossing: { freqs: [1046.5, 1318.5], type: 'sine', level: 0.08, len: 0.25 },
    };
    const c = spec[kind];
    const g = ac.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(c.level, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + c.len);
    let tail: AudioNode = g;
    if (typeof ac.createStereoPanner === 'function') {
      const p = ac.createStereoPanner();
      p.pan.setValueAtTime(pan, t);
      g.connect(p);
      tail = p;
    }
    tail.connect(dest);
    for (const f of c.freqs) {
      const o = ac.createOscillator();
      o.type = c.type;
      o.frequency.setValueAtTime(f, t);
      o.connect(g);
      o.start(t);
      o.stop(t + c.len + 0.02);
      this.sources.push(o);
    }
  }

  /** Publish the cursor position while playing. */
  private tick = (): void => {
    this.cancelTick();
    const ac = this.ac;
    if (!ac || !this.master) return;
    const now = ac.currentTime;
    if (now >= this.endAt) {
      this.finish();
      return;
    }
    const slow = reducedMotion();
    const wall = Date.now();
    if (!slow || wall - this.lastPublish >= 250) {
      this.lastPublish = wall;
      const lane = this.lanes.find((l) => now >= l.t0 && now <= l.t1) ?? null;
      if (lane) {
        const px0 = lane.points[0][0];
        const px1 = lane.points[lane.points.length - 1][0];
        const f = lane.t1 > lane.t0 ? (now - lane.t0) / (lane.t1 - lane.t0) : 0;
        const x = px0 + f * (px1 - px0);
        setPlaybackState({ playing: true, source: this.source, x, y: interpolate(lane.points, x), series: lane.name });
      }
    }
    const frames = typeof requestAnimationFrame === 'function';
    if (frames) this.frame = requestAnimationFrame(this.tick);
    // Hidden pages get no animation frames; the timer still moves on and ends the playback there.
    this.timer = setTimeout(this.tick, frames ? 250 : 50);
  };

  private finish(): void {
    this.cancelTick();
    const master = this.master;
    this.master = null;
    this.sources = [];
    if (master) setTimeout(() => master.disconnect(), 100);
    if (this.source === 'cursor') setPlaybackState({ playing: false });
    else setPlaybackState({ playing: false, source: null, x: null, y: null, series: null });
    this.done();
  }

  private cancelTick(): void {
    if (this.frame !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.frame);
    if (this.timer !== null) clearTimeout(this.timer);
    this.frame = null;
    this.timer = null;
  }

  /** Fade out and stop everything this player started. Safe to call any time. */
  stop(): void {
    this.cancelTick();
    const ac = this.ac;
    const master = this.master;
    if (ac && master) {
      const now = ac.currentTime;
      const g = master.gain;
      g.cancelScheduledValues(now);
      g.setValueAtTime(g.value, now);
      g.linearRampToValueAtTime(0, now + FADE);
      for (const s of this.sources) {
        try {
          s.stop(now + FADE + 0.02);
        } catch {
          // already stopped
        }
      }
      setTimeout(() => master.disconnect(), (FADE + 0.1) * 1000);
    }
    this.master = null;
    this.sources = [];
    this.lanes = [];
    if (state.playing || state.x !== null) setPlaybackState({ playing: false, source: null, x: null, y: null, series: null });
    this.done();
  }

  isPlaying(): boolean {
    return this.master !== null;
  }
}

export const player = new Player();

/**
 * Listen for the core's "stop everything" key for as long as our sound is playing. (The View also
 * subscribes while it is mounted; this covers playback started while no View is shown.)
 */
function hookStopAll(ctx: AppContext): void {
  if (typeof ctx.onStopAll === 'function') player.onDone(ctx.onStopAll(() => player.stop()));
}

/** Play a spec through the app's AudioContext. */
export function playSpec(ctx: AppContext, spec: SonifySpec, opts: PlayOptions = {}): number {
  const seconds = player.play(ctx.audio(), spec, opts);
  if (seconds > 0) hookStopAll(ctx);
  return seconds;
}

/** One short tone for the audio cursor; the View shows the cursor at the point. */
export function playPoint(ctx: AppContext, x: number, y: number, series: string, xRange: [number, number], yRange: [number, number], timbre = 0): void {
  playSpec(ctx, { series: [{ name: series, points: [[x, y]] }], xRange, yRange, durationMs: 300 }, { timbres: [timbre], cursor: true });
  setPlaybackState({ playing: true, source: 'cursor', x, y, series });
}

export function stopPlayback(): void {
  player.stop();
}
