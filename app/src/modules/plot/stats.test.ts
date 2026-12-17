import { describe, expect, it } from 'vitest';
import {
  analyzeSeries,
  compareSeries,
  estimatePeriod,
  findOutliers,
  interpolate,
  linearRegression,
  monotonicSegments,
  quadraticFit,
  quantile,
  turningPoints,
  zeroCrossings,
  type XY,
} from './stats';

/** Deterministic pseudo-random numbers in [-0.5, 0.5). */
function noise(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648 - 0.5;
  };
}

const sample = (n: number, x0: number, x1: number, f: (x: number) => number): XY[] =>
  Array.from({ length: n }, (_, i) => {
    const x = x0 + ((x1 - x0) * i) / (n - 1);
    return [x, f(x)];
  });
const xs = (p: XY[]) => p.map((q) => q[0]);
const ys = (p: XY[]) => p.map((q) => q[1]);

describe('basic statistics', () => {
  it('computes n, ranges, mean and the extremes with their positions', () => {
    const s = analyzeSeries([[0, 2], [1, 8], [2, -4], [3, 6]]);
    expect(s).toMatchObject({ n: 4, xMin: 0, xMax: 3, yMin: -4, yMax: 8, mean: 3 });
    expect(s.max).toEqual({ index: 1, x: 1, y: 8 });
    expect(s.min).toEqual({ index: 2, x: 2, y: -4 });
  });
  it('interpolates quantiles', () => {
    expect(quantile([1, 2, 3, 4], 0.25)).toBe(1.75);
    expect(quantile([5], 0.9)).toBe(5);
  });
  it('fits a straight line exactly', () => {
    const fit = linearRegression([0, 1, 2, 3], [1, 3, 5, 7]);
    expect(fit).toEqual({ slope: 2, intercept: 1, r2: 1 });
  });
  it('finds the vertex of a parabola', () => {
    const p = sample(21, 0, 10, (x) => -(x - 4) * (x - 4) + 9);
    const q = quadraticFit(xs(p), ys(p));
    expect(q?.vertexX).toBeCloseTo(4, 6);
    expect(q?.a).toBeCloseTo(-1, 6);
    expect(q?.r2).toBeCloseTo(1, 9);
  });
});

describe('peaks, troughs and segments', () => {
  it('ignores jitter smaller than the tolerance', () => {
    const rnd = noise(3);
    const p = sample(200, 0, 10, (x) => (x < 5 ? x : 10 - x) + rnd() * 0.2);
    const s = analyzeSeries(p);
    expect(s.peaks).toHaveLength(1);
    expect(s.peaks[0].x).toBeCloseTo(5, 0);
    expect(s.troughs).toHaveLength(0);
    expect(s.segments.map((g) => g.direction)).toEqual(['rising', 'falling']);
  });
  it('requires a real rise and fall for a turning point', () => {
    const x = [0, 1, 2, 3, 4];
    expect(turningPoints(x, [0, 1, 0.9, 2, 3], 0.5)).toEqual([]);
    expect(turningPoints(x, [0, 3, 1, 3, 0], 0.5).map((e) => e.kind)).toEqual(['peak', 'trough', 'peak']);
  });
  it('finds flat stretches between a rise and a fall', () => {
    const p = sample(91, 0, 90, (x) => (x < 30 ? x / 6 : x <= 60 ? 5 : (90 - x) / 6));
    const segs = monotonicSegments(xs(p), ys(p), { delta: 0.25, flatBand: 0.06, flatMinLen: 10 });
    expect(segs.map((g) => g.direction)).toEqual(['rising', 'flat', 'falling']);
    expect(segs[1].x0).toBeCloseTo(30, 0);
    expect(segs[1].x1).toBeCloseTo(60, 0);
  });
  it('merges tiny segments into their neighbour', () => {
    const y = [0, 1, 2, 3, 4, 3.9, 5, 6, 7, 8];
    const x = y.map((_, i) => i);
    expect(monotonicSegments(x, y, { delta: 0.5, flatBand: 0.01, flatMinLen: 2 })).toHaveLength(1);
  });
  it('calls a slow start rising, not level (free fall)', () => {
    const s = analyzeSeries(sample(16, 0, 3, (t) => 4.905 * t * t));
    expect(s.segments.map((g) => g.direction)).toEqual(['rising']);
  });
});

describe('zero crossings', () => {
  it('interpolates the crossing position and gives the direction', () => {
    expect(zeroCrossings([0, 1, 2], [-1, 3, -3], 0)).toEqual([
      { x: 0.25, index: 0, direction: 'up' },
      { x: 1.5, index: 1, direction: 'down' },
    ]);
  });
  it('counts jitter around zero once', () => {
    const z = zeroCrossings([0, 1, 2, 3, 4, 5], [-1, -0.01, 0.01, -0.01, 0.01, 1], 0.05);
    expect(z).toHaveLength(1);
    expect(z[0].direction).toBe('up');
  });
  it('does not count touching zero', () => {
    expect(zeroCrossings([0, 1, 2], [1, 0, 1], 0)).toEqual([]);
  });
});

