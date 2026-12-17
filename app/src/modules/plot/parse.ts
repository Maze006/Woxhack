/**
 * Input formats → PlotModel: CSV/TSV (via papaparse), Vega-Lite JSON with inline data, Plotly JSON,
 * and a plain JSON array of row objects. Also `detectPlot`, the cheap confidence score.
 */
import Papa from 'papaparse';
import { listJoin, plural } from '../../core/format';
import { ParseError, type ModuleInput } from '../../core/module';
import type { AxisModel, PlotKind, PlotModel, SeriesModel } from './model';
import { parseHeader, speakable, type UnitInfo } from './units';

export interface ParsedPlot {
  model: PlotModel;
  warnings: string[];
}

// ---------------------------------------------------------------------------
// Cells
// ---------------------------------------------------------------------------

const MISSING = /^(|na|n\/a|nan|null|none|nil|missing|undefined|-|--|—|\?|\.)$/i;

/** A cell as a number, or why it isn't one. */
export function readNumber(cell: unknown, decimalComma = false): number | 'missing' | 'text' {
  if (cell === null || cell === undefined) return 'missing';
  if (typeof cell === 'number') return Number.isFinite(cell) ? cell : 'missing';
  if (typeof cell === 'boolean') return 'text';
  let s = String(cell).trim();
  if (MISSING.test(s)) return 'missing';
  if (/^[+-]?(inf|infinity)$/i.test(s)) return 'missing';
  if (s.endsWith('%')) s = s.slice(0, -1).trim();
  if (decimalComma) s = s.replace(',', '.');
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s)) return 'text';
  const v = Number(s);
  return Number.isFinite(v) ? v : 'missing';
}

