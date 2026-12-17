/**
 * PlotModel + analysis → NavNode tree, overview first (plan.md §6.3):
 *   root → Axes (x, y) · Series (one per series → Segments · Key points · Data) · Comparison.
 * Every node carries the sonify spec for exactly the part it describes, a highlight id for the
 * View, and `meta` the View and the actions use (series index, index range, highlight shape).
 */
import { listJoin, ordinal, plural } from '../../core/format';
import { node, type NavNode, type NodeSpeech, type SonifyMarker, type SonifySpec } from '../../core/navnode';
import { KIND_NAMES, type PlotModel } from './model';
import { analyzeSeries, compareSeries, interpolate, type Comparison, type Extremum, type SeriesStats, type XY } from './stats';
import { categoryTicks, niceTicks } from './ticks';
import { sayNumber, sayQuantity, sayQuantityRange, type UnitInfo } from './units';

/** Default playback length for one whole series. */
export const SERIES_MS = 4000;
/** Raw data points per group in the Data branch. */
export const CHUNK = 20;

/** What the View draws for a node's highlight. */
export type Highlight =
  | { t: 'chart' }
  | { t: 'axis'; axis: 'x' | 'y' }
  | { t: 'series'; s: number }
  | { t: 'range'; s: number; i0: number; i1: number }
  | { t: 'point'; s: number; x: number; y: number }
  | { t: 'points'; s: number; pts: XY[] }
  | { t: 'band'; x0: number; x1: number }
  | { t: 'cross'; x: number; y: number };

export interface PlotNodeMeta {
  /** Series index for nodes inside a series (or the first series of a comparison). */
  series?: number;
  /** Inclusive data index range this node covers. */
  range?: [number, number];
  /** Data index of a single-point node. */
  index?: number;
  hl?: Highlight;
  /** How `p` plays several series: one after another, or together. */
  playMode?: 'sequence' | 'together';
}

export interface PairComparison {
  a: number;
  b: number;
  cmp: Comparison | null;
  /** Why the pair is not compared (different units). */
  reason?: string;
}

export interface PlotAnalysis {
  stats: SeriesStats[];
  comparisons: PairComparison[];
}

export function analyzePlot(model: PlotModel): PlotAnalysis {
  const ordered = !model.x.categories || model.x.ordered !== false;
  const stats = model.series.map((s) => analyzeSeries(s.points, { ordered }));
  const comparisons: PairComparison[] = [];
  const k = model.series.length;
  if (k > 1 && k <= 6) {
    for (let a = 0; a < k; a++) {
      for (let b = a + 1; b < k; b++) {
        const ua = model.series[a].unit?.symbol ?? '';
        const ub = model.series[b].unit?.symbol ?? '';
        if (ua !== ub) comparisons.push({ a, b, cmp: null, reason: 'they are measured in different units' });
        else comparisons.push({ a, b, cmp: compareSeries(model.series[a].points, model.series[b].points) });
      }
    }
  }
  return { stats, comparisons };
}

// ---------------------------------------------------------------------------
// Saying x and y
// ---------------------------------------------------------------------------

const MONTH_RE = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i;

