import { describe, expect, it } from 'vitest';
import { detectPlot, parsePlot } from '../modules/plot/parse';
import { DigitizeError, digitizePlot, dominantColor, type Rgb, type RgbaImage } from './digitize';

function blank(w: number, h: number): RgbaImage {
  return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(255) };
}
function put(img: RgbaImage, x: number, y: number, [r, g, b]: Rgb) {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return;
  const i = (y * img.width + x) * 4;
  img.data.set([r, g, b, 255], i);
}
/** Draw y = f(x) for x in [0, 1] into the image, with the y axis from 0 (bottom) to 1 (top). */
function draw(img: RgbaImage, f: (x: number) => number, color: Rgb, thick = 2) {
  for (let px = 0; px < img.width; px++) {
    const y = f((px + 0.5) / img.width);
    const py = Math.round((1 - y) * img.height - 0.5);
    for (let t = 0; t < thick; t++) put(img, px, py + t, color);
  }
}
const rows = (csv: string) =>
  csv
    .trim()
    .split('\n')
    .slice(1)
    .map((l) => l.split(',').map(Number));

describe('digitizePlot', () => {
  it('follows a coloured line and ignores black axes and grey grid lines', () => {
    const img = blank(200, 100);
    for (let x = 0; x < 200; x++) put(img, x, 99, [0, 0, 0]); // x axis
    for (let y = 0; y < 100; y++) put(img, 0, y, [0, 0, 0]); // y axis
    for (let x = 0; x < 200; x++) put(img, x, 50, [200, 200, 200]); // grid
    draw(img, (x) => 0.1 + 0.8 * x, [31, 119, 180]);
    const r = digitizePlot(img, { xMin: 0, xMax: 10, yMin: 0, yMax: 5, xLabel: 'time (s)', yLabel: 'voltage (V)' });
    expect(r.color).not.toBeNull();
    expect(r.csv.split('\n')[0]).toBe('time (s),voltage (V)');
    for (const [x, y] of rows(r.csv)) expect(y).toBeCloseTo(5 * (0.1 + 0.08 * x), 0);
    expect(r.coverage).toBeGreaterThan(0.95);
  });

  it('reads dark ink when the chart has no colour, skipping the axes', () => {
    const img = blank(120, 80);
    for (let x = 0; x < 120; x++) put(img, x, 79, [0, 0, 0]);
    for (let y = 0; y < 80; y++) put(img, 0, y, [0, 0, 0]);
    draw(img, (x) => 0.5 + 0.4 * Math.sin(2 * Math.PI * x), [20, 20, 20]);
    const r = digitizePlot(img, { xMin: 0, xMax: 1, yMin: -1, yMax: 1 });
    expect(r.color).toBeNull();
    const pts = rows(r.csv);
    const peak = pts.reduce((a, b) => (b[1] > a[1] ? b : a));
    expect(peak[0]).toBeCloseTo(0.25, 1);
    expect(peak[1]).toBeCloseTo(0.8, 1);
  });

  it('keeps the CSV to maxPoints rows and warns about gaps', () => {
    const img = blank(400, 50);
    draw(img, (x) => (x < 0.3 ? 0.5 : -1), [214, 39, 40]);
    const r = digitizePlot(img, { xMin: 0, xMax: 1, yMin: 0, yMax: 1, maxPoints: 50 });
    expect(r.points).toBeLessThanOrEqual(51);
    expect(r.warnings.some((w) => /only \d+%/.test(w))).toBe(true);
  });

  it('produces a CSV the plot module reads', async () => {
    const img = blank(300, 120);
    draw(img, (x) => Math.exp(-3 * x), [44, 160, 44]);
    const r = digitizePlot(img, { xMin: 0, xMax: 3, yMin: 0, yMax: 1, xLabel: 'time (s)', yLabel: 'charge (C)' });
    const input = { text: r.csv, filename: 'digitized.csv' };
    expect(detectPlot(input)).toBeGreaterThan(0.5);
    const parsed = parsePlot(input);
    expect(parsed.model.series).toHaveLength(1);
  });

  it('explains bad input', () => {
    expect(() => digitizePlot(blank(50, 50), { xMin: 0, xMax: 1, yMin: 0, yMax: 1 })).toThrow(DigitizeError);
    expect(() => digitizePlot(blank(50, 50), { xMin: 1, xMax: 1, yMin: 0, yMax: 1 })).toThrow(/different/);
    expect(() => digitizePlot(blank(2, 2), { xMin: 0, xMax: 1, yMin: 0, yMax: 1 })).toThrow(/too small/);
  });

  it('finds no colour in a black and white image', () => {
    const img = blank(40, 40);
    draw(img, () => 0.5, [0, 0, 0]);
    expect(dominantColor(img)).toBeNull();
  });
});
