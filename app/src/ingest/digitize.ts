/**
 * Plot-image digitizer (plan phase P6): turns the pixels of a chart's plotting area into a CSV
 * that the plot module can read. No AI and no guessing: the user gives the axis ranges of the
 * region they selected, and every point in the CSV comes from a coloured (or dark) pixel in it.
 *
 * Method: pick the curve colour (the most common saturated colour, or dark ink when the chart has
 * none), drop rows and columns that are almost entirely that colour (axes and grid lines), then
 * take the middle of the matching pixels in each column and map it to data coordinates.
 */

/** The pixels of the selected region, as from CanvasRenderingContext2D.getImageData. */
export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export type Rgb = [number, number, number];

export interface DigitizeOptions {
  /** Data values at the left and right edges of the region. */
  xMin: number;
  xMax: number;
  /** Data values at the bottom and top edges of the region. */
  yMin: number;
  yMax: number;
  xLabel?: string;
  yLabel?: string;
  /** Curve colour; 'auto' (default) picks the most common saturated colour, else dark ink. */
  color?: Rgb | 'auto';
  /** Largest RGB distance from the curve colour that still counts as the curve (default 70). */
  tolerance?: number;
  /** Most rows in the CSV (default 200). */
  maxPoints?: number;
}

export interface DigitizeResult {
  csv: string;
  /** Number of data rows in the CSV. */
  points: number;
  /** The colour that was followed, or null for dark ink. */
  color: Rgb | null;
  /** Share of columns (0..1) that contained the curve. */
  coverage: number;
  warnings: string[];
}

export class DigitizeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DigitizeError';
  }
}

function hsl(r: number, g: number, b: number): { s: number; l: number } {
  const max = Math.max(r, g, b) / 255;
  const min = Math.min(r, g, b) / 255;
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  return { s, l };
}

const isSaturated = (r: number, g: number, b: number) => {
  const { s, l } = hsl(r, g, b);
  return s > 0.35 && l > 0.12 && l < 0.88;
};
const isDark = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b < 100;

/** The most common saturated colour (quantised to 32 levels per channel), or null if none. */
export function dominantColor(img: RgbaImage): Rgb | null {
  const counts = new Map<number, { n: number; r: number; g: number; b: number }>();
  const { data } = img;
  let saturated = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    if (!isSaturated(r, g, b)) continue;
    saturated++;
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const c = counts.get(key);
    if (c) {
      c.n++;
      c.r += r;
      c.g += g;
      c.b += b;
    } else counts.set(key, { n: 1, r, g, b });
  }
  // A few anti-aliased pixels are not a curve.
  if (saturated < Math.max(8, (img.width * img.height) / 5000)) return null;
  let best: { n: number; r: number; g: number; b: number } | null = null;
  for (const c of counts.values()) if (!best || c.n > best.n) best = c;
  return best ? [Math.round(best.r / best.n), Math.round(best.g / best.n), Math.round(best.b / best.n)] : null;
}

/** Round to about 4 significant figures of the axis range, without float noise. */
function fmt(v: number, range: number): string {
  const step = Math.pow(10, Math.floor(Math.log10(Math.abs(range) || 1)) - 3);
  const decimals = Math.max(0, -Math.floor(Math.log10(step)));
  const s = (Math.round(v / step) * step).toFixed(Math.min(decimals, 10));
  return s === '-0' || /^-0\.0*$/.test(s) ? s.slice(1) : s;
}