class Say {
  readonly m: PlotModel;
  constructor(m: PlotModel) {
    this.m = m;
  }
  get cats(): string[] | undefined {
    return this.m.x.categories;
  }
  cat(i: number): string {
    const c = this.cats ?? [];
    return c[Math.max(0, Math.min(c.length - 1, Math.round(i)))] ?? sayNumber(i);
  }
  /** "2.5 seconds", "June", "between May and June". */
  x(v: number): string {
    if (this.cats) {
      const r = Math.round(v);
      if (Math.abs(v - r) < 0.05) return this.cat(r);
      return `between ${this.cat(Math.floor(v))} and ${this.cat(Math.ceil(v))}`;
    }
    return sayQuantity(v, this.m.x.unit);
  }
  /** "at 2.5 seconds", "in June", "at product A". */
  atX(v: number): string {
    const s = this.x(v);
    if (s.startsWith('between')) return s;
    if (this.cats) return MONTH_RE.test(s) || /^\d/.test(s) ? `in ${s}` : `at ${s}`;
    return `at ${s}`;
  }
  /** "0 to 10 seconds", "January to December". */
  xRange(a: number, b: number): string {
    if (this.cats) return `${this.cat(a)} to ${this.cat(b)}`;
    return sayQuantityRange(a, b, this.m.x.unit);
  }
  /** "between 0 and 2.5 seconds", "from January to May". */
  between(a: number, b: number): string {
    if (this.cats) return Math.round(a) === Math.round(b) ? this.atX(a) : `from ${this.cat(a)} to ${this.cat(b)}`;
    return `between ${sayQuantityRange(a, b, this.m.x.unit, 3, 'and')}`;
  }
  /** Same as between, but for spans cut at fractional crossings: whole categories inside. */
  span(a: number, b: number): string {
    if (!this.cats) return `from ${sayQuantityRange(a, b, this.m.x.unit)}`;
    const lo = Math.ceil(a - 0.05);
    const hi = Math.floor(b + 0.05);
    if (hi < lo) return `between ${this.cat(Math.floor(a))} and ${this.cat(Math.ceil(b))}`;
    if (hi === lo) return this.atX(lo);
    return `from ${this.cat(lo)} to ${this.cat(hi)}`;
  }
  y(v: number, unit?: UnitInfo): string {
    return sayQuantity(v, unit);
  }
  yPair(a: number, b: number, unit?: UnitInfo, joiner = 'to'): string {
    return sayQuantityRange(a, b, unit, 3, joiner);
  }
  /** "volts per second", or "" when units are missing. */
  rateUnit(unit?: UnitInfo): string {
    if (this.cats) return unit ? `${unit.many} per step` : 'per step';
    const xu = this.m.x.unit;
    if (unit && xu) return `${unit.many} per ${xu.one}`;
    if (unit) return `${unit.many} per unit of ${this.m.x.name}`;
    if (xu) return `per ${xu.one}`;
    return '';
  }
  /** "2 seconds", or "2 steps" / "2 months" for categories. */
  duration(v: number): string {
    if (this.cats) {
      const n = Math.round(v);
      return MONTH_RE.test(this.cats[0] ?? '') ? plural(n, 'month') : plural(n, 'step');
    }
    return this.m.x.unit ? sayQuantity(v, this.m.x.unit) : sayNumber(v);
  }
}

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function times(n: number): string {
  return n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`;
}

/** List at most `max` items, then "and N more". */
function listSome(items: string[], max = 6): string {
  if (items.length <= max) return listJoin(items);
  return `${items.slice(0, max).join(', ')} and ${items.length - max} more`;
}

// ---------------------------------------------------------------------------
// The tree
// ---------------------------------------------------------------------------

export function describePlot(model: PlotModel, analysis: PlotAnalysis = analyzePlot(model)): NavNode {
  return new Describer(model, analysis).root();
}

class Describer {
  readonly m: PlotModel;
  readonly a: PlotAnalysis;
  readonly say: Say;
  readonly xTicks: number[];
  readonly xMin: number;
  readonly xMax: number;
  readonly yRanges: Array<[number, number]>;

  constructor(m: PlotModel, a: PlotAnalysis) {
    this.m = m;
    this.a = a;
    this.say = new Say(m);
    this.xMin = Math.min(...a.stats.map((s) => s.xMin));
    this.xMax = Math.max(...a.stats.map((s) => s.xMax));
    this.xTicks = m.x.categories ? categoryTicks(m.x.categories.length) : niceTicks(this.xMin, this.xMax, 6);
    // Series measured in the same unit share one pitch scale, so they can be compared by ear.
    const sameUnit = new Set(m.series.map((s) => s.unit?.symbol ?? '')).size === 1;
    const gLo = Math.min(...a.stats.map((s) => s.yMin));
    const gHi = Math.max(...a.stats.map((s) => s.yMax));
    this.yRanges = a.stats.map((s) => (sameUnit ? [gLo, gHi] : [s.yMin, s.yMax]));
  }

  unit(i: number): UnitInfo | undefined {
    return this.m.series[i].unit ?? this.m.y.unit;
  }

  /** Subject for sentences about series i: "the voltage", "London's temperature", "the capacitor voltage". */
  subject(i: number): string {
    const name = this.m.series[i].name;
    const y = this.m.y.name;
    if (this.m.series.length === 1) return `the ${y}`;
    const generic = y === 'value' || y === listJoin(this.m.series.map((s) => s.name));
    if (generic) return name;
    if (name.toLowerCase().includes(y.toLowerCase())) return `the ${name}`;
    return `${name}'s ${y}`;
  }

  // ----- sonify specs ------------------------------------------------------

  markers(i: number, x0: number, x1: number): SonifyMarker[] {
    const st = this.a.stats[i];
    const [yLo] = this.yRanges[i];
    const inside = (x: number) => x >= x0 - 1e-12 && x <= x1 + 1e-12;
    const out: SonifyMarker[] = this.xTicks.filter(inside).map((x) => ({ x, y: yLo, kind: 'gridline' as const }));
    if (st.n > 1 && st.yMax > st.yMin) {
      if (inside(st.max.x)) out.push({ x: st.max.x, y: st.max.y, kind: 'max' });
      if (inside(st.min.x)) out.push({ x: st.min.x, y: st.min.y, kind: 'min' });
    }
    for (const z of st.zeroCrossings) if (inside(z.x)) out.push({ x: z.x, y: 0, kind: 'zero' });
    return out.sort((p, q) => p.x - q.x);
  }

  /** One series, optionally only data indices i0..i1. */
  seriesSpec(i: number, i0 = 0, i1 = this.m.series[i].points.length - 1): SonifySpec {
    const s = this.m.series[i];
    const st = this.a.stats[i];
    const whole = i0 === 0 && i1 === s.points.length - 1;
    const points = whole ? s.points : s.points.slice(i0, i1 + 1);
    const x0 = points[0][0];
    const x1 = points[points.length - 1][0];
    const frac = st.xMax > st.xMin ? (x1 - x0) / (st.xMax - st.xMin) : 1;
    return {
      series: [{ name: s.name, points }],
      xRange: [st.xMin, st.xMax],
      yRange: this.yRanges[i],
      markers: this.markers(i, x0, x1),
      durationMs: whole ? SERIES_MS : Math.max(700, Math.round(SERIES_MS * frac)),
    };
  }

  pointSpec(i: number, x: number, y: number): SonifySpec {
    const st = this.a.stats[i];
    return {
      series: [{ name: this.m.series[i].name, points: [[x, y]] }],
      xRange: [st.xMin, st.xMax],
      yRange: this.yRanges[i],
      durationMs: 400,
    };
  }

  /** Several series over [x0, x1] (whole range by default). */
  multiSpec(indices: number[], x0 = this.xMin, x1 = this.xMax, together = false): SonifySpec {
    const lo = Math.min(...indices.map((i) => this.yRanges[i][0]));
    const hi = Math.max(...indices.map((i) => this.yRanges[i][1]));
    const series = indices.map((i) => ({ name: this.m.series[i].name, points: sliceByX(this.m.series[i].points, x0, x1) }));
    const frac = this.xMax > this.xMin ? (x1 - x0) / (this.xMax - this.xMin) : 1;
    const markers: SonifyMarker[] = this.xTicks
      .filter((x) => x >= x0 && x <= x1)
      .map((x) => ({ x, y: lo, kind: 'gridline' as const }));
    for (const pc of this.a.comparisons) {
      if (!pc.cmp || !indices.includes(pc.a) || !indices.includes(pc.b)) continue;
      for (const c of pc.cmp.crossings) if (c.x >= x0 && c.x <= x1) markers.push({ x: c.x, y: c.y, kind: 'crossing' });
    }
    markers.sort((p, q) => p.x - q.x);
    const per = Math.max(700, Math.round(SERIES_MS * frac));
    return {
      series: series.filter((s) => s.points.length > 0),
      xRange: [this.xMin, this.xMax],
      yRange: [lo, hi],
      markers,
      durationMs: together ? per : per * indices.length,
    };
  }

  /** Spec for the x axis (steady tone moving left to right) or y axis (rising sweep). */
  axisSpec(axis: 'x' | 'y'): SonifySpec {
    const lo = Math.min(...this.yRanges.map((r) => r[0]));
    const hi = Math.max(...this.yRanges.map((r) => r[1]));
    const x0 = this.xMin;
    const x1 = this.xMax > x0 ? this.xMax : x0 + 1;
    if (axis === 'x') {
      return {
        series: [{ name: 'x axis', points: [[x0, (lo + hi) / 2], [x1, (lo + hi) / 2]] }],
        xRange: [x0, x1],
        yRange: [lo, hi],
        markers: this.xTicks.map((x) => ({ x, y: lo, kind: 'gridline' as const })),
        durationMs: 2500,
      };
    }
    const yTicks = hi > lo ? niceTicks(lo, hi, 6) : [];
    return {
      series: [{ name: 'y axis', points: [[x0, lo], [x1, hi]] }],
      xRange: [x0, x1],
      yRange: [lo, hi],
      markers: yTicks.map((y) => ({ x: x0 + ((y - lo) / (hi - lo)) * (x1 - x0), y, kind: 'gridline' as const })),
      durationMs: 2500,
    };
  }

  // ----- root --------------------------------------------------------------

  root(): NavNode {
    const m = this.m;
    const k = m.series.length;
    const kind = KIND_NAMES[m.kind];
    const seriesCount = plural(k, 'series', 'series');
    const xr = this.xRangeWords();
    const normal = `${kind} of ${m.y.name} against ${m.x.name}, ${seriesCount}, ${xr}.`;
    const yLo = Math.min(...this.a.stats.map((s) => s.yMin));
    const yHi = Math.max(...this.a.stats.map((s) => s.yMax));
    const yUnit = m.y.unit;
    const verboseParts = [
      m.title ? `${m.title}. ${normal}` : normal,
      k > 1 ? `The series are ${listJoin(m.series.map((s) => s.name))}.` : '',
      `${cap(m.y.name)} goes from ${this.say.yPair(yLo, yHi, yUnit)}.`,
      ...m.series.map((_, i) => `${cap(this.subject(i))}: ${this.shapePhrase(i)}.`),
    ].filter(Boolean);
    const children = [this.axesNode(), this.seriesGroup()];
    if (k > 1) children.push(this.comparisonNode());
    const label = m.title ? trimWords(m.title, 6) : trimWords(`${kind} of ${m.y.name}`, 6);
    return node({
      id: 'plot',
      kind: 'plot',
      label,
      speech: { brief: `${kind}, ${seriesCount}`, normal, verbose: verboseParts.join(' ') },
      summary: this.rootSummary(),
      children,
      sonify: k === 1 ? this.seriesSpec(0) : this.multiSpec(m.series.map((_, i) => i)),
      highlight: 'plot-chart',
      meta: { plot: m, hl: { t: 'chart' }, playMode: 'sequence', series: 0 } satisfies PlotNodeMeta & { plot: PlotModel },
    });
  }

  xRangeWords(): string {
    const m = this.m;
    if (m.x.categories && m.x.ordered === false) {
      const c = m.x.categories;
      return `${plural(c.length, 'category', 'categories')}: ${listSome(c, 8)}`;
    }
    if (this.xMax === this.xMin) return `${m.x.name} ${this.say.x(this.xMin)}`;
    return `${m.x.name} ${this.say.xRange(this.xMin, this.xMax)}`;
  }

  rootSummary(): string {
    const k = this.m.series.length;
    if (k === 1) return this.seriesSummary(0);
    const parts: string[] = [];
    if (k === 2) {
      const pc = this.a.comparisons[0];
      parts.push(this.pairSummary(pc));
    } else {
      const means = this.a.stats.map((s, i) => ({ i, mean: s.mean }));
      means.sort((p, q) => q.mean - p.mean);
      parts.push(`${cap(this.m.series[means[0].i].name)} is highest on average, and ${this.m.series[means[means.length - 1].i].name} is lowest.`);
    }
    for (let i = 0; i < k && i < 4; i++) parts.push(this.seriesSummary(i));
    return parts.join(' ');
  }

  // ----- axes --------------------------------------------------------------

  axesNode(): NavNode {
    const m = this.m;
    const xa = this.axisX();
    const ya = this.axisY();
    return node({
      id: 'axes',
      kind: 'axes',
      label: 'Axes',
      speech: {
        brief: 'Axes',
        normal: `Axes: ${m.x.name} across, ${m.y.name} up.`,
        verbose: `Axes. ${xa.speech.normal} ${ya.speech.normal}`,
      },
      summary: `Left to right shows ${m.x.name}. Higher up means a higher value of ${m.y.name}, and plays as a higher pitch.`,
      children: [xa, ya],
      sonify: this.axisSpec('y'),
      highlight: 'plot-chart',
      meta: { hl: { t: 'chart' } } satisfies PlotNodeMeta,
    });
  }

  axisX(): NavNode {
    const m = this.m;
    const cats = m.x.categories;
    const unitWords = m.x.unit ? ` in ${m.x.unit.many}` : '';
    let normal: string;
    let grid: string;
    if (cats) {
      normal = `x axis: ${m.x.name}, ${plural(cats.length, 'category', 'categories')}${m.x.ordered === false ? '' : `, from ${cats[0]} to ${cats[cats.length - 1]}`}.`;
      grid = `Labels: ${listSome(this.xTicks.map((t) => this.say.cat(t)), 12)}.`;
    } else {
      normal = `x axis: ${m.x.name}${unitWords}, from ${this.say.xRange(this.xMin, this.xMax)}.`;
      grid = this.xTicks.length ? `Gridlines at ${listSome(this.xTicks.map((t) => sayNumber(t)), 12)}.` : '';
    }
    return node({
      id: 'axis-x',
      kind: 'axis',
      label: `x axis: ${trimWords(m.x.name, 3)}`,
      speech: { brief: `x axis, ${m.x.name}`, normal, verbose: `${normal} ${grid}`.trim() },
      summary: `The x axis runs left to right and shows ${m.x.name}. When the plot plays as sound, left to right becomes earlier to later, and left ear to right ear.`,
      sonify: this.axisSpec('x'),
      highlight: 'plot-axis-x',
      meta: { hl: { t: 'axis', axis: 'x' } } satisfies PlotNodeMeta,
    });
  }

  axisY(): NavNode {
    const m = this.m;
    const lo = Math.min(...this.a.stats.map((s) => s.yMin));
    const hi = Math.max(...this.a.stats.map((s) => s.yMax));
    const unitWords = m.y.unit ? ` in ${m.y.unit.many}` : '';
    const normal = `y axis: ${m.y.name}${unitWords}, data from ${this.say.yPair(lo, hi, m.y.unit)}.`;
    const ticks = hi > lo ? niceTicks(lo, hi, 6) : [];
    const grid = ticks.length ? `Gridlines at ${listSome(ticks.map((t) => sayNumber(t)), 12)}.` : '';
    return node({
      id: 'axis-y',
      kind: 'axis',
      label: `y axis: ${trimWords(m.y.name, 3)}`,
      speech: { brief: `y axis, ${m.y.name}`, normal, verbose: `${normal} ${grid}`.trim() },
      summary: `The y axis runs bottom to top and shows ${m.y.name}. Higher values sound higher in pitch.`,
      sonify: this.axisSpec('y'),
      highlight: 'plot-axis-y',
      meta: { hl: { t: 'axis', axis: 'y' } } satisfies PlotNodeMeta,
    });
  }

  // ----- series ------------------------------------------------------------

  seriesGroup(): NavNode {
    const k = this.m.series.length;
    const names = this.m.series.map((s) => s.name);
    return node({
      id: 'series',
      kind: 'series-group',
      label: k === 1 ? 'Series' : `Series (${k})`,
      speech: {
        brief: plural(k, 'series', 'series'),
        normal: k === 1 ? `1 series: ${names[0]}.` : `${k} series: ${listJoin(names)}.`,
        verbose: `${k === 1 ? '1 series' : `${k} series`}. ${this.m.series.map((_, i) => `${cap(this.subject(i))}: ${this.shapePhrase(i)}.`).join(' ')}`,
      },
      summary: this.m.series.map((_, i) => this.seriesSummary(i)).join(' '),
      children: this.m.series.map((_, i) => this.seriesNode(i)),
      sonify: k === 1 ? this.seriesSpec(0) : this.multiSpec(this.m.series.map((_, i) => i)),
      highlight: 'plot-chart',
      meta: { hl: { t: 'chart' }, playMode: 'sequence', series: 0 } satisfies PlotNodeMeta,
    });
  }

  seriesNode(i: number): NavNode {
    const s = this.m.series[i];
    const st = this.a.stats[i];
    const u = this.unit(i);
    const say = this.say;
    const pts = plural(st.n, 'point');
    let normal: string;
    if (st.n === 1) {
      normal = `${s.name}: a single point, ${say.y(st.first.y, u)} ${say.atX(st.first.x)}.`;
    } else if (st.shape.kind === 'constant') {
      normal = `${s.name}: ${pts}, constant at ${say.y(st.first.y, u)}.`;
    } else {
      normal =
        `${s.name}: ${this.shapePhrase(i)}, ${pts}. ` +
        `Starts at ${say.y(st.first.y, u)} and ends at ${say.y(st.last.y, u)}; ` +
        `highest ${say.y(st.max.y, u)} ${say.atX(st.max.x)}, lowest ${say.y(st.min.y, u)} ${say.atX(st.min.x)}.`;
    }
    const extra: string[] = [];
    if (st.n > 1) extra.push(`The mean is ${say.y(st.mean, u)}.`);
    if (st.regression && st.n > 2 && st.shape.kind !== 'constant' && st.shape.kind !== 'unordered') {
      const rate = this.say.rateUnit(u);
      extra.push(`The straight-line trend is ${sayNumber(st.regression.slope)}${rate ? ` ${rate}` : ''}, with R squared ${sayNumber(st.regression.r2, 2)}.`);
    }
    if (st.period) extra.push(`It repeats about every ${say.duration(st.period)}.`);
    if (st.zeroCrossings.length) extra.push(`It crosses zero ${times(st.zeroCrossings.length)}.`);
    if (st.outliers.length) extra.push(`${cap(plural(st.outliers.length, 'outlier'))}.`);
    if (st.shape.r2 !== null && st.shape.kind !== 'constant') extra.push(`The ${st.shape.kind.replace(/-/g, ' ')} model fits with R squared ${sayNumber(st.shape.r2, 3)}.`);

    const children: NavNode[] = [];
    if (st.segments.length > 0) children.push(this.segmentsNode(i));
    children.push(this.keyPointsNode(i));
    children.push(this.dataNode(i));
    return node({
      id: `s${i}`,
      kind: 'series',
      label: trimWords(s.name, 6),
      speech: { brief: `Series ${s.name}`, normal, verbose: [normal, ...extra].join(' ') },
      summary: this.seriesSummary(i),
      children,
      sonify: this.seriesSpec(i),
      highlight: `plot-s${i}`,
      meta: { series: i, range: [0, st.n - 1], hl: { t: 'series', s: i } } satisfies PlotNodeMeta,
    });
  }

  /** Short technical phrase for the shape: "a damped oscillation that repeats about every 2 seconds". */
  shapePhrase(i: number): string {
    const st = this.a.stats[i];
    const u = this.unit(i);
    const f = st.shape.fits;
    const say = this.say;
    const every = st.period ? ` that repeats about every ${say.duration(st.period)}` : '';
    switch (st.shape.kind) {
      case 'too-few-points':
        return st.n === 1 ? 'a single point' : `only ${plural(st.n, 'point')}`;
      case 'constant':
        return `constant at ${say.y(st.first.y, u)}`;
      case 'linear': {
        const slope = f.linear?.slope ?? 0;
        const rate = say.rateUnit(u);
        return `a straight line ${slope >= 0 ? 'rising' : 'falling'} by ${sayNumber(Math.abs(slope))}${rate ? ` ${rate}` : ''}`;
      }
      case 'quadratic': {
        const q = f.quadratic;
        if (!q) return 'a curve';
        const inside = turnsInside(q.vertexX, st);
        if (inside) return q.a < 0 ? 'a curve shaped like a hill, a parabola' : 'a curve shaped like a valley, a parabola';
        return q.a > 0 ? 'a curve bending upward, a parabola' : 'a curve bending downward, a parabola';
      }
      case 'exponential-growth':
        return (f.exponential?.a ?? 1) >= 0 ? 'exponential growth' : 'an exponential fall that speeds up';
      case 'exponential-decay': {
        const e = f.exponential;
        const tau = e && e.rate < 0 ? ` with time constant ${say.duration(-1 / e.rate)}` : '';
        const level = say.y(levelOf(e?.c ?? 0, st), u);
        return e && e.a < 0 ? `an exponential rise that levels off near ${level}${tau}` : `exponential decay toward ${level}${tau}`;
      }
      case 'periodic':
        return `a regular wave${every}`;
      case 'damped-oscillation':
        return `a damped oscillation${every}`;
      case 'growing-oscillation':
        return `an oscillation that grows${every}`;
      case 'noisy': {
        const r = st.regression;
        if (r && r.r2 >= 0.3) return `noisy data with an ${r.slope > 0 ? 'upward' : 'downward'} trend`;
        return 'noisy data with no clear trend';
      }
      case 'unordered':
        return `${plural(st.n, 'bar')}`;
      default:
        return st.segments.length > 1 ? `an irregular curve in ${plural(st.segments.length, 'part')}` : 'an irregular curve';
    }
  }

  /** Plain-language summary for neurodivergent mode. */
  seriesSummary(i: number): string {
    const st = this.a.stats[i];
    const u = this.unit(i);
    const f = st.shape.fits;
    const say = this.say;
    const subj = cap(this.subject(i));
    const every = st.period ? ` Each swing takes about ${say.duration(st.period)}.` : '';
    switch (st.shape.kind) {
      case 'too-few-points':
        return st.n === 1
          ? `There is only one point: ${say.y(st.first.y, u)} ${say.atX(st.first.x)}.`
          : `There are only ${st.n} points: ${say.y(st.first.y, u)} ${say.atX(st.first.x)} and ${say.y(st.last.y, u)} ${say.atX(st.last.x)}.`;
      case 'constant':
        return `${subj} stays at ${say.y(st.first.y, u)} the whole time.`;
      case 'linear': {
        const slope = f.linear?.slope ?? 0;
        const xu = this.m.x.unit;
        const rate = u && xu && !this.m.x.categories ? ` It changes by about ${say.y(Math.abs(slope), u)} every ${xu.one}.` : '';
        return `${subj} ${slope >= 0 ? 'goes up' : 'goes down'} steadily, in a straight line.${rate}`;
      }
      case 'quadratic': {
        const q = f.quadratic;
        if (!q) return `${subj} follows a smooth curve.`;
        const inside = turnsInside(q.vertexX, st);
        if (inside && q.a < 0) return `${subj} rises to a peak ${say.atX(q.vertexX)} and then falls, like a hill.`;
        if (inside) return `${subj} falls to a low point ${say.atX(q.vertexX)} and then rises again, like a valley.`;
        const rising = st.last.y > st.first.y;
        if (rising) return q.a > 0 ? `${subj} rises faster and faster.` : `${subj} rises, but more and more slowly.`;
        return q.a > 0 ? `${subj} falls, but more and more slowly.` : `${subj} falls faster and faster.`;
      }
      case 'exponential-growth':
        return (f.exponential?.a ?? 1) >= 0
          ? `${subj} grows faster and faster: the bigger it gets, the faster it grows.`
          : `${subj} falls faster and faster.`;
      case 'exponential-decay': {
        const e = f.exponential;
        const level = say.y(levelOf(e?.c ?? 0, st), u);
        return e && e.a < 0
          ? `${subj} rises quickly at first, then more and more slowly, levelling off near ${level}.`
          : `${subj} drops quickly at first, then more and more slowly, levelling off near ${level}.`;
      }
      case 'periodic':
        return `${subj} goes up and down in a regular wave.${every}`;
      case 'damped-oscillation':
        return `${subj} swings up and down and slowly dies away.${every}`;
      case 'growing-oscillation':
        return `${subj} swings up and down, and the swings keep getting bigger.${every}`;
      case 'noisy': {
        const r = st.regression;
        const trend = r && r.r2 >= 0.3 ? `, but drifts ${r.slope > 0 ? 'upward' : 'downward'} overall` : '';
        return `${subj} jumps around a lot without a clear pattern${trend}.`;
      }
      case 'unordered':
        return `The tallest bar is ${say.cat(st.max.x)} at ${say.y(st.max.y, u)}, and the shortest is ${say.cat(st.min.x)} at ${say.y(st.min.y, u)}.`;
      default: {
        const segs = st.segments;
        const verbs = segs.map((g) => (g.direction === 'rising' ? 'rises' : g.direction === 'falling' ? 'falls' : 'stays level'));
        if (segs.length === 0) return `${subj} changes irregularly.`;
        if (segs.length > 5) {
          return `${subj} goes up and down ${segs.length} times without a regular pattern. It is highest ${say.atX(st.max.x)} and lowest ${say.atX(st.min.x)}.`;
        }
        const steps = segs.map((g, k) => (k < segs.length - 1 ? `${verbs[k]} until ${say.x(g.x1)}` : verbs[k]));
        return `${subj} ${steps.join(', then ')}.`;
      }
    }
  }

  // ----- segments ----------------------------------------------------------

  segmentsNode(i: number): NavNode {
    const st = this.a.stats[i];
    const segs = st.segments;
    const dirs = segs.map((g) => (g.direction === 'rising' ? 'rises' : g.direction === 'falling' ? 'falls' : 'stays level'));
    const pattern =
      segs.length > 6 && segs.every((g, k) => k === 0 || g.direction !== segs[k - 1].direction)
        ? `It alternates between rising and falling, starting by ${dirs[0] === 'rises' ? 'rising' : dirs[0] === 'falls' ? 'falling' : 'staying level'}.`
        : `It ${listJoin(dirs.map((d, k) => (k === 0 ? d : `then ${d}`)))}.`;
    const children = segs.map((_, k) => this.segmentNode(i, k));
    return node({
      id: `s${i}-segs`,
      kind: 'segments',
      label: `Segments (${segs.length})`,
      speech: {
        brief: plural(segs.length, 'segment'),
        normal: `${plural(segs.length, 'segment')}. ${pattern}`,
        verbose: `${plural(segs.length, 'segment')} where ${this.m.series[i].name} keeps rising, falling or level. ${pattern}`,
      },
      summary: this.seriesSummary(i),
      children,
      sonify: this.seriesSpec(i),
      highlight: `plot-s${i}`,
      meta: { series: i, range: [0, st.n - 1], hl: { t: 'series', s: i } } satisfies PlotNodeMeta,
    });
  }

  segmentNode(i: number, k: number): NavNode {
    const st = this.a.stats[i];
    const g = st.segments[k];
    const u = this.unit(i);
    const say = this.say;
    const m = st.segments.length;
    let what: string;
    let short: string;
    if (g.direction === 'flat') {
      what = `stays level at about ${say.y(g.yMean, u)} ${say.between(g.x0, g.x1)}`;
      short = `level at ${say.y(g.yMean, u)}`;
    } else {
      const verb = g.direction === 'rising' ? 'rises' : 'falls';
      what = `${verb} from ${say.yPair(g.y0, g.y1, u)} ${say.between(g.x0, g.x1)}`;
      short = `${verb} ${say.yPair(g.y0, g.y1, u)}`;
    }
    const rate = say.rateUnit(u);
    const verbose =
      g.direction === 'flat'
        ? `Segment ${k + 1} of ${m}: ${what}, ${plural(g.i1 - g.i0 + 1, 'point')}.`
        : `Segment ${k + 1} of ${m}: ${what}. Average slope ${sayNumber(g.slope)}${rate ? ` ${rate}` : ''}, over ${plural(g.i1 - g.i0 + 1, 'point')}.`;
    const word = g.direction === 'rising' ? 'rises' : g.direction === 'falling' ? 'falls' : 'level';
    return node({
      id: `s${i}-seg${k}`,
      kind: 'segment',
      label: `Segment ${k + 1}: ${word}`,
      speech: { brief: short, normal: `Segment ${k + 1} of ${m}: ${what}.`, verbose },
      summary: `Here ${this.subject(i)} ${what}.`,
      sonify: this.seriesSpec(i, g.i0, g.i1),
      highlight: `plot-s${i}-seg${k}`,
      meta: { series: i, range: [g.i0, g.i1], hl: { t: 'range', s: i, i0: g.i0, i1: g.i1 } } satisfies PlotNodeMeta,
    });
  }

  // ----- key points --------------------------------------------------------

  keyPointsNode(i: number): NavNode {
    const st = this.a.stats[i];
    const u = this.unit(i);
    const say = this.say;
    const s = this.m.series[i];
    const children: NavNode[] = [];
    const outlierAt = new Set(st.outliers.map((o) => o.index));

    const pointNode = (id: string, kind: string, label: string, sp: NodeSpeech, x: number, y: number, index: number, summary?: string) =>
      node({
        id,
        kind,
        label,
        speech: sp,
        ...(summary ? { summary } : {}),
        sonify: this.pointSpec(i, x, y),
        highlight: `plot-${id}`,
        meta: { series: i, index, range: [index, index], hl: { t: 'point', s: i, x, y } } satisfies PlotNodeMeta,
      });

    if (st.period) {
      const p = say.duration(st.period);
      children.push(
        node({
          id: `s${i}-period`,
          kind: 'period',
          label: 'Period',
          speech: {
            brief: `period ${p}`,
            normal: `Period: it repeats about every ${p}.`,
            verbose: `Period: ${s.name} repeats about every ${p}, so about ${sayNumber((st.xMax - st.xMin) / st.period, 2)} cycles are shown.`,
          },
          summary: `The pattern repeats about every ${p}.`,
          sonify: this.seriesSpec(i),
          highlight: `plot-s${i}`,
          meta: { series: i, range: [0, st.n - 1], hl: { t: 'series', s: i } } satisfies PlotNodeMeta,
        }),
      );
    }

    if (this.m.x.categories && this.m.x.ordered === false) {
      const order = [...s.points].sort((p, q) => q[1] - p[1]);
      const items = order.map(([x, y]) => `${say.cat(x)} ${say.y(y, u)}`);
      children.push(
        node({
          id: `s${i}-ranking`,
          kind: 'ranking',
          label: 'Ranking',
          speech: {
            brief: `Ranking, ${say.cat(order[0][0])} first`,
            normal: `From highest to lowest: ${listSome(items, 8)}.`,
            verbose: `From highest to lowest: ${listJoin(items)}.`,
          },
          sonify: { ...this.seriesSpec(i), series: [{ name: s.name, points: order.map(([, y], k) => [k, y] as XY) }], xRange: [0, Math.max(1, order.length - 1)], markers: [] },
          highlight: `plot-s${i}`,
          meta: { series: i, range: [0, st.n - 1], hl: { t: 'series', s: i } } satisfies PlotNodeMeta,
        }),
      );
    }

    const pos = (p: { index: number }) => `point ${p.index + 1} of ${st.n}`;
    const outNote = (idx: number) => (outlierAt.has(idx) ? ' This point is an outlier.' : '');
    children.push(
      pointNode(`s${i}-max`, 'maximum', 'Maximum', {
        brief: `max ${say.y(st.max.y, u)}`,
        normal: `Maximum: ${say.y(st.max.y, u)} ${say.atX(st.max.x)}.`,
        verbose: `Maximum of ${this.subject(i)}: ${say.y(st.max.y, u)} ${say.atX(st.max.x)}, ${pos(st.max)}.${outNote(st.max.index)}`,
      }, st.max.x, st.max.y, st.max.index, `The highest value is ${say.y(st.max.y, u)}, ${say.atX(st.max.x)}.`),
      pointNode(`s${i}-min`, 'minimum', 'Minimum', {
        brief: `min ${say.y(st.min.y, u)}`,
        normal: `Minimum: ${say.y(st.min.y, u)} ${say.atX(st.min.x)}.`,
        verbose: `Minimum of ${this.subject(i)}: ${say.y(st.min.y, u)} ${say.atX(st.min.x)}, ${pos(st.min)}.${outNote(st.min.index)}`,
      }, st.min.x, st.min.y, st.min.index, `The lowest value is ${say.y(st.min.y, u)}, ${say.atX(st.min.x)}.`),
    );

    const extremaGroup = (list: Extremum[], word: 'peak' | 'trough') => {
      if (list.length === 0) return;
      const id = `s${i}-${word}s`;
      const where = list.map((e) => say.x(e.x));
      const heights = list.map((e) => sayNumber(e.y));
      const decreasing = list.length > 1 && list.every((e, k) => k === 0 || Math.abs(e.y) < Math.abs(list[k - 1].y));
      const increasing = list.length > 1 && list.every((e, k) => k === 0 || Math.abs(e.y) > Math.abs(list[k - 1].y));
      const trend = decreasing ? ` Each ${word} is ${word === 'peak' ? 'lower' : 'shallower'} than the one before.` : increasing ? ` Each ${word} is ${word === 'peak' ? 'higher' : 'deeper'} than the one before.` : '';
      const kids = list.map((e, k) =>
        pointNode(`s${i}-${word}${k}`, word, `${cap(word)} ${k + 1}`, {
          brief: `${word} ${k + 1}, ${say.y(e.y, u)}`,
          normal: `${cap(word)} ${k + 1} of ${list.length}: ${say.y(e.y, u)} ${say.atX(e.x)}.`,
          verbose: `${cap(ordinal(k + 1))} ${word} of ${this.subject(i)}: ${say.y(e.y, u)} ${say.atX(e.x)}, ${pos(e)}.`,
        }, e.x, e.y, e.index),
      );
      const firstNote = `The first ${word} is ${say.y(list[0].y, u)} ${say.atX(list[0].x)}.`;
      children.push(
        node({
          id,
          kind: `${word}s`,
          label: `${cap(word)}s (${list.length})`,
          speech: {
            brief: plural(list.length, word),
            normal: `${cap(plural(list.length, word))}, ${list.length === 1 ? '' : 'at '}${list.length === 1 ? say.atX(list[0].x) : listSome(where, 8)}.${list.length > 1 ? ` ${firstNote}` : ''}`,
            verbose: `${cap(plural(list.length, word))} of ${this.subject(i)}. Positions: ${listJoin(where)}. Heights: ${listJoin(heights)}${u ? ` ${u.many}` : ''}.${trend}`,
          },
          summary: `${cap(plural(list.length, word === 'peak' ? 'high point' : 'low point'))}.${trend}`,
          children: kids,
          sonify: this.seriesSpec(i),
          highlight: `plot-${id}`,
          meta: { series: i, range: [0, st.n - 1], hl: { t: 'points', s: i, pts: list.map((e) => [e.x, e.y] as XY) } } satisfies PlotNodeMeta,
        }),
      );
    };
    extremaGroup(st.peaks, 'peak');
    extremaGroup(st.troughs, 'trough');

    if (st.zeroCrossings.length > 0) {
      const z = st.zeroCrossings;
      const id = `s${i}-zeros`;
      const kids = z.map((c, k) => {
        const y0 = interpolate(s.points, c.x);
        return node({
          id: `s${i}-zero${k}`,
          kind: 'zero-crossing',
          label: `Zero crossing ${k + 1}`,
          speech: {
            brief: `crosses zero ${say.atX(c.x)}`,
            normal: `Zero crossing ${k + 1} of ${z.length}: ${c.direction === 'up' ? 'goes from negative to positive' : 'goes from positive to negative'} ${say.atX(c.x)}.`,
            verbose: `Zero crossing ${k + 1} of ${z.length}: ${s.name} ${c.direction === 'up' ? 'rises through zero' : 'falls through zero'} ${say.atX(c.x)}, between points ${c.index + 1} and ${c.index + 2}.`,
          },
          sonify: this.pointSpec(i, c.x, y0),
          highlight: `plot-s${i}-zero${k}`,
          meta: { series: i, index: c.index, range: [c.index, Math.min(st.n - 1, c.index + 1)], hl: { t: 'point', s: i, x: c.x, y: 0 } } satisfies PlotNodeMeta,
        });
      });
      children.push(
        node({
          id,
          kind: 'zero-crossings',
          label: `Zero crossings (${z.length})`,
          speech: {
            brief: plural(z.length, 'zero crossing'),
            normal: `Crosses zero ${times(z.length)}, ${z.length === 1 ? say.atX(z[0].x) : `at ${listSome(z.map((c) => say.x(c.x)), 8)}`}.`,
            verbose: `${cap(this.subject(i))} crosses zero ${times(z.length)}: ${listJoin(z.map((c) => `${c.direction === 'up' ? 'upward' : 'downward'} ${say.atX(c.x)}`))}.`,
          },
          summary: `${cap(this.subject(i))} changes sign ${times(z.length)}.`,
          children: kids,
          sonify: this.seriesSpec(i),
          highlight: `plot-${id}`,
          meta: { series: i, range: [0, st.n - 1], hl: { t: 'points', s: i, pts: z.map((c) => [c.x, 0] as XY) } } satisfies PlotNodeMeta,
        }),
      );
    }

    if (st.outliers.length > 0) {
      const o = st.outliers;
      const id = `s${i}-outliers`;
      const kids = o.map((p, k) =>
        pointNode(`s${i}-outlier${k}`, 'outlier', `Outlier ${k + 1}`, {
          brief: `outlier ${say.y(p.y, u)}`,
          normal: `Outlier ${k + 1} of ${o.length}: ${say.y(p.y, u)} ${say.atX(p.x)}, far from its neighbours.`,
          verbose: `Outlier ${k + 1} of ${o.length}: ${say.y(p.y, u)} ${say.atX(p.x)}, ${pos(p)}. It is far from the line through the points next to it, so it may be a measurement error.`,
        }, p.x, p.y, p.index),
      );
      children.push(
        node({
          id,
          kind: 'outliers',
          label: `Outliers (${o.length})`,
          speech: {
            brief: plural(o.length, 'outlier'),
            normal: `${cap(plural(o.length, 'outlier'))}: ${listSome(o.map((p) => `${say.y(p.y, u)} ${say.atX(p.x)}`), 5)}.`,
            verbose: `${cap(plural(o.length, 'outlier'))}, points far from their neighbours: ${listJoin(o.map((p) => `${say.y(p.y, u)} ${say.atX(p.x)}`))}.`,
          },
          summary: `${o.length === 1 ? 'One point is' : `${o.length} points are`} far away from the rest and may be mistakes.`,
          children: kids,
          sonify: this.seriesSpec(i),
          highlight: `plot-${id}`,
          meta: { series: i, range: [0, st.n - 1], hl: { t: 'points', s: i, pts: o.map((p) => [p.x, p.y] as XY) } } satisfies PlotNodeMeta,
        }),
      );
    }

    const counts: string[] = [];
    if (st.peaks.length) counts.push(plural(st.peaks.length, 'peak'));
    if (st.troughs.length) counts.push(plural(st.troughs.length, 'trough'));
    if (st.zeroCrossings.length) counts.push(plural(st.zeroCrossings.length, 'zero crossing'));
    if (st.outliers.length) counts.push(plural(st.outliers.length, 'outlier'));
    const noisyNote = st.noisy ? ' The data is too noisy to name individual peaks.' : '';
    const normal = `Key points: maximum ${say.y(st.max.y, u)} ${say.atX(st.max.x)}, minimum ${say.y(st.min.y, u)} ${say.atX(st.min.x)}${counts.length ? `; ${listJoin(counts)}` : ''}.${noisyNote}`;
    return node({
      id: `s${i}-keys`,
      kind: 'key-points',
      label: 'Key points',
      speech: { brief: 'Key points', normal, verbose: normal },
      summary: `The most important points of ${this.subject(i)}: the highest and lowest values${counts.length ? `, and ${listJoin(counts)}` : ''}.`,
      children,
      sonify: this.seriesSpec(i),
      highlight: `plot-s${i}`,
      meta: { series: i, range: [0, st.n - 1], hl: { t: 'series', s: i } } satisfies PlotNodeMeta,
    });
  }

  // ----- raw data ----------------------------------------------------------

  dataNode(i: number): NavNode {
    const s = this.m.series[i];
    const n = s.points.length;
    const groups = n > CHUNK;
    const children = groups ? this.chunkChildren(i, 0, n - 1) : this.pointNodes(i, 0, n - 1);
    const normal = groups
      ? `Data: ${plural(n, 'point')}, in ${plural(children.length, 'group')} of up to ${chunkSize(n)}.`
      : `Data: ${plural(n, 'point')}.`;
    return node({
      id: `s${i}-data`,
      kind: 'data',
      label: `Data (${n} points)`,
      speech: { brief: `Data, ${plural(n, 'point')}`, normal, verbose: `${normal} Each point gives ${this.m.x.name} and ${s.name}.` },
      summary: `The raw numbers behind ${this.subject(i)}, one point at a time.`,
      children,
      sonify: this.seriesSpec(i),
      highlight: `plot-s${i}`,
      meta: { series: i, range: [0, n - 1], hl: { t: 'series', s: i } } satisfies PlotNodeMeta,
    });
  }

  /** Split i0..i1 into groups of 20, or 400, ... so no level has more than 20 children. */
  chunkChildren(i: number, i0: number, i1: number): NavNode[] {
    const count = i1 - i0 + 1;
    const size = chunkSize(count);
    const out: NavNode[] = [];
    for (let a = i0; a <= i1; a += size) {
      const b = Math.min(i1, a + size - 1);
      out.push(this.chunkNode(i, a, b));
    }
    return out;
  }

  chunkNode(i: number, a: number, b: number): NavNode {
    const s = this.m.series[i];
    const u = this.unit(i);
    const pts = s.points.slice(a, b + 1);
    let lo = Infinity;
    let hi = -Infinity;
    for (const p of pts) {
      lo = Math.min(lo, p[1]);
      hi = Math.max(hi, p[1]);
    }
    const children = b - a + 1 > CHUNK ? this.chunkChildren(i, a, b) : this.pointNodes(i, a, b);
    const xr = this.m.x.categories ? `${this.say.cat(pts[0][0])} to ${this.say.cat(pts[pts.length - 1][0])}` : this.say.xRange(pts[0][0], pts[pts.length - 1][0]);
    const normal = `Points ${a + 1} to ${b + 1}: ${this.m.x.name} ${xr}, ${s.name} from ${this.say.yPair(lo, hi, u)}.`;
    return node({
      id: `s${i}-c${a}-${b}`,
      kind: 'data-group',
      label: `Points ${a + 1} to ${b + 1}`,
      speech: { brief: `Points ${a + 1} to ${b + 1}`, normal, verbose: normal },
      children,
      sonify: this.seriesSpec(i, a, b),
      highlight: `plot-s${i}-c${a}-${b}`,
      meta: { series: i, range: [a, b], hl: { t: 'range', s: i, i0: a, i1: b } } satisfies PlotNodeMeta,
    });
  }

  pointNodes(i: number, a: number, b: number): NavNode[] {
    const s = this.m.series[i];
    const u = this.unit(i);
    const n = s.points.length;
    const out: NavNode[] = [];
    for (let k = a; k <= b; k++) {
      const [x, y] = s.points[k];
      const xs = this.say.x(x);
      const ys = this.say.y(y, u);
      out.push(
        node({
          id: `s${i}-p${k}`,
          kind: 'point',
          label: `Point ${k + 1}`,
          speech: {
            brief: `${xs}, ${ys}`,
            normal: `Point ${k + 1} of ${n}: ${this.m.x.name} ${xs}, ${s.name} ${ys}.`,
            verbose: `Point ${k + 1} of ${n} in ${s.name}: ${this.m.x.name} ${xs}, ${s.name} ${ys}.`,
          },
          sonify: this.pointSpec(i, x, y),
          highlight: `plot-s${i}-p${k}`,
          meta: { series: i, index: k, range: [k, k], hl: { t: 'point', s: i, x, y } } satisfies PlotNodeMeta,
        }),
      );
    }
    return out;
  }

  // ----- comparison --------------------------------------------------------

  comparisonNode(): NavNode {
    const pcs = this.a.comparisons;
    const k = this.m.series.length;
    let children: NavNode[];
    let normal: string;
    if (k === 2 && pcs.length === 1) {
      children = this.pairChildren(pcs[0]);
      normal = this.pairSummary(pcs[0]);
    } else {
      children = pcs.map((pc) => this.pairNode(pc));
      const means = this.a.stats.map((s, i) => ({ i, mean: s.mean })).sort((p, q) => q.mean - p.mean);
      normal = `${plural(pcs.length, 'pair')} of series compared. ${cap(this.m.series[means[0].i].name)} is highest on average, and ${this.m.series[means[means.length - 1].i].name} is lowest.`;
      if (k > 6) {
        normal = `With ${k} series, only the averages are compared. ${cap(this.m.series[means[0].i].name)} is highest on average, and ${this.m.series[means[means.length - 1].i].name} is lowest.`;
        children = [];
      }
    }
    return node({
      id: 'cmp',
      kind: 'comparison',
      label: 'Comparison',
      speech: { brief: 'Comparison', normal: `Comparison. ${normal}`, verbose: `Comparison of the series. ${normal}` },
      summary: normal,
      children,
      sonify: this.multiSpec(this.m.series.map((_, i) => i), this.xMin, this.xMax, true),
      highlight: 'plot-chart',
      meta: { series: 0, hl: { t: 'chart' }, playMode: 'together' } satisfies PlotNodeMeta,
    });
  }

  pairNames(pc: PairComparison): [string, string] {
    return [this.m.series[pc.a].name, this.m.series[pc.b].name];
  }

  pairSummary(pc: PairComparison): string {
    const [A, B] = this.pairNames(pc);
    if (!pc.cmp) return `${cap(A)} and ${B} are not compared, because ${pc.reason ?? 'they cannot be compared'}.`;
    const c = pc.cmp;
    if (!c.overlap) return `${cap(A)} and ${B} cover different ranges of ${this.m.x.name}, so they do not overlap.`;
    const higher = this.higherSentences(pc);
    if (c.crossings.length === 0) return `${cap(A)} and ${B} never cross. ${higher}`;
    const where = c.crossings.map((x) => this.say.atX(x.x));
    return `${cap(A)} and ${B} cross ${times(c.crossings.length)}, ${listSome(where, 5)}. ${higher}`;
  }

  higherSentences(pc: PairComparison): string {
    const c = pc.cmp;
    if (!c) return '';
    const [A, B] = this.pairNames(pc);
    const by: Record<'a' | 'b', string[]> = { a: [], b: [] };
    for (const r of c.ranges) if (r.higher !== 'equal') by[r.higher].push(this.say.span(r.x0, r.x1));
    const ranges = c.ranges.filter((r) => r.higher !== 'equal');
    if (ranges.length === 0) return `${cap(A)} and ${B} are about equal throughout.`;
    if (ranges.length === 1 && c.crossings.length === 0) return `${cap(ranges[0].higher === 'a' ? A : B)} is higher the whole way.`;
    const parts: string[] = [];
    if (by.a.length) parts.push(`${cap(A)} is higher ${listJoin(by.a)}.`);
    if (by.b.length) parts.push(`${cap(B)} is higher ${listJoin(by.b)}.`);
    return parts.join(' ');
  }

  pairNode(pc: PairComparison): NavNode {
    const [A, B] = this.pairNames(pc);
    const id = `cmp-${pc.a}-${pc.b}`;
    const sum = this.pairSummary(pc);
    return node({
      id,
      kind: 'pair',
      label: trimWords(`${A} and ${B}`, 6),
      speech: { brief: `${A} and ${B}`, normal: sum, verbose: sum },
      summary: sum,
      children: this.pairChildren(pc),
      sonify: this.multiSpec([pc.a, pc.b], this.xMin, this.xMax, true),
      highlight: 'plot-chart',
      meta: { series: pc.a, hl: { t: 'chart' }, playMode: 'together' } satisfies PlotNodeMeta,
    });
  }

  pairChildren(pc: PairComparison): NavNode[] {
    const c = pc.cmp;
    const [A, B] = this.pairNames(pc);
    const id = `cmp-${pc.a}-${pc.b}`;
    const u = this.unit(pc.a);
    const say = this.say;
    if (!c || !c.overlap) return [];
    const out: NavNode[] = [];
    const together = { playMode: 'together' as const, series: pc.a };
    const span = this.xMax - this.xMin;

    // Crossings
    const crossKids = c.crossings.map((x, k) => {
      const after = x.above === 'a' ? A : B;
      const w = Math.max(span * 0.1, this.m.x.categories ? 1 : 0);
      return node({
        id: `${id}-cross${k}`,
        kind: 'crossing',
        label: `Crossing ${k + 1}`,
        speech: {
          brief: `cross ${say.atX(x.x)}`,
          normal: `Crossing ${k + 1} of ${c.crossings.length}: ${A} and ${B} cross ${say.atX(x.x)}, where both are about ${say.y(x.y, u)}. After this, ${after} is higher.`,
          verbose: `Crossing ${k + 1} of ${c.crossings.length}: ${A} and ${B} meet ${say.atX(x.x)}, where both are about ${say.y(x.y, u)}. Before it ${x.above === 'a' ? B : A} is higher; after it ${after} is higher.`,
        },
        summary: `Here the two lines swap places: ${after} becomes the higher one.`,
        sonify: this.multiSpec([pc.a, pc.b], Math.max(this.xMin, x.x - w), Math.min(this.xMax, x.x + w), true),
        highlight: `plot-${id}-cross${k}`,
        meta: { ...together, hl: { t: 'cross', x: x.x, y: x.y } } satisfies PlotNodeMeta,
      });
    });
    const crossNormal =
      c.crossings.length === 0
        ? `${cap(A)} and ${B} never cross.`
        : `${cap(A)} and ${B} cross ${times(c.crossings.length)}: ${listSome(c.crossings.map((x) => say.atX(x.x)), 6)}.`;
    out.push(
      node({
        id: `${id}-crossings`,
        kind: 'crossings',
        label: `Crossings (${c.crossings.length})`,
        speech: { brief: plural(c.crossings.length, 'crossing'), normal: crossNormal, verbose: crossNormal },
        summary: c.crossings.length === 0 ? 'The two lines never meet.' : `The two lines meet ${times(c.crossings.length)}.`,
        children: crossKids,
        sonify: this.multiSpec([pc.a, pc.b], this.xMin, this.xMax, true),
        highlight: 'plot-chart',
        meta: { ...together, hl: { t: 'chart' } } satisfies PlotNodeMeta,
      }),
    );

    // Which is higher, range by range
    const rangeKids = c.ranges.map((r, k) => {
      const who = r.higher === 'a' ? A : r.higher === 'b' ? B : null;
      const other = r.higher === 'a' ? B : A;
      const where = say.span(r.x0, r.x1);
      const normal = who
        ? `${cap(who)} is higher ${where}, by ${say.y(Math.abs(r.meanGap), u)} on average.`
        : `${cap(A)} and ${B} are about equal ${where}.`;
      return node({
        id: `${id}-range${k}`,
        kind: 'higher-range',
        label: who ? trimWords(`${who} higher`, 6) : 'About equal',
        speech: { brief: who ? `${who} higher ${where}` : `equal ${where}`, normal, verbose: who ? `${normal} ${cap(other)} is lower there.` : normal },
        sonify: this.multiSpec([pc.a, pc.b], r.x0, r.x1, true),
        highlight: `plot-${id}-range${k}`,
        meta: { ...together, hl: { t: 'band', x0: r.x0, x1: r.x1 } } satisfies PlotNodeMeta,
      });
    });
    const higher = this.higherSentences(pc);
    out.push(
      node({
        id: `${id}-higher`,
        kind: 'higher',
        label: 'Which is higher',
        speech: { brief: 'Which is higher', normal: higher, verbose: higher },
        summary: higher,
        children: rangeKids,
        sonify: this.multiSpec([pc.a, pc.b], this.xMin, this.xMax, true),
        highlight: 'plot-chart',
        meta: { ...together, hl: { t: 'chart' } } satisfies PlotNodeMeta,
      }),
    );

    // Average difference and biggest gap
    const md = c.meanDiff;
    const avgWho = md >= 0 ? A : B;
    const avgOther = md >= 0 ? B : A;
    const gap = c.maxGap;
    const gapText = gap ? ` The biggest gap is ${say.y(Math.abs(gap.gap), u)}, ${say.atX(gap.x)}.` : '';
    const avg = Math.abs(md) < 1e-12 ? `On average ${A} and ${B} are equal.` : `On average, ${avgWho} is ${say.y(Math.abs(md), u)} higher than ${avgOther}.`;
    out.push(
      node({
        id: `${id}-average`,
        kind: 'difference',
        label: 'Average difference',
        speech: { brief: 'Average difference', normal: `${avg}${gapText}`, verbose: `${avg}${gapText}` },
        sonify: this.multiSpec([pc.a, pc.b], this.xMin, this.xMax, true),
        highlight: gap ? `plot-${id}-gap` : 'plot-chart',
        meta: { ...together, hl: gap ? { t: 'band', x0: gap.x, x1: gap.x } : { t: 'chart' } } satisfies PlotNodeMeta,
      }),
    );
    return out;
  }
}

