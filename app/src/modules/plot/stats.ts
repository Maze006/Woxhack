/**
 * Pure analysis of plot series (plan.md §6.3). No DOM, no audio, no randomness: the same input
 * always gives the same description. Every function here is unit-tested in stats.test.ts.
 *
 * Conventions: a series is an array of [x, y] pairs, finite, sorted by x ascending.
 */

export type XY = [number, number];

// ---------------------------------------------------------------------------
// Basic statistics
// ---------------------------------------------------------------------------

export function mean(a: readonly number[]): number {
  if (a.length === 0) return NaN;
  let s = 0;
  for (const v of a) s += v;
  return s / a.length;
}

export function stdDev(a: readonly number[]): number {
  if (a.length < 2) return 0;
  const m = mean(a);
  let s = 0;
  for (const v of a) s += (v - m) ** 2;
  return Math.sqrt(s / a.length);
}

/** Quantile of an already-sorted array, linear interpolation between ranks (R type 7). */
export function quantile(sorted: readonly number[], q: number): number {
  const n = sorted.length;
  if (n === 0) return NaN;
  if (n === 1) return sorted[0];
  const pos = (n - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export function median(a: readonly number[]): number {
  return quantile([...a].sort((p, q) => p - q), 0.5);
}

// ---------------------------------------------------------------------------
// Least squares
// ---------------------------------------------------------------------------

/** Solve A·x = b (A is k×k) by Gaussian elimination with partial pivoting; null if singular. */
export function solveLinear(A: number[][], b: number[]): number[] | null {
  const k = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  let scale = 0;
  for (const row of A) for (const v of row) scale = Math.max(scale, Math.abs(v));
  if (scale === 0) return null;
  for (let c = 0; c < k; c++) {
    let p = c;
    for (let r = c + 1; r < k; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-11 * scale) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < k; r++) {
      const f = M[r][c] / M[c][c];
      for (let j = c; j <= k; j++) M[r][j] -= f * M[c][j];
    }
  }
  const x = new Array<number>(k).fill(0);
  for (let r = k - 1; r >= 0; r--) {
    let s = M[r][k];
    for (let j = r + 1; j < k; j++) s -= M[r][j] * x[j];
    x[r] = s / M[r][r];
  }
  return x.every(Number.isFinite) ? x : null;
}

/** Least-squares fit of y on the given basis columns. Returns coefficients and the residual sum of squares. */
export function leastSquares(cols: number[][], y: readonly number[]): { coef: number[]; sse: number } | null {
  const k = cols.length;
  const n = y.length;
  const XtX: number[][] = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  const Xty = new Array<number>(k).fill(0);
  for (let i = 0; i < k; i++) {
    for (let j = i; j < k; j++) {
      let s = 0;
      for (let t = 0; t < n; t++) s += cols[i][t] * cols[j][t];
      XtX[i][j] = s;
      XtX[j][i] = s;
    }
    let s = 0;
    for (let t = 0; t < n; t++) s += cols[i][t] * y[t];
    Xty[i] = s;
  }
  const coef = solveLinear(XtX, Xty);
  if (!coef) return null;
  let sse = 0;
  for (let t = 0; t < n; t++) {
    let f = 0;
    for (let i = 0; i < k; i++) f += coef[i] * cols[i][t];
    sse += (y[t] - f) ** 2;
  }
  return { coef, sse };
}

function totalSS(y: readonly number[]): number {
  const m = mean(y);
  let s = 0;
  for (const v of y) s += (v - m) ** 2;
  return s;
}

function r2From(sse: number, sst: number): number {
  if (sst <= 0) return sse <= 1e-12 ? 1 : 0;
  return Math.max(0, 1 - sse / sst);
}

/** Golden-section search for the minimum of f on [a, b]. */
export function minimize1d(f: (v: number) => number, a: number, b: number, iters = 40): { x: number; f: number } {
  const g = (Math.sqrt(5) - 1) / 2;
  let c = b - g * (b - a);
  let d = a + g * (b - a);
  let fc = f(c);
  let fd = f(d);
  for (let i = 0; i < iters; i++) {
    if (fc < fd) {
      b = d;
      d = c;
      fd = fc;
      c = b - g * (b - a);
      fc = f(c);
    } else {
      a = c;
      c = d;
      fc = fd;
      d = a + g * (b - a);
      fd = f(d);
    }
  }
  return fc < fd ? { x: c, f: fc } : { x: d, f: fd };
}

/** x rescaled to u in [-1, 1] so fits stay well conditioned. */
interface Scaled {
  u: number[];
  mid: number;
  half: number;
}
function scaleX(xs: readonly number[]): Scaled {
  const lo = xs[0];
  const hi = xs[xs.length - 1];
  const mid = (lo + hi) / 2;
  const half = (hi - lo) / 2 || 1;
  return { u: xs.map((x) => (x - mid) / half), mid, half };
}

// ---------------------------------------------------------------------------
// Model fits
// ---------------------------------------------------------------------------

export interface LinearFit {
  slope: number;
  intercept: number;
  r2: number;
}

export function linearRegression(xs: readonly number[], ys: readonly number[]): LinearFit | null {
  const n = xs.length;
  if (n < 2) return null;
  const mx = mean(xs);
  const my = mean(ys);
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxx += (xs[i] - mx) ** 2;
    sxy += (xs[i] - mx) * (ys[i] - my);
    syy += (ys[i] - my) ** 2;
  }
  if (sxx === 0) return null;
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  const sse = Math.max(0, syy - slope * sxy);
  return { slope, intercept, r2: r2From(sse, syy) };
}