function isNum(v: number | 'missing' | 'text'): v is number {
  return typeof v === 'number';
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

// ---------------------------------------------------------------------------
// Detection
// ---------------------------------------------------------------------------

/** 0..1: how likely this input is a plot this module can read. Never throws. */
export function detectPlot(input: ModuleInput): number {
  try {
    const fn = (input.filename ?? '').toLowerCase();
    if (/\.(csv|tsv)$/.test(fn) || fn.endsWith('.vl.json')) return 0.95;
    const t = input.text.replace(/^﻿/, '').trim();
    if (!t) return 0;
    if (t[0] === '{' || t[0] === '[') {
      let obj: unknown;
      try {
        obj = JSON.parse(t);
      } catch {
        return 0;
      }
      if (isVegaLite(obj)) return 0.95;
      if (isPlotly(obj)) return 0.9;
      if (isRowArray(obj)) return 0.6;
      return fn.endsWith('.json') ? 0.2 : 0.05;
    }
    // Never claim LaTeX, Graphviz DOT, XML/HTML or code.
    if (/\\[a-zA-Z]+|[{}]|->|<[a-zA-Z/!?]/.test(t)) return 0;
    const lines = t
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'));
    if (lines.length < 2) return 0;
    const cap = lines.length < 3 ? 0.35 : 0.9;
    for (const delim of [',', '\t', ';', '|']) {
      const counts = lines.map((l) => l.split(delim).length - 1);
      const c = counts[0];
      if (c < 1) continue;
      if (counts.filter((k) => k === c).length < 0.9 * lines.length) continue;
      const data = lines.slice(1).map((l) => l.split(delim).slice(1));
      const cells = data.flat();
      const numeric = cells.filter((cell) => isNum(readNumber(cell, delim === ';'))).length;
      const frac = cells.length ? numeric / cells.length : 0;
      if (frac >= 0.7) return cap;
      if (frac >= 0.4) return Math.min(cap, 0.5);
      return 0.1;
    }
    // Whitespace-separated columns: every data line fully numeric.
    const rows = lines.map((l) => l.split(/\s+/));
    const body = rows.slice(isRowNumeric(rows[0]) ? 0 : 1);
    if (body.length >= 2 && body.every((r) => r.length >= 2 && r.length === body[0].length && isRowNumeric(r))) {
      return Math.min(cap, 0.6);
    }
    return 0;
  } catch {
    return 0;
  }
}

function isRowNumeric(r: string[]): boolean {
  return r.every((c) => isNum(readNumber(c)));
}

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

function isVegaLite(o: unknown): o is Json {
  if (!isObj(o)) return false;
  if (typeof o.$schema === 'string' && /vega-lite/i.test(o.$schema)) return true;
  const hasEnc = (u: unknown) => isObj(u) && 'mark' in u && isObj(u.encoding);
  return hasEnc(o) || (Array.isArray(o.layer) && o.layer.some(hasEnc));
}

function isPlotly(o: unknown): boolean {
  const traces = Array.isArray(o) ? o : isObj(o) ? o.data : undefined;
  return Array.isArray(traces) && traces.length > 0 && traces.every((t) => isObj(t) && Array.isArray(t.y));
}

function isRowArray(o: unknown): o is Json[] {
  return Array.isArray(o) && o.length >= 2 && o.every(isObj) && Object.keys(o[0] as Json).length >= 2;
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

export function parsePlot(input: ModuleInput): ParsedPlot {
  const text = input.text.replace(/^﻿/, '');
  const fn = (input.filename ?? '').toLowerCase();
  const trimmed = text.trim();
  if (!trimmed) throw new ParseError('The input is empty. Paste CSV data with a header row, or Vega-Lite or Plotly JSON.');
  if (trimmed[0] === '{' || trimmed[0] === '[') {
    let obj: unknown;
    try {
      obj = JSON.parse(trimmed);
    } catch (e) {
      throw new ParseError(`This looks like JSON but it could not be read: ${e instanceof Error ? e.message : 'syntax error'}.`);
    }
    if (isVegaLite(obj)) return parseVegaLite(obj);
    if (isPlotly(obj)) return parsePlotly(obj);
    if (isRowArray(obj)) return parseRowArray(obj);
    throw new ParseError('This JSON is not a Vega-Lite or Plotly chart, and not a list of data rows.');
  }
  return parseDelimited(text, fn.endsWith('.tsv') ? '\t' : undefined);
}

// ---------------------------------------------------------------------------
// Tables (CSV, TSV, JSON rows)
// ---------------------------------------------------------------------------

export function parseDelimited(text: string, delimiter?: string): ParsedPlot {
  const res = Papa.parse<string[]>(text, {
    skipEmptyLines: 'greedy',
    comments: '#',
    ...(delimiter ? { delimiter } : {}),
  });
  let rows = res.data.map((r) => r.map((c) => String(c ?? '').trim()));
  let delim = delimiter ?? res.meta.delimiter;
  if (rows.length > 0 && Math.max(...rows.map((r) => r.length)) < 2) {
    // Fall back to whitespace-separated columns.
    rows = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'))
      .map((l) => l.split(/\s+/));
    delim = ' ';
  }
  if (rows.length === 0) throw new ParseError('The input is empty.');
  if (Math.max(...rows.map((r) => r.length)) < 2) {
    throw new ParseError('Need at least two columns: the x values first, then one or more series.');
  }
  // "1,5;2,3" — decimal commas when the delimiter is a semicolon.
  const decimalComma = delim === ';' && rows.slice(1).flat().some((c) => /^-?\d+,\d+$/.test(c));
  const first = rows[0];
  const hasHeader = !first.every((c) => isNum(readNumber(c, decimalComma)));
  const header = hasHeader ? first : null;
  return fromTable(header, hasHeader ? rows.slice(1) : rows, 'csv', decimalComma);
}

function parseRowArray(objs: Json[]): ParsedPlot {
  const keys: string[] = [];
  for (const o of objs) for (const k of Object.keys(o)) if (!keys.includes(k)) keys.push(k);
  const rows = objs.map((o) => keys.map((k) => (o[k] === undefined || o[k] === null ? '' : String(o[k]))));
  return fromTable(keys, rows, 'json-table', false);
}

function fromTable(header: string[] | null, rows: string[][], source: PlotModel['source'], decimalComma: boolean): ParsedPlot {
  const warnings: string[] = [];
  if (rows.length === 0) throw new ParseError('There is a header row but no data rows.');
  const ncols = Math.max(header?.length ?? 0, ...rows.map((r) => r.length));
  const names = Array.from({ length: ncols }, (_, j) => header?.[j]?.trim() || (j === 0 ? 'x' : ncols === 2 ? 'y' : `series ${j}`));
  if (!header) warnings.push(`There is no header row, so the columns are called ${listJoin(names)}.`);

  // x column: numeric, or categories (months, names, dates).
  const xCells = rows.map((r) => r[0] ?? '');
  const xVals = xCells.map((c) => readNumber(c, decimalComma));
  const present = xVals.filter((v) => v !== 'missing').length;
  const numericX = present > 0 && xVals.filter(isNum).length >= 0.8 * present;
  const xHead = parseHeader(names[0]);
  const x: AxisModel = { name: xHead.name, ...(xHead.unit ? { unit: xHead.unit } : {}) };

  let keep: number[] = [];
  const skippedX: number[] = [];
  if (numericX) {
    rows.forEach((_, i) => (isNum(xVals[i]) ? keep.push(i) : skippedX.push(i + 1)));
    if (skippedX.length) {
      warnings.push(
        `Skipped ${plural(skippedX.length, 'row')} where ${x.name} was not a number (data ${skippedX.length === 1 ? 'row' : 'rows'} ${listJoin(skippedX.slice(0, 5).map(String))}${skippedX.length > 5 ? ' and more' : ''}).`,
      );
    }
  } else {
    rows.forEach((_, i) => (xCells[i] ? keep.push(i) : skippedX.push(i + 1)));
    if (skippedX.length) warnings.push(`Skipped ${plural(skippedX.length, 'row')} with no ${x.name}.`);
    x.categories = keep.map((i) => speakable(xCells[i]) || 'blank');
    x.ordered = true;
  }

  const xOf = (i: number, k: number): number => (numericX ? (xVals[i] as number) : k);
  const series: SeriesModel[] = [];
  const heads = names.map((n) => parseHeader(n));
  for (let j = 1; j < ncols; j++) {
    const points: Array<[number, number]> = [];
    let missing = 0;
    let textCells = 0;
    keep.forEach((i, k) => {
      const v = readNumber(rows[i][j], decimalComma);
      if (isNum(v)) points.push([xOf(i, k), v]);
      else if (v === 'missing') missing++;
      else textCells++;
    });
    const name = heads[j].name;
    if (points.length === 0) {
      warnings.push(`Column "${speakable(names[j])}" has no numbers, so it was left out.`);
      continue;
    }
    if (textCells > 0) warnings.push(`${capital(name)} has ${plural(textCells, 'value')} that ${textCells === 1 ? 'is' : 'are'} not a number; ${textCells === 1 ? 'it was' : 'they were'} skipped.`);
    if (missing > 0) warnings.push(`${capital(name)} has ${plural(missing, 'missing value')}; ${missing === 1 ? 'it was' : 'they were'} skipped.`);
    series.push({ name, ...(heads[j].unit ? { unit: heads[j].unit } : {}), points });
  }
  if (series.length === 0) throw new ParseError('No column after the first has numbers in it, so there is nothing to plot.');


  // Unsorted x → sort (and guess scatter if x values repeat).
  let kind: PlotKind = 'line';
  if (numericX) {
    const xsInOrder = rows.map((_, i) => xVals[i]).filter(isNum);
    const sorted = xsInOrder.every((v, i) => i === 0 || v >= xsInOrder[i - 1]);
    const dup = new Set(xsInOrder).size < xsInOrder.length;
    if (!sorted) warnings.push(`The rows were not in order of ${x.name}, so they have been sorted.`);
    if (!sorted && dup) kind = 'scatter';
  }
  const model = finalize({ kind, x, y: { name: 'value' }, series, source }, warnings);
  return { model, warnings };
}

function capital(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// ---------------------------------------------------------------------------
// Shared finishing: y axis name and unit, sorting, cleaning
// ---------------------------------------------------------------------------

/** Sort each series by x, drop non-finite points, name the y axis from the series names. */
function finalize(model: PlotModel, warnings: string[]): PlotModel {
  const series = model.series
    .map((s) => ({ ...s, points: s.points.filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1])) }))
    .filter((s) => {
      if (s.points.length === 0) warnings.push(`Series ${s.name} has no usable points and was left out.`);
      return s.points.length > 0;
    });
  if (series.length === 0) throw new ParseError('There are no numeric data points to describe.');
  for (const s of series) {
    const idx = s.points.map((p, i) => [p, i] as const);
    idx.sort((a, b) => a[0][0] - b[0][0] || a[1] - b[1]);
    s.points = idx.map(([p]) => p);
  }
  // Make series names unique.
  const seen = new Map<string, number>();
  for (const s of series) {
    const c = (seen.get(s.name) ?? 0) + 1;
    seen.set(s.name, c);
    if (c > 1) s.name = `${s.name} ${c}`;
  }
  const y = model.y.name !== 'value' || model.y.unit ? model.y : nameYAxis(series);
  if (!y.unit) {
    const units = series.map((s) => s.unit?.symbol ?? '');
    if (units[0] && units.every((u) => u === units[0])) y.unit = series[0].unit;
  }
  // Series without their own unit take the axis unit.
  for (const s of series) if (!s.unit && y.unit) s.unit = y.unit;
  return { ...model, y, series };
}