/** A parabola's turning point only counts as a hill or valley if it is well inside the data. */
function turnsInside(vertexX: number, st: SeriesStats): boolean {
  const margin = 0.08 * (st.xMax - st.xMin);
  return vertexX > st.xMin + margin && vertexX < st.xMax - margin;
}

/** A fitted level that is tiny compared with the data's range is zero. */
function levelOf(c: number, st: SeriesStats): number {
  return Math.abs(c) < 0.005 * (st.yMax - st.yMin) ? 0 : c;
}

function chunkSize(count: number): number {
  let size = CHUNK;
  while (count / size > CHUNK) size *= CHUNK;
  return size;
}

/** Points of a series inside [x0, x1], with interpolated end points so the slice starts and ends exactly there. */
export function sliceByX(points: readonly XY[], x0: number, x1: number): XY[] {
  if (points.length === 0) return [];
  const first = points[0][0];
  const last = points[points.length - 1][0];
  const a = Math.max(x0, first);
  const b = Math.min(x1, last);
  if (b < a) return [];
  const inside = points.filter((p) => p[0] > a && p[0] < b);
  const out: XY[] = [[a, interpolate(points, a)], ...inside];
  if (b > a) out.push([b, interpolate(points, b)]);
  return out;
}

function trimWords(s: string, n: number): string {
  const w = s.split(/\s+/);
  return w.length <= n ? s : `${w.slice(0, n).join(' ')}…`;
}