export interface QuadFit {
  /** y = a·x² + b·x + c */
  a: number;
  b: number;
  c: number;
  /** x of the turning point of the parabola. */
  vertexX: number;
  r2: number;
}

export function quadraticFit(xs: readonly number[], ys: readonly number[]): QuadFit | null {
  if (xs.length < 4) return null;
  const { u, mid, half } = scaleX(xs);
  const fit = leastSquares([u.map(() => 1), u, u.map((v) => v * v)], ys);
  if (!fit) return null;
  const [c0, c1, c2] = fit.coef;
  const a = c2 / half ** 2;
  const b = c1 / half - (2 * c2 * mid) / half ** 2;
  const c = c0 - (c1 * mid) / half + (c2 * mid * mid) / half ** 2;
  return { a, b, c, vertexX: a !== 0 ? -b / (2 * a) : NaN, r2: r2From(fit.sse, totalSS(ys)) };
}

export interface ExpFit {
  /** y = c + a·e^(rate·x) */
  a: number;
  rate: number;
  c: number;
  r2: number;
}

/** Exponential with an offset (handles growth, decay, and charging curves that level off). */
export function exponentialFit(xs: readonly number[], ys: readonly number[]): ExpFit | null {
  if (xs.length < 5) return null;
  const { u, mid, half } = scaleX(xs);
  const ones = u.map(() => 1);
  const sseFor = (k: number): number => {
    const fit = leastSquares([ones, u.map((v) => Math.exp(k * v))], ys);
    return fit ? fit.sse : Infinity;
  };
  // Log-spaced grid of rates in both directions (u units).
  const grid: number[] = [];
  for (let i = 0; i < 30; i++) {
    const k = 0.05 * Math.pow(12 / 0.05, i / 29);
    grid.push(k, -k);
  }
  let bestK = NaN;
  let bestSse = Infinity;
  for (const k of grid) {
    const s = sseFor(k);
    if (s < bestSse) {
      bestSse = s;
      bestK = k;
    }
  }
  if (!Number.isFinite(bestSse)) return null;
  const sign = Math.sign(bestK);
  const ref = minimize1d((lk) => sseFor(sign * Math.exp(lk)), Math.log(Math.abs(bestK)) - 0.25, Math.log(Math.abs(bestK)) + 0.25, 30);
  const k = ref.f < bestSse ? sign * Math.exp(ref.x) : bestK;
  const fit = leastSquares([ones, u.map((v) => Math.exp(k * v))], ys);
  if (!fit) return null;
  const [c, aU] = fit.coef;
  const rate = k / half;
  return { a: aU * Math.exp(-k * mid / half), rate, c, r2: r2From(fit.sse, totalSS(ys)) };
}

export interface SinFit {
  period: number;
  amplitude: number;
  r2: number;
}

/** y = c + d·x + A·sin(ωx) + B·cos(ωx), searching ω near the given period. */
export function sinusoidFit(xs: readonly number[], ys: readonly number[], period0: number): SinFit | null {
  if (xs.length < 6 || !(period0 > 0)) return null;
  const { u, half } = scaleX(xs);
  const ones = u.map(() => 1);
  const fitAt = (w: number) =>
    leastSquares([ones, u, u.map((v) => Math.sin(w * v)), u.map((v) => Math.cos(w * v))], ys);
  const sseAt = (w: number) => fitAt(w)?.sse ?? Infinity;
  const w0 = (2 * Math.PI * half) / period0;
  const w = refineScale(sseAt, w0, 1.3, 13);
  const fit = fitAt(w);
  if (!fit) return null;
  return {
    period: (2 * Math.PI * half) / w,
    amplitude: Math.hypot(fit.coef[2], fit.coef[3]),
    r2: r2From(fit.sse, totalSS(ys)),
  };
}

export interface DampedFit {
  period: number;
  /** Amplitude ∝ e^(−decayRate·x). Positive = dying away, negative = growing. */
  decayRate: number;
  /** Amplitude at the end divided by amplitude at the start. */
  amplitudeRatio: number;
  r2: number;
}