function csvCell(s: string): string {
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function digitizePlot(img: RgbaImage, opts: DigitizeOptions): DigitizeResult {
  const { width: w, height: h, data } = img;
  if (w < 4 || h < 4) throw new DigitizeError('The selected region is too small. Select the whole plotting area of the chart.');
  for (const [name, v] of [['x minimum', opts.xMin], ['x maximum', opts.xMax], ['y minimum', opts.yMin], ['y maximum', opts.yMax]] as const) {
    if (!Number.isFinite(v)) throw new DigitizeError(`The ${name} is not a number.`);
  }
  if (opts.xMin === opts.xMax) throw new DigitizeError('The x minimum and maximum must be different.');
  if (opts.yMin === opts.yMax) throw new DigitizeError('The y minimum and maximum must be different.');

  const color = opts.color === undefined || opts.color === 'auto' ? dominantColor(img) : opts.color;
  const tol2 = (opts.tolerance ?? 70) ** 2;
  const match = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (data[i + 3] < 128) continue;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      let ok: boolean;
      if (color) {
        const dr = r - color[0];
        const dg = g - color[1];
        const db = b - color[2];
        ok = dr * dr + dg * dg + db * db <= tol2;
      } else ok = isDark(r, g, b);
      if (ok) match[y * w + x] = 1;
    }
  }

  // Axes and grid lines: rows or columns where most pixels match. A curve never fills them.
  const rowFull = new Uint8Array(h);
  const colFull = new Uint8Array(w);
  for (let y = 0; y < h; y++) {
    let n = 0;
    for (let x = 0; x < w; x++) n += match[y * w + x];
    if (n > 0.7 * w) rowFull[y] = 1;
  }
  for (let x = 0; x < w; x++) {
    let n = 0;
    for (let y = 0; y < h; y++) n += match[y * w + x];
    if (n > 0.7 * h) colFull[x] = 1;
  }

  // Middle of the matching pixels in each column (median keeps one stray pixel from pulling it).
  const colY: (number | null)[] = new Array(w).fill(null);
  let found = 0;
  for (let x = 0; x < w; x++) {
    if (colFull[x]) continue;
    const ys: number[] = [];
    for (let y = 0; y < h; y++) if (match[y * w + x] && !rowFull[y]) ys.push(y);
    if (ys.length === 0) continue;
    colY[x] = ys[ys.length >> 1];
    found++;
  }
  const usable = w - colFull.reduce((a, b) => a + b, 0);
  const coverage = usable > 0 ? found / usable : 0;
  if (found < 3) {
    throw new DigitizeError(
      color
        ? 'I could not find a curve in the selected region. Select only the plotting area, inside the axes.'
        : 'I could not find a curve in the selected region. The chart may be too faint; select only the plotting area, inside the axes.',
    );
  }

  const maxPoints = Math.max(2, opts.maxPoints ?? 200);
  const cols = colY.map((y, x) => (y === null ? -1 : x)).filter((x) => x >= 0);
  const stride = Math.max(1, cols.length / maxPoints);
  const picked: number[] = [];
  for (let k = 0; k < cols.length && picked.length < maxPoints; k++) {
    const idx = Math.floor(k * stride);
    if (idx >= cols.length) break;
    if (picked[picked.length - 1] !== cols[idx]) picked.push(cols[idx]);
  }
  if (picked[picked.length - 1] !== cols[cols.length - 1] && picked.length < maxPoints + 1) picked.push(cols[cols.length - 1]);

  const xRange = opts.xMax - opts.xMin;
  const yRange = opts.yMax - opts.yMin;
  const xLabel = opts.xLabel?.trim() || 'x';
  const yLabel = opts.yLabel?.trim() || 'y';
  const lines = [`${csvCell(xLabel)},${csvCell(yLabel)}`];
  for (const x of picked) {
    const px = (x + 0.5) / w;
    const py = ((colY[x] as number) + 0.5) / h;
    lines.push(`${fmt(opts.xMin + px * xRange, xRange)},${fmt(opts.yMax - py * yRange, yRange)}`);
  }

  const warnings: string[] = [];
  if (coverage < 0.6) {
    warnings.push(
      `The curve was found in only ${Math.round(coverage * 100)}% of the region's width, so parts of it may be missing.`,
    );
  }
  warnings.push('These values were measured from an image, so they are approximate.');
  return { csv: lines.join('\n') + '\n', points: picked.length, color, coverage, warnings };
}