/**
 * y axis name from the series names: one series → its name; shared words
 * ("London temperature", "Sydney temperature") → "temperature", and the series become
 * "London" and "Sydney"; otherwise the names listed, or "value".
 */
function nameYAxis(series: SeriesModel[]): AxisModel {
  if (series.length === 1) {
    const s = series[0];
    return { name: s.name, ...(s.unit ? { unit: s.unit } : {}) };
  }
  const words = series.map((s) => s.name.split(' '));
  const lower = words.map((w) => w.map((x) => x.toLowerCase()));
  const minLen = Math.min(...lower.map((w) => w.length));
  let suffix = 0;
  while (suffix < minLen - 1 && lower.every((w) => w[w.length - 1 - suffix] === lower[0][lower[0].length - 1 - suffix])) suffix++;
  let prefix = 0;
  while (prefix < minLen - 1 && lower.every((w) => w[prefix] === lower[0][prefix])) prefix++;
  if (suffix > 0 || prefix > 0) {
    const common = suffix >= prefix ? words[0].slice(words[0].length - suffix) : words[0].slice(0, prefix);
    const rest = words.map((w) => (suffix >= prefix ? w.slice(0, w.length - suffix) : w.slice(prefix)).join(' '));
    if (rest.every((r) => r.trim()) && new Set(rest).size === rest.length) {
      series.forEach((s, i) => (s.name = rest[i]));
      return { name: common.join(' ') };
    }
  }
  return { name: series.length <= 3 ? listJoin(series.map((s) => s.name)) : 'value' };
}