/** y = c + e^(−λx)·(A·sin(ωx) + B·cos(ωx)). */
export function dampedFit(xs: readonly number[], ys: readonly number[], period0: number): DampedFit | null {
  if (xs.length < 8 || !(period0 > 0)) return null;
  const { u, half } = scaleX(xs);
  const ones = u.map(() => 1);
  const fitAt = (w: number, lam: number) => {
    const env = u.map((v) => Math.exp(-lam * v));
    return leastSquares([ones, u.map((v, i) => env[i] * Math.sin(w * v)), u.map((v, i) => env[i] * Math.cos(w * v))], ys);
  };
  const sseAt = (w: number, lam: number) => fitAt(w, lam)?.sse ?? Infinity;
  const w0 = (2 * Math.PI * half) / period0;
  let bestW = w0;
  let bestL = 0;
  let best = Infinity;
  for (let i = 0; i < 9; i++) {
    const w = w0 * Math.pow(1.2, (i - 4) / 4);
    for (let j = 0; j <= 36; j++) {
      const lam = -3 + (9 * j) / 36;
      const s = sseAt(w, lam);
      if (s < best) {
        best = s;
        bestW = w;
        bestL = lam;
      }
    }
  }
  if (!Number.isFinite(best)) return null;
  for (let round = 0; round < 2; round++) {
    const l = minimize1d((lam) => sseAt(bestW, lam), bestL - 0.25, bestL + 0.25, 25);
    if (l.f < best) {
      best = l.f;
      bestL = l.x;
    }
    const w = minimize1d((ww) => sseAt(ww, bestL), bestW * 0.97, bestW * 1.03, 25);
    if (w.f < best) {
      best = w.f;
      bestW = w.x;
    }
  }
  return {
    period: (2 * Math.PI * half) / bestW,
    decayRate: bestL / half,
    amplitudeRatio: Math.exp(-2 * bestL),
    r2: r2From(best, totalSS(ys)),
  };
}

/** Grid search a scale parameter in [v0/f, v0·f], then golden-section refine around the best. */
function refineScale(sse: (v: number) => number, v0: number, f: number, steps: number): number {
  let best = v0;
  let bestS = sse(v0);
  const vals: number[] = [];
  for (let i = 0; i < steps; i++) vals.push(v0 * Math.pow(f, (2 * i) / (steps - 1) - 1));
  for (const v of vals) {
    const s = sse(v);
    if (s < bestS) {
      bestS = s;
      best = v;
    }
  }
  const step = Math.pow(f, 2 / (steps - 1));
  const r = minimize1d(sse, best / step, best * step, 30);
  return r.f < bestS ? r.x : best;
}

// ---------------------------------------------------------------------------
// Noise, outliers
// ---------------------------------------------------------------------------

/**
 * Deviation of each interior point from the straight line through its two neighbours.
 * For a smooth curve this is tiny; for white noise of std σ its std is about 1.22σ.
 */
export function neighbourDeviations(xs: readonly number[], ys: readonly number[]): number[] {
  const d: number[] = [];
  for (let i = 1; i < ys.length - 1; i++) {
    const span = xs[i + 1] - xs[i - 1];
    const w = span > 0 ? (xs[i] - xs[i - 1]) / span : 0.5;
    d.push(ys[i] - (ys[i - 1] * (1 - w) + ys[i + 1] * w));
  }
  return d;
}

/**
 * Robust estimate of the noise standard deviation (median absolute deviation of the
 * neighbour deviations). Small samples (< 20 points) are assumed to be clean, curated values.
 */
export function estimateNoise(xs: readonly number[], ys: readonly number[]): number {
  if (ys.length < 20) return 0;
  const d = neighbourDeviations(xs, ys);
  const m = median(d);
  return (1.4826 * median(d.map((v) => Math.abs(v - m)))) / Math.sqrt(1.5);
}

export interface PointRef {
  index: number;
  x: number;
  y: number;
}

/**
 * Spikes: points far from the line through their neighbours. Uses Tukey's IQR fence (3 × IQR) on
 * the neighbour deviations, a floor of 10% of the y range so smooth peaks never count, and only
 * the most extreme point of each spike.
 */
