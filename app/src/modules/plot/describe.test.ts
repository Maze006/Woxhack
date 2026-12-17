import { describe, expect, it } from 'vitest';
import { findById, validateTree, walk, type NavNode } from '../../core/navnode';
import { analyzePlot } from './describe';
import plot from './index';
import { parsePlot } from './parse';

async function sample(id: string): Promise<NavNode> {
  const s = plot.samples.find((x) => x.id === id)!;
  const { tree, warnings } = await plot.parse(s.input);
  expect(warnings).toEqual([]);
  return tree;
}
const stats = (id: string) => analyzePlot(parsePlot(plot.samples.find((x) => x.id === id)!.input).model);
const speech = (tree: NavNode, id: string) => findById(tree, id)!.speech.normal;

describe('every sample', () => {
  it.each(plot.samples.map((s) => s.id))('%s gives a valid tree with sound and highlight on every node', async (id) => {
    const tree = await sample(id);
    expect(validateTree(tree)).toEqual([]);
    expect(tree.summary).toBeTruthy();
    walk(tree, (n) => {
      expect(n.highlight, n.id).toBeTruthy();
      if (n.children.length === 0 && n.id.endsWith('-crossings')) return;
      expect(n.sonify, n.id).toBeTruthy();
      for (const s of n.sonify!.series) {
        expect(s.points.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1])), n.id).toBe(true);
      }
    });
    expect(tree.children.map((c) => c.label)).toEqual(expect.arrayContaining(['Axes']));
  });
});

describe('damped sine sample', () => {
  it('is a damped oscillation with the right first peak and period', () => {
    const s = stats('damped-sine').stats[0];
    expect(s.n).toBe(201);
    expect(s.shape.kind).toBe('damped-oscillation');
    // v = 5 e^(-t/4) sin(πt): period 2, first peak where tan(πt) = 4π, at t ≈ 0.475, v ≈ 4.42.
    expect(s.period).toBeCloseTo(2, 1);
    expect(s.peaks).toHaveLength(5);
    expect(Math.abs(s.peaks[0].x - 0.475)).toBeLessThan(0.08);
    expect(Math.abs(s.peaks[0].y - 4.42)).toBeLessThan(0.1);
    expect(s.zeroCrossings).toHaveLength(9);
    expect(s.zeroCrossings[0].x).toBeCloseTo(1, 1);
    expect(s.outliers).toEqual([]);
  });
  it('says so, overview first', async () => {
    const tree = await sample('damped-sine');
    expect(tree.speech.normal).toBe('Line plot of voltage against time, 1 series, time 0 to 10 seconds.');
    expect(tree.summary).toBe('The voltage swings up and down and slowly dies away. Each swing takes about 2 seconds.');
    expect(tree.children.map((c) => c.id)).toEqual(['axes', 'series']);
    expect(findById(tree, 's0')!.children.map((c) => c.kind)).toEqual(['segments', 'key-points', 'data']);
    expect(speech(tree, 's0-seg0')).toBe('Segment 1 of 11: rises from 0.015 to 4.45 volts between 0 and 0.45 seconds.');
    expect(speech(tree, 's0-peak0')).toBe('Peak 1 of 5: 4.45 volts at 0.45 seconds.');
    expect(speech(tree, 's0-data')).toBe('Data: 201 points, in 11 groups of up to 20.');
    expect(speech(tree, 's0-p0')).toBe('Point 1 of 201: time 0 seconds, voltage 0.015 volts.');
  });
  it('plays just the part that is focused', async () => {
    const tree = await sample('damped-sine');
    const whole = findById(tree, 's0')!.sonify!;
    const seg = findById(tree, 's0-seg1')!.sonify!;
    expect(whole.durationMs).toBe(4000);
    expect(whole.series[0].points).toHaveLength(201);
    expect(seg.series[0].points[0][0]).toBeCloseTo(0.45, 2);
    expect(seg.series[0].points.at(-1)![0]).toBeCloseTo(1.5, 2);
    expect(seg.durationMs).toBeLessThan(1000);
    expect(seg.yRange).toEqual(whole.yRange);
    const kinds = new Set(whole.markers!.map((m) => m.kind));
    expect(kinds).toEqual(new Set(['gridline', 'max', 'min', 'zero']));
  });
});

describe('city temperatures sample', () => {
  it('finds the two crossing months', async () => {
    const [pair] = stats('city-temperatures').comparisons;
    expect(pair.cmp!.crossings.map((c) => [Math.floor(c.x), Math.ceil(c.x)])).toEqual([[4, 5], [7, 8]]);
    const tree = await sample('city-temperatures');
    expect(speech(tree, 'cmp-0-1-crossings')).toBe('London and Sydney cross twice: between May and June and between August and September.');
    expect(speech(tree, 'cmp-0-1-higher')).toBe(
      'London is higher from June to August. Sydney is higher from January to May and from September to December.',
    );
    expect(speech(tree, 'cmp-0-1-average')).toContain('Sydney is 7 degrees Celsius higher than London');
  });
  it('describes each city', async () => {
    const tree = await sample('city-temperatures');
    expect(tree.speech.normal).toBe('Line plot of temperature against month, 2 series, month January to December.');
    expect(findById(tree, 's0')!.summary).toBe('London\'s temperature rises until July, then falls.');
    expect(speech(tree, 's1-min')).toBe('Minimum: 13.4 degrees Celsius in July.');
    expect(speech(tree, 's0-p5')).toBe('Point 6 of 12: month June, London 16.8 degrees Celsius.');
    const both = findById(tree, 'cmp')!.sonify!;
    expect(both.series.map((s) => s.name)).toEqual(['London', 'Sydney']);
    expect(both.markers!.filter((m) => m.kind === 'crossing')).toHaveLength(2);
  });
});

describe('Vega-Lite and Plotly samples', () => {
  it('free fall: two accelerating curves, Earth always higher', async () => {
    const tree = await sample('free-fall');
    expect(tree.speech.normal).toBe('Line plot of distance fallen against time, 2 series, time 0 to 3 seconds.');
    expect(findById(tree, 's0')!.summary).toBe('Earth\'s distance fallen rises faster and faster.');
    expect(speech(tree, 'cmp-0-1-higher')).toBe('Earth is higher the whole way.');
    expect(speech(tree, 's0-max')).toBe('Maximum: 44.1 metres at 3 seconds.');
  });
  it('RC charging: exponential curves that cross once', async () => {
    const st = stats('rc-charging');
    expect(st.stats.map((s) => s.shape.kind)).toEqual(['exponential-decay', 'exponential-decay']);
    // 5(1 - e^(-t/10)) = 5 e^(-t/10) at t = 10 ln 2 = 6.93 ms.
    expect(st.comparisons[0].cmp!.crossings[0].x).toBeCloseTo(6.93, 0);
    const tree = await sample('rc-charging');
    expect(findById(tree, 's0')!.summary).toBe(
      'The capacitor voltage rises quickly at first, then more and more slowly, levelling off near 5 volts.',
    );
    expect(findById(tree, 's1')!.summary).toContain('levelling off near 0 volts');
    expect(speech(tree, 's0')).toContain('with time constant 10 milliseconds');
  });
});