// ---------------------------------------------------------------------------
// Vega-Lite
// ---------------------------------------------------------------------------

interface Enc {
  field?: string;
  type?: string;
  title?: string;
  aggregate?: string;
  axis?: { title?: string } | null;
}

function getPath(o: Json, path: string): unknown {
  if (path in o) return o[path];
  let cur: unknown = o;
  for (const k of path.split('.')) {
    if (!isObj(cur)) return undefined;
    cur = cur[k];
  }
  return cur;
}

function markKind(mark: unknown): PlotKind {
  const m = typeof mark === 'string' ? mark : isObj(mark) && typeof mark.type === 'string' ? mark.type : 'line';
  if (m === 'bar' || m === 'rect') return 'bar';
  if (m === 'area') return 'area';
  if (m === 'point' || m === 'circle' || m === 'square' || m === 'tick') return 'scatter';
  return 'line';
}

function titleText(t: unknown): string | undefined {
  if (typeof t === 'string') return t;
  if (Array.isArray(t)) return t.filter((s) => typeof s === 'string').join(' ');
  if (isObj(t) && typeof t.text === 'string') return t.text;
  return undefined;
}

function parseVegaLite(spec: Json): ParsedPlot {
  const warnings: string[] = [];
  const layers: Json[] = Array.isArray(spec.layer) ? (spec.layer as unknown[]).filter(isObj) : [spec];
  const datasets = isObj(spec.datasets) ? spec.datasets : {};
  const dataOf = (u: Json): unknown[] | null => {
    const data = isObj(u.data) ? u.data : isObj(spec.data) ? spec.data : null;
    if (!data) return null;
    if (Array.isArray(data.values)) return data.values;
    if (typeof data.name === 'string' && Array.isArray(datasets[data.name])) return datasets[data.name] as unknown[];
    if (typeof data.url === 'string') {
      throw new ParseError('This Vega-Lite chart loads its data from a URL. Paste a version with the data inline, in data.values.');
    }
    return null;
  };
  if (spec.transform || layers.some((l) => l.transform)) warnings.push('Vega-Lite transforms are not applied; the raw data values are described.');

  interface Unit {
    rows: Json[];
    x: Enc;
    y: Enc;
    color?: Enc;
    kind: PlotKind;
  }
  const units: Unit[] = [];
  for (const layer of layers) {
    const enc = (isObj(layer.encoding) ? layer.encoding : isObj(spec.encoding) ? spec.encoding : {}) as Record<string, Enc>;
    const merged = { ...(isObj(spec.encoding) ? (spec.encoding as Record<string, Enc>) : {}), ...enc };
    let xe = merged.x;
    let ye = merged.y;
    if (!xe?.field || !ye?.field) continue;
    const discrete = (e: Enc) => e.type === 'nominal' || e.type === 'ordinal';
    if (discrete(ye) && !discrete(xe)) [xe, ye] = [ye, xe]; // horizontal bars
    if (xe.aggregate || ye.aggregate) warnings.push('Aggregation in the encoding is not applied; each data row is one point.');
    const values = dataOf(layer);
    if (!values) continue;
    const color = merged.color?.field ? merged.color : merged.strokeDash?.field ? merged.strokeDash : merged.detail?.field ? merged.detail : undefined;
    units.push({ rows: values.filter(isObj), x: xe, y: ye, color, kind: markKind(layer.mark ?? spec.mark) });
  }
  if (units.length === 0) {
    throw new ParseError('This Vega-Lite chart has no inline data with an x and a y field, so there is nothing to describe.');
  }

  const u0 = units[0];
  const xTitle = u0.x.title ?? u0.x.axis?.title ?? u0.x.field ?? 'x';
  const yTitle = units.length === 1 || units.every((u) => u.y.field === u0.y.field) ? (u0.y.title ?? u0.y.axis?.title ?? u0.y.field ?? 'y') : null;
  const xType = u0.x.type ?? (u0.rows.every((r) => isNum(readNumber(getPath(r, u0.x.field as string)))) ? 'quantitative' : 'nominal');

  // Collect raw points per series name.
  const raw: Array<{ name: string; unit?: UnitInfo; pts: Array<[unknown, unknown]> }> = [];
  const get = (name: string, unit?: UnitInfo) => {
    let s = raw.find((r) => r.name === name);
    if (!s) {
      s = { name, ...(unit ? { unit } : {}), pts: [] };
      raw.push(s);
    }
    return s;
  };
  for (const u of units) {
    const yHead = parseHeader(u.y.title ?? u.y.axis?.title ?? (u.y.field as string));
    for (const r of u.rows) {
      const name = u.color?.field ? speakable(String(getPath(r, u.color.field) ?? 'other')) : units.length > 1 ? yHead.name : (yTitle ? parseHeader(yTitle).name : yHead.name);
      get(name, yHead.unit).pts.push([getPath(r, u.x.field as string), getPath(r, u.y.field as string)]);
    }
  }
  const title = titleText(spec.title);
  const kind = u0.kind;
  const { x, series } = buildXY(raw, xTitle, xType === 'quantitative' ? 'numeric' : xType === 'temporal' ? 'date' : xType === 'ordinal' || kind !== 'bar' ? 'ordered' : 'unordered', warnings);
  const y: AxisModel = yTitle ? axisFrom(yTitle) : { name: 'value' };
  const model = finalize({ kind, ...(title ? { title: speakable(title) } : {}), x, y, series, source: 'vega-lite' }, warnings);
  return { model, warnings };
}