describe('shape guess', () => {
  const kind = (p: XY[]) => analyzeSeries(p).shape.kind;
  it('names linear, quadratic and exponential curves', () => {
    expect(kind(sample(30, 0, 10, (x) => 3 * x + 2))).toBe('linear');
    expect(kind(sample(30, -5, 5, (x) => x * x))).toBe('quadratic');
    expect(kind(sample(30, 0, 30, (x) => 2 * Math.exp(0.15 * x)))).toBe('exponential-growth');
    expect(kind(sample(30, 0, 30, (x) => 100 * Math.exp(-0.2 * x)))).toBe('exponential-decay');
    expect(kind(sample(51, 0, 50, (x) => 5 * (1 - Math.exp(-x / 10))))).toBe('exponential-decay');
  });
  it('recognises a periodic wave and measures its period', () => {
    const s = analyzeSeries(sample(300, 0, 15, (x) => Math.sin((2 * Math.PI * x) / 3)));
    expect(s.shape.kind).toBe('periodic');
    expect(s.period).toBeCloseTo(3, 2);
    expect(s.peaks).toHaveLength(5);
  });
  it('tells damped and growing oscillations apart', () => {
    const damped = analyzeSeries(sample(300, 0, 12, (x) => Math.exp(-x / 4) * Math.cos(Math.PI * x)));
    expect(damped.shape.kind).toBe('damped-oscillation');
    expect(damped.period).toBeCloseTo(2, 2);
    expect(kind(sample(300, 0, 12, (x) => Math.exp(x / 5) * Math.cos(Math.PI * x)))).toBe('growing-oscillation');
  });
  it('calls random data noisy and does not name peaks in it', () => {
    const rnd = noise(11);
    const s = analyzeSeries(sample(200, 0, 199, () => rnd()));
    expect(s.shape.kind).toBe('noisy');
    expect(s.noisy).toBe(true);
    expect(s.peaks).toEqual([]);
  });
  it('still sees a line through moderate noise', () => {
    const rnd = noise(5);
    expect(kind(sample(200, 0, 100, (x) => x + rnd() * 7))).toBe('linear');
  });
  it('estimates the period from peak spacing', () => {
    const per = estimatePeriod(turningPoints([0, 1, 2, 3, 4, 5, 6, 7, 8], [0, 1, 0, 1, 0, 1, 0, 1, 0], 0.5));
    expect(per).toEqual({ period: 2, regular: true });
  });
});

describe('outliers', () => {
  it('reports a spike and keeps it out of the shape', () => {
    const p = sample(50, 0, 49, (x) => x * 0.1 + (x === 20 ? 5 : 0));
    expect(findOutliers(xs(p), ys(p))).toEqual([{ index: 20, x: 20, y: 7 }]);
    const s = analyzeSeries(p);
    expect(s.shape.kind).toBe('linear');
    expect(s.segments).toHaveLength(1);
  });
  it('does not report the smooth peak of a wave', () => {
    const p = sample(60, 0, 6, (x) => Math.sin(x * 2));
    expect(findOutliers(xs(p), ys(p))).toEqual([]);
  });
});

describe('edge cases', () => {
  it('handles a constant series', () => {
    const s = analyzeSeries([[0, 4], [1, 4], [2, 4], [3, 4]]);
    expect(s.shape.kind).toBe('constant');
    expect(s.segments.map((g) => g.direction)).toEqual(['flat']);
    expect(s.peaks).toEqual([]);
    expect(s.zeroCrossings).toEqual([]);
    expect(s.regression?.slope).toBe(0);
  });
  it('handles a single point', () => {
    const s = analyzeSeries([[2, 7]]);
    expect(s).toMatchObject({ n: 1, mean: 7, regression: null, segments: [], period: null });
    expect(s.shape.kind).toBe('too-few-points');
  });
  it('handles negative-only values', () => {
    const s = analyzeSeries([[0, -9], [1, -3], [2, -1], [3, -5]]);
    expect(s.max).toMatchObject({ x: 2, y: -1 });
    expect(s.min).toMatchObject({ x: 0, y: -9 });
    expect(s.zeroCrossings).toEqual([]);
    expect(s.segments.map((g) => g.direction)).toEqual(['rising', 'falling']);
  });
  it('gives only basic facts for unordered categories', () => {
    const s = analyzeSeries([[0, 3], [1, 9], [2, 1]], { ordered: false });
    expect(s.shape.kind).toBe('unordered');
    expect(s.segments).toEqual([]);
    expect(s.max.x).toBe(1);
  });
});

describe('comparing two series', () => {
  it('finds crossings and who is higher where', () => {
    const c = compareSeries([[0, 0], [10, 10]], [[0, 10], [10, 0]]);
    expect(c.crossings).toHaveLength(1);
    expect(c.crossings[0]).toMatchObject({ x: 5, y: 5, above: 'a' });
    expect(c.ranges.map((r) => [r.x0, r.x1, r.higher])).toEqual([[0, 5, 'b'], [5, 10, 'a']]);
  });
  it('compares series sampled at different x values over their overlap', () => {
    const c = compareSeries([[0, 1], [4, 1]], [[2, 3], [6, 3]]);
    expect(c.overlap).toEqual([2, 4]);
    expect(c.meanDiff).toBe(-2);
    expect(c.crossings).toEqual([]);
  });
  it('reports no overlap', () => {
    expect(compareSeries([[0, 1], [1, 1]], [[5, 1], [6, 1]]).overlap).toBeNull();
  });
  it('clamps interpolation to the ends', () => {
    expect(interpolate([[1, 10], [3, 30]], 0)).toBe(10);
    expect(interpolate([[1, 10], [3, 30]], 2)).toBe(20);
    expect(interpolate([[1, 10], [3, 30]], 9)).toBe(30);
  });
});