export function findOutliers(xs: readonly number[], ys: readonly number[]): PointRef[] {
  const n = ys.length;
  if (n < 5) return [];
  const d = neighbourDeviations(xs, ys);
  const sorted = [...d].sort((a, b) => a - b);
  const q1 = quantile(sorted, 0.25);
  const q3 = quantile(sorted, 0.75);
  const iqr = q3 - q1;
  const lo = q1 - 3 * iqr;
  const hi = q3 + 3 * iqr;
  let yMin = Infinity;
  let yMax = -Infinity;
  for (const y of ys) {
    yMin = Math.min(yMin, y);
    yMax = Math.max(yMax, y);
  }
  const floor = 0.1 * (yMax - yMin);
  const med = quantile(sorted, 0.5);
  const out: PointRef[] = [];
  for (let k = 0; k < d.length; k++) {
    const v = d[k];
    if (!(v < lo || v > hi) || Math.abs(v - med) <= floor) continue;
    const prev = k > 0 ? Math.abs(d[k - 1]) : 0;
    const next = k < d.length - 1 ? Math.abs(d[k + 1]) : 0;
    if (Math.abs(v) < prev || Math.abs(v) < next) continue;
    const i = k + 1;
    out.push({ index: i, x: xs[i], y: ys[i] });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Shape features: turning points, flat runs, segments, zero crossings
// ---------------------------------------------------------------------------

export interface Extremum extends PointRef {
  kind: 'peak' | 'trough';
}

/**
 * Local peaks and troughs that rise or fall by at least `delta` on both sides
 * (hysteresis / "zigzag"), so jitter smaller than `delta` never makes a fake peak.
 * Endpoints are never turning points. The result alternates peak / trough.
 */
export function turningPoints(xs: readonly number[], ys: readonly number[], delta: number): Extremum[] {
  const n = ys.length;
  const out: Extremum[] = [];
  if (n < 3 || !(delta > 0)) return out;
  let dir = 0;
  let hi = 0;
  let lo = 0;
  for (let i = 1; i < n; i++) {
    const y = ys[i];
    if (dir === 0) {
      if (y > ys[hi]) hi = i;
      if (y < ys[lo]) lo = i;
      if (ys[hi] - ys[lo] >= delta) dir = lo < hi ? 1 : -1;
    } else if (dir === 1) {
      if (y > ys[hi]) hi = i;
      else if (ys[hi] - y >= delta) {
        out.push({ index: hi, x: xs[hi], y: ys[hi], kind: 'peak' });
        dir = -1;
        lo = i;
      }
    } else {
      if (y < ys[lo]) lo = i;
      else if (y - ys[lo] >= delta) {
        out.push({ index: lo, x: xs[lo], y: ys[lo], kind: 'trough' });
        dir = 1;
        hi = i;
      }
    }
  }
  return out;
}

/**
 * Stretches where the curve stays within a band of height `band` for at least `minLen` of x
 * (and at least 3 points). Returned as [startIndex, endIndex] pairs, merged where they overlap.
 */
export function flatRuns(xs: readonly number[], ys: readonly number[], band: number, minLen: number): Array<[number, number]> {
  const n = ys.length;
  const runs: Array<[number, number]> = [];
  if (n < 3) return runs;
  // Sliding window max/min with monotonic deques: far[i] = last j with max−min of ys[i..j] ≤ band.
  const maxQ: number[] = [];
  const minQ: number[] = [];
  let j = -1;
  for (let i = 0; i < n; i++) {
    if (j < i) {
      j = i;
      maxQ.length = 0;
      minQ.length = 0;
      maxQ.push(i);
      minQ.push(i);
    }
    while (j + 1 < n) {
      const y = ys[j + 1];
      const curMax = Math.max(ys[maxQ[0]], y);
      const curMin = Math.min(ys[minQ[0]], y);
      if (curMax - curMin > band) break;
      j++;
      while (maxQ.length && ys[maxQ[maxQ.length - 1]] <= y) maxQ.pop();
      maxQ.push(j);
      while (minQ.length && ys[minQ[minQ.length - 1]] >= y) minQ.pop();
      minQ.push(j);
    }
    if (j - i >= 2 && xs[j] - xs[i] >= minLen) {
      const last = runs[runs.length - 1];
      if (last && i <= last[1]) last[1] = Math.max(last[1], j);
      else runs.push([i, j]);
    }
    if (maxQ[0] === i) maxQ.shift();
    if (minQ[0] === i) minQ.shift();
  }
  return runs;
}

export interface Segment {
  i0: number;
  i1: number;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  direction: 'rising' | 'falling' | 'flat';
  /** Mean y over the segment (used to describe flat stretches). */
  yMean: number;
  /** Average slope (y1 − y0) / (x1 − x0). */
  slope: number;
}

export interface SegmentOptions {
  /** Minimum rise/fall for a turning point (see turningPoints). */
  delta: number;
  /** Band height for a flat stretch. */
  flatBand: number;
  /** Minimum x length of a flat stretch. */
  flatMinLen: number;
}

/**
 * Split a series into rising, falling and flat stretches. Boundaries are turning points
 * (hysteresis `delta`) and the ends of flat runs; tiny segments are merged into a neighbour and
 * neighbours with the same direction are joined.
 */
export function monotonicSegments(xs: readonly number[], ys: readonly number[], opts: SegmentOptions): Segment[] {
  const n = ys.length;
  if (n < 2) return [];
  const span = xs[n - 1] - xs[0];
  const pivots = turningPoints(xs, ys, opts.delta);
  const runs = flatRuns(xs, ys, opts.flatBand, opts.flatMinLen).filter(([a, b]) => {
    // A flat-looking top of a hill (the turning point is inside) only counts if it is long.
    const hasPivot = pivots.some((p) => p.index > a && p.index < b);
    return !hasPivot || xs[b] - xs[a] >= 0.25 * span;
  });
  const bounds = new Set<number>([0, n - 1]);
  for (const [a, b] of runs) {
    bounds.add(a);
    bounds.add(b);
  }
  for (const p of pivots) if (!runs.some(([a, b]) => p.index > a && p.index < b)) bounds.add(p.index);
  const idx = [...bounds].sort((a, b) => a - b);

  type Raw = { i0: number; i1: number; dir: Segment['direction'] };
  let segs: Raw[] = [];
  for (let k = 0; k + 1 < idx.length; k++) {
    const i0 = idx[k];
    const i1 = idx[k + 1];
    const inRun = runs.some(([a, b]) => a <= i0 && i1 <= b);
    const dy = ys[i1] - ys[i0];
    const dir: Segment['direction'] = inRun || Math.abs(dy) <= 0.5 * opts.delta ? 'flat' : dy > 0 ? 'rising' : 'falling';
    segs.push({ i0, i1, dir });
  }

  const joinSame = (list: Raw[]): Raw[] => {
    const out: Raw[] = [];
    for (const s of list) {
      const last = out[out.length - 1];
      if (last && last.dir === s.dir) last.i1 = s.i1;
      else out.push({ ...s });
    }
    return out;
  };
  segs = joinSame(segs);
  // Merge tiny segments (short and small) into the previous one (or the next, for the first).
  for (let guard = 0; guard < n && segs.length > 1; guard++) {
    const k = segs.findIndex(
      (s) => xs[s.i1] - xs[s.i0] < 0.03 * span && Math.abs(ys[s.i1] - ys[s.i0]) < opts.delta,
    );
    if (k < 0) break;
    if (k > 0) segs[k - 1].i1 = segs[k].i1;
    else segs[1].i0 = segs[0].i0;
    segs.splice(k, 1);
    // Re-derive directions of non-flat segments whose ends moved.
    for (const s of segs) {
      if (s.dir === 'flat') continue;
      const dy = ys[s.i1] - ys[s.i0];
      s.dir = Math.abs(dy) <= 0.5 * opts.delta ? 'flat' : dy > 0 ? 'rising' : 'falling';
    }
    segs = joinSame(segs);
  }

  return segs.map(({ i0, i1, dir }) => {
    let sum = 0;
    for (let i = i0; i <= i1; i++) sum += ys[i];
    const dx = xs[i1] - xs[i0];
    return {
      i0,
      i1,
      x0: xs[i0],
      x1: xs[i1],
      y0: ys[i0],
      y1: ys[i1],
      direction: dir,
      yMean: sum / (i1 - i0 + 1),
      slope: dx > 0 ? (ys[i1] - ys[i0]) / dx : 0,
    };
  });
}

export interface ZeroCrossing {
  /** Interpolated x where the curve crosses zero. */
  x: number;
  /** Index of the data point just before the crossing. */
  index: number;
  direction: 'up' | 'down';
}

/**
 * Where the series crosses y = 0, with hysteresis: it must reach ±eps on both sides, so jitter
 * around zero counts once. Touching zero at an end is not a crossing.
 */
export function zeroCrossings(xs: readonly number[], ys: readonly number[], eps: number): ZeroCrossing[] {
  const out: ZeroCrossing[] = [];
  const e = Math.max(eps, 0);
  let state = 0;
  let p = -1;
  for (let i = 0; i < ys.length; i++) {
    const y = ys[i];
    const s = y > e || (e === 0 && y > 0) ? 1 : y < -e || (e === 0 && y < 0) ? -1 : 0;
    if (s === 0) continue;
    if (state === 0 || s === state) {
      state = s;
      p = i;
      continue;
    }
    // Sign flipped between p and i: find the last raw sign change in that stretch.
    for (let k = i - 1; k >= p; k--) {
      const a = ys[k];
      const b = ys[k + 1];
      const changes = s > 0 ? a < 0 && b >= 0 : a > 0 && b <= 0;
      if (changes) {
        const x = b === a ? xs[k + 1] : xs[k] + ((0 - a) * (xs[k + 1] - xs[k])) / (b - a);
        out.push({ x, index: k, direction: s > 0 ? 'up' : 'down' });
        break;
      }
    }
    state = s;
    p = i;
  }
  return out;
}

/**
 * Period from the spacing of successive peaks and of successive troughs. `regular` is true when
 * the spacings agree (coefficient of variation < 0.25) and there are at least 2 of each.
 */
export function estimatePeriod(extrema: readonly Extremum[]): { period: number; regular: boolean } | null {
  const peaks = extrema.filter((e) => e.kind === 'peak');
  const troughs = extrema.filter((e) => e.kind === 'trough');
  const gaps: number[] = [];
  for (const list of [peaks, troughs]) for (let i = 1; i < list.length; i++) gaps.push(list[i].x - list[i - 1].x);
  if (gaps.length === 0) return null;
  const period = median(gaps);
  const cv = gaps.length > 1 ? stdDev(gaps) / mean(gaps) : 0;
  return { period, regular: peaks.length >= 2 && troughs.length >= 2 && cv < 0.25 };
}

// ---------------------------------------------------------------------------
// Shape guess
// ---------------------------------------------------------------------------

export type ShapeKind =
  | 'too-few-points'
  | 'constant'
  | 'linear'
  | 'quadratic'
  | 'exponential-growth'
  | 'exponential-decay'
  | 'periodic'
  | 'damped-oscillation'
  | 'growing-oscillation'
  | 'noisy'
  | 'irregular'
  | 'unordered';

export interface Fits {
  linear: LinearFit | null;
  quadratic: QuadFit | null;
  exponential: ExpFit | null;
  sinusoid: SinFit | null;
  damped: DampedFit | null;
}

export interface ShapeGuess {
  kind: ShapeKind;
  /** R² of the chosen model (null when no model applies). */
  r2: number | null;
  fits: Fits;
}

/** Thresholds, exported so tests and docs can refer to them. */
export const SHAPE = {
  /** A simple model must explain this much of the variance to be named. */
  goodFit: 0.9,
  /** An oscillation model must explain this much. */
  oscFit: 0.7,
  /** A more complex model must leave at most this fraction of the simpler model's error. */
  improve: 0.5,
  /** Noise std / data std above this (and no good fit) means "noisy". */
  noisyRatio: 0.3,
  /** Damped: amplitude at the end below this fraction of the start. */
  dampedRatio: 0.6,
};

const EMPTY_FITS: Fits = { linear: null, quadratic: null, exponential: null, sinusoid: null, damped: null };

export function guessShape(
  xs: readonly number[],
  ys: readonly number[],
  ctx: { extrema: readonly Extremum[]; noise: number },
): ShapeGuess {
  const n = ys.length;
  if (n < 3) return { kind: 'too-few-points', r2: null, fits: EMPTY_FITS };
  let lo = Infinity;
  let hi = -Infinity;
  for (const y of ys) {
    lo = Math.min(lo, y);
    hi = Math.max(hi, y);
  }
  if (hi - lo <= 1e-12 * Math.max(1, Math.abs(hi))) return { kind: 'constant', r2: 1, fits: EMPTY_FITS };

  const fx = decimate(xs, 1500);
  const fy = decimate(ys, 1500);
  const fits: Fits = {
    linear: linearRegression(fx, fy),
    quadratic: quadraticFit(fx, fy),
    exponential: exponentialFit(fx, fy),
    sinusoid: null,
    damped: null,
  };

  const per = estimatePeriod(ctx.extrema);
  if (per && per.regular) {
    fits.sinusoid = sinusoidFit(fx, fy, per.period);
    fits.damped = dampedFit(fx, fy, per.period);
    const s = fits.sinusoid?.r2 ?? 0;
    const d = fits.damped?.r2 ?? 0;
    if (Math.max(s, d) >= SHAPE.oscFit) {
      const ratio = fits.damped?.amplitudeRatio ?? 1;
      if (d >= s + 0.03 && ratio < SHAPE.dampedRatio) return { kind: 'damped-oscillation', r2: d, fits };
      if (d >= s + 0.03 && ratio > 1 / SHAPE.dampedRatio) return { kind: 'growing-oscillation', r2: d, fits };
      return { kind: 'periodic', r2: Math.max(s, d), fits };
    }
  }

  let kind: ShapeKind = 'linear';
  let r2 = fits.linear?.r2 ?? 0;
  const better = (cand: number) => 1 - cand < SHAPE.improve * (1 - r2) && cand - r2 > 0.005;
  if (fits.quadratic && better(fits.quadratic.r2)) {
    kind = 'quadratic';
    r2 = fits.quadratic.r2;
  }
  if (fits.exponential && better(fits.exponential.r2)) {
    kind = fits.exponential.rate > 0 ? 'exponential-growth' : 'exponential-decay';
    r2 = fits.exponential.r2;
  }
  if (r2 >= SHAPE.goodFit) return { kind, r2, fits };
  const sd = stdDev(ys);
  if (sd > 0 && ctx.noise / sd > SHAPE.noisyRatio) return { kind: 'noisy', r2: null, fits };
  return { kind: 'irregular', r2: null, fits };
}

/** Evenly thin a long array for model fitting (keeps the first and last values). */
export function decimate(a: readonly number[], max: number): number[] {
  if (a.length <= max) return [...a];
  const out: number[] = [];
  for (let i = 0; i < max; i++) out.push(a[Math.round((i * (a.length - 1)) / (max - 1))]);
  return out;
}

export function movingAverage(ys: readonly number[], window: number): number[] {
  const h = Math.floor(window / 2);
  const out: number[] = [];
  for (let i = 0; i < ys.length; i++) {
    const a = Math.max(0, i - h);
    const b = Math.min(ys.length - 1, i + h);
    let s = 0;
    for (let k = a; k <= b; k++) s += ys[k];
    out.push(s / (b - a + 1));
  }
  return out;
}

// ---------------------------------------------------------------------------
// One series, everything
// ---------------------------------------------------------------------------

export interface SeriesStats {
  n: number;
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  mean: number;
  first: PointRef;
  last: PointRef;
  /** Global maximum and minimum (first occurrence). */
  max: PointRef;
  min: PointRef;
  /** Local turning points, alternating; empty when the data is too noisy to name peaks. */
  extrema: Extremum[];
  peaks: Extremum[];
  troughs: Extremum[];
  zeroCrossings: ZeroCrossing[];
  segments: Segment[];
  regression: LinearFit | null;
  shape: ShapeGuess;
  /** Estimated period for periodic shapes, else null. */
  period: number | null;
  outliers: PointRef[];
  /** Estimated noise standard deviation. */
  noise: number;
  /** Minimum rise/fall used for peaks and segments. */
  tolerance: number;
  /** True when noise dominates: segments then describe a smoothed curve. */
  noisy: boolean;
}

export interface AnalyzeOptions {
  /** False for unordered categories (nominal bars): no segments, peaks, crossings or shape. */
  ordered?: boolean;
}

export function analyzeSeries(points: readonly XY[], opts: AnalyzeOptions = {}): SeriesStats {
  const ordered = opts.ordered ?? true;
  const n = points.length;
  if (n === 0) throw new Error('analyzeSeries needs at least one point');
  const xs = points.map((p) => p[0]);
  const rawY = points.map((p) => p[1]);

  let max: PointRef = { index: 0, x: xs[0], y: rawY[0] };
  let min: PointRef = { index: 0, x: xs[0], y: rawY[0] };
  for (let i = 1; i < n; i++) {
    if (rawY[i] > max.y) max = { index: i, x: xs[i], y: rawY[i] };
    if (rawY[i] < min.y) min = { index: i, x: xs[i], y: rawY[i] };
  }
  const base = {
    n,
    xMin: xs[0],
    xMax: xs[n - 1],
    yMin: min.y,
    yMax: max.y,
    mean: mean(rawY),
    first: { index: 0, x: xs[0], y: rawY[0] },
    last: { index: n - 1, x: xs[n - 1], y: rawY[n - 1] },
    max,
    min,
    regression: linearRegression(xs, rawY),
  };
  const yRange = max.y - min.y;

  if (!ordered) {
    return {
      ...base,
      extrema: [],
      peaks: [],
      troughs: [],
      zeroCrossings: [],
      segments: [],
      shape: { kind: 'unordered', r2: null, fits: EMPTY_FITS },
      period: null,
      outliers: [],
      noise: 0,
      tolerance: 0,
      noisy: false,
    };
  }

  // Spikes are reported, then replaced by their neighbours' line for the shape analysis.
  const outliers = findOutliers(xs, rawY);
  const clean = [...rawY];
  for (const o of outliers) {
    const i = o.index;
    const w = (xs[i] - xs[i - 1]) / (xs[i + 1] - xs[i - 1] || 1);
    clean[i] = clean[i - 1] * (1 - w) + clean[i + 1] * w;
  }

  const noise = estimateNoise(xs, clean);
  const sd = stdDev(clean);
  const noisy = n >= 20 && sd > 0 && noise / sd > SHAPE.noisyRatio;
  const work = noisy ? movingAverage(clean, oddAtLeast(Math.round(n / 15), 5)) : clean;
  const workNoise = noisy ? estimateNoise(xs, work) : noise;
  let wLo = Infinity;
  let wHi = -Infinity;
  for (const y of work) {
    wLo = Math.min(wLo, y);
    wHi = Math.max(wHi, y);
  }
  const R = wHi - wLo;
  const span = xs[n - 1] - xs[0];
  const tolerance = Math.min(Math.max(5 * workNoise, 0.05 * R), 0.5 * R);
  // "Level" means changing at under about a tenth of the average rate for 12% of the x range,
  // so a curve that merely starts slowly (free fall) still counts as rising.
  const flatBand = Math.min(Math.max(0.012 * R, 4.5 * workNoise), 0.15 * R, tolerance);

  const extrema = turningPoints(xs, work, tolerance);
  const segments = monotonicSegments(xs, work, { delta: tolerance, flatBand, flatMinLen: 0.12 * span });
  const zeroEps = Math.max(3 * noise, 0.01 * yRange);
  const shape = guessShape(xs, clean, { extrema, noise });
  let period: number | null = null;
  if (shape.kind === 'periodic' || shape.kind === 'damped-oscillation' || shape.kind === 'growing-oscillation') {
    const fitP = shape.kind === 'periodic' && (shape.fits.sinusoid?.r2 ?? 0) >= (shape.fits.damped?.r2 ?? 0)
      ? shape.fits.sinusoid?.period
      : shape.fits.damped?.period;
    period = fitP ?? estimatePeriod(extrema)?.period ?? null;
  }
  const named = noisy ? [] : extrema;
  return {
    ...base,
    extrema: named,
    peaks: named.filter((e) => e.kind === 'peak'),
    troughs: named.filter((e) => e.kind === 'trough'),
    zeroCrossings: zeroCrossings(xs, clean, zeroEps),
    segments,
    shape,
    period,
    outliers,
    noise,
    tolerance,
    noisy,
  };
}

function oddAtLeast(v: number, min: number): number {
  const w = Math.max(min, v);
  return w % 2 === 1 ? w : w + 1;
}

// ---------------------------------------------------------------------------
// Two series
// ---------------------------------------------------------------------------

/** Linear interpolation of a sorted series at x (clamped to the ends). */
export function interpolate(points: readonly XY[], x: number): number {
  const n = points.length;
  if (n === 0) return NaN;
  if (x <= points[0][0]) return points[0][1];
  if (x >= points[n - 1][0]) return points[n - 1][1];
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (points[mid][0] <= x) lo = mid;
    else hi = mid;
  }
  const [x0, y0] = points[lo];
  const [x1, y1] = points[hi];
  return x1 === x0 ? y0 : y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
}

export interface SeriesCrossing {
  x: number;
  /** Value of both series at the crossing. */
  y: number;
  /** Which series is above after the crossing. */
  above: 'a' | 'b';
}

export interface HigherRange {
  x0: number;
  x1: number;
  higher: 'a' | 'b' | 'equal';
  /** Mean of a − b over the range. */
  meanGap: number;
}

export interface Comparison {
  /** x range where both series have data; null if they don't overlap. */
  overlap: [number, number] | null;
  crossings: SeriesCrossing[];
  ranges: HigherRange[];
  /** Mean of a − b over the overlap. */
  meanDiff: number;
  /** Where |a − b| is largest. */
  maxGap: { x: number; gap: number } | null;
}

/** Crossings and "which is higher where" for two series, on the union of their x values. */
export function compareSeries(a: readonly XY[], b: readonly XY[]): Comparison {
  const empty: Comparison = { overlap: null, crossings: [], ranges: [], meanDiff: NaN, maxGap: null };
  if (a.length === 0 || b.length === 0) return empty;
  const x0 = Math.max(a[0][0], b[0][0]);
  const x1 = Math.min(a[a.length - 1][0], b[b.length - 1][0]);
  if (x1 < x0) return empty;
  const xsSet = new Set<number>([x0, x1]);
  for (const p of a) if (p[0] >= x0 && p[0] <= x1) xsSet.add(p[0]);
  for (const p of b) if (p[0] >= x0 && p[0] <= x1) xsSet.add(p[0]);
  const xs = [...xsSet].sort((p, q) => p - q);
  const d = xs.map((x) => interpolate(a, x) - interpolate(b, x));
  let yLo = Infinity;
  let yHi = -Infinity;
  for (const p of [...a, ...b]) {
    yLo = Math.min(yLo, p[1]);
    yHi = Math.max(yHi, p[1]);
  }
  const eps = 0.01 * (yHi - yLo);
  const zc = zeroCrossings(xs, d, eps);
  const crossings: SeriesCrossing[] = zc.map((z) => ({
    x: z.x,
    y: interpolate(a, z.x),
    above: z.direction === 'up' ? 'a' : 'b',
  }));

  const cuts = [x0, ...crossings.map((c) => c.x), x1];
  const ranges: HigherRange[] = [];
  for (let k = 0; k + 1 < cuts.length; k++) {
    const lo = cuts[k];
    const hi = cuts[k + 1];
    const inside = xs.map((x, i) => [x, d[i]] as const).filter(([x]) => x >= lo && x <= hi);
    const gaps = inside.length > 0 ? inside.map(([, g]) => g) : [interpolate(a, (lo + hi) / 2) - interpolate(b, (lo + hi) / 2)];
    const g = mean(gaps);
    ranges.push({ x0: lo, x1: hi, higher: Math.abs(g) <= eps ? 'equal' : g > 0 ? 'a' : 'b', meanGap: g });
  }
  let maxGap: Comparison['maxGap'] = null;
  for (let i = 0; i < xs.length; i++) if (!maxGap || Math.abs(d[i]) > Math.abs(maxGap.gap)) maxGap = { x: xs[i], gap: d[i] };
  return { overlap: [x0, x1], crossings, ranges, meanDiff: mean(d), maxGap };
}