function axisFrom(title: string): AxisModel {
  const h = parseHeader(title);
  return { name: h.name, ...(h.unit ? { unit: h.unit } : {}) };
}

/**
 * Turn raw (x, y) cells into series on a shared x axis. Numeric x stays numeric; otherwise x
 * becomes categories shared by all series (dates sorted by time, others in first-seen order).
 */
function buildXY(
  raw: Array<{ name: string; unit?: UnitInfo; pts: Array<[unknown, unknown]> }>,
  xTitle: string,
  mode: 'numeric' | 'date' | 'ordered' | 'unordered' | 'auto',
  warnings: string[],
): { x: AxisModel; series: SeriesModel[] } {
  const x = axisFrom(xTitle);
  const allX = raw.flatMap((r) => r.pts.map((p) => p[0]));
  let m = mode;
  if (m === 'auto') {
    const nums = allX.filter((v) => isNum(readNumber(v))).length;
    m = nums >= 0.8 * allX.length ? 'numeric' : allX.every((v) => typeof v === 'string' && !Number.isNaN(Date.parse(v))) ? 'date' : 'ordered';
  }
  let skipped = 0;
  let badY = 0;
  const series: SeriesModel[] = [];
  if (m === 'numeric') {
    for (const r of raw) {
      const points: Array<[number, number]> = [];
      for (const [cx, cy] of r.pts) {
        const xv = readNumber(cx);
        const yv = readNumber(cy);
        if (!isNum(xv)) skipped++;
        else if (!isNum(yv)) badY++;
        else points.push([xv, yv]);
      }
      series.push({ name: r.name, ...(r.unit ? { unit: r.unit } : {}), points });
    }
  } else {
    let cats: string[] = [];
    for (const v of allX) {
      if (v === null || v === undefined || v === '') continue;
      const s = speakable(String(v));
      if (!cats.includes(s)) cats.push(s);
    }
    if (m === 'date') {
      cats = [...cats].sort((a, b) => Date.parse(a) - Date.parse(b));
    }
    for (const r of raw) {
      const points: Array<[number, number]> = [];
      for (const [cx, cy] of r.pts) {
        if (cx === null || cx === undefined || cx === '') {
          skipped++;
          continue;
        }
        const yv = readNumber(cy);
        if (!isNum(yv)) badY++;
        else points.push([cats.indexOf(speakable(String(cx))), yv]);
      }
      series.push({ name: r.name, ...(r.unit ? { unit: r.unit } : {}), points });
    }
    x.categories = cats;
    x.ordered = m !== 'unordered';
    // Month names given out of calendar order are still in a meaningful order as listed.
    if (cats.length > 0 && cats.every((c) => MONTHS.includes(c.slice(0, 3).toLowerCase()))) x.ordered = true;
  }
  if (skipped) warnings.push(`Skipped ${plural(skipped, 'point')} with no usable ${x.name}.`);
  if (badY) warnings.push(`Skipped ${plural(badY, 'point')} whose value was missing or not a number.`);
  return { x, series };
}

// ---------------------------------------------------------------------------
// Plotly
// ---------------------------------------------------------------------------

function parsePlotly(obj: unknown): ParsedPlot {
  const warnings: string[] = [];
  const traces = (Array.isArray(obj) ? obj : (obj as Json).data) as unknown[];
  const layout = isObj(obj) && isObj(obj.layout) ? obj.layout : {};
  const raw: Array<{ name: string; pts: Array<[unknown, unknown]> }> = [];
  let kind: PlotKind | null = null;
  traces.forEach((t, i) => {
    if (!isObj(t)) return;
    const type = typeof t.type === 'string' ? t.type : 'scatter';
    if (!['scatter', 'scattergl', 'bar', 'line'].includes(type)) {
      warnings.push(`Trace ${i + 1} is a ${speakable(type)} chart, which is not supported, so it was left out.`);
      return;
    }
    let xs = Array.isArray(t.x) ? (t.x as unknown[]) : null;
    let ys = Array.isArray(t.y) ? (t.y as unknown[]) : [];
    if (t.orientation === 'h' && xs) [xs, ys] = [ys, xs];
    const pts: Array<[unknown, unknown]> = ys.map((yv, k) => [xs ? xs[k] : k, yv]);
    const name = typeof t.name === 'string' && t.name.trim() ? t.name : `trace ${i + 1}`;
    raw.push({ name, pts });
    const mode = typeof t.mode === 'string' ? t.mode : '';
    const k: PlotKind = type === 'bar' ? 'bar' : t.fill && t.fill !== 'none' ? 'area' : mode && !mode.includes('lines') ? 'scatter' : 'line';
    kind = kind ?? k;
  });
  if (raw.length === 0) throw new ParseError('This Plotly figure has no line, scatter or bar traces to describe.');
  const xTitle = titleText(isObj(layout.xaxis) ? layout.xaxis.title : undefined) ?? 'x';
  const yTitle = titleText(isObj(layout.yaxis) ? layout.yaxis.title : undefined);
  const named = raw.map((r) => {
    const h = parseHeader(r.name);
    return { name: h.name, ...(h.unit ? { unit: h.unit } : {}), pts: r.pts };
  });
  const finalKind: PlotKind = (kind as PlotKind | null) ?? 'line';
  const { x, series } = buildXY(named, xTitle, finalKind === 'bar' ? autoBar(named) : 'auto', warnings);
  const y: AxisModel = yTitle ? axisFrom(yTitle) : { name: 'value' };
  const title = titleText(layout.title);
  const model = finalize({ kind: finalKind, ...(title ? { title: speakable(title) } : {}), x, y, series, source: 'plotly' }, warnings);
  return { model, warnings };
}

function autoBar(raw: Array<{ pts: Array<[unknown, unknown]> }>): 'numeric' | 'unordered' | 'auto' {
  const allX = raw.flatMap((r) => r.pts.map((p) => p[0]));
  return allX.every((v) => isNum(readNumber(v))) ? 'numeric' : allX.every((v) => typeof v === 'string' && !Number.isNaN(Date.parse(v))) ? 'auto' : 'unordered';
}
