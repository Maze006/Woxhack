import { describe, expect, it } from 'vitest';
import { ParseError } from '../../core/module';
import { validateTree } from '../../core/navnode';
import plot from './index';
import { detectPlot, parsePlot } from './parse';
import { parseHeader, sayQuantity, sayQuantityRange, resolveUnit } from './units';

const csv = (text: string) => parsePlot({ text, filename: 'data.csv' });

describe('headers and units', () => {
  it('reads the axis name and unit', () => {
    expect(parseHeader('time (s)')).toMatchObject({ name: 'time', unit: { many: 'seconds' } });
    expect(parseHeader('voltage [V]')).toMatchObject({ name: 'voltage', unit: { one: 'volt' } });
    expect(parseHeader('Speed, m/s')).toMatchObject({ name: 'speed', unit: { many: 'metres per second' } });
    expect(parseHeader('t / ms')).toMatchObject({ name: 't', unit: { many: 'milliseconds' } });
    expect(parseHeader('London temperature (C)')).toMatchObject({ name: 'London temperature', unit: { many: 'degrees Celsius' } });
    expect(parseHeader('trial number')).toEqual({ name: 'trial number' });
  });
  it('says values with units, SI prefixes and negatives', () => {
    const v = resolveUnit('V');
    expect(sayQuantity(-3.2, v)).toBe('minus 3.2 volts');
    expect(sayQuantity(1, v)).toBe('1 volt');
    expect(sayQuantity(0.005, v)).toBe('5 milli-volts');
    expect(sayQuantity(0.00002, undefined)).toContain('to the minus 5');
    expect(sayQuantityRange(0, 10, resolveUnit('s'))).toBe('0 to 10 seconds');
  });
});

describe('CSV and TSV', () => {
  it('reads several series with a shared y name', () => {
    const { model, warnings } = csv('month,London temperature (°C),Sydney temperature (°C)\nJan,5,23\nFeb,6,22');
    expect(warnings).toEqual([]);
    expect(model.series.map((s) => s.name)).toEqual(['London', 'Sydney']);
    expect(model.y).toMatchObject({ name: 'temperature', unit: { symbol: '°C' } });
    expect(model.x.categories).toEqual(['Jan', 'Feb']);
  });
  it('sorts unsorted x and warns', () => {
    const { model, warnings } = csv('t,v\n2,20\n0,0\n1,10');
    expect(model.series[0].points).toEqual([[0, 0], [1, 10], [2, 20]]);
    expect(warnings.join(' ')).toContain('have been sorted');
  });
  it('skips missing values, text values and non-numeric rows, with warnings', () => {
    const { model, warnings } = csv('t,v\n0,1\n1,\n2,NaN\n3,abc\noops,4\n5,6\n6,7\n7,8\n8,9');
    expect(model.series[0].points).toEqual([[0, 1], [5, 6], [6, 7], [7, 8], [8, 9]]);
    const all = warnings.join(' ');
    expect(all).toContain('2 missing values');
    expect(all).toContain('1 value that is not a number');
    expect(all).toContain('Skipped 1 row');
  });
  it('reads tab, semicolon (with decimal commas) and space separated data', () => {
    expect(parsePlot({ text: 'x\ty\n1\t2\n2\t3', filename: 'a.tsv' }).model.series[0].points).toEqual([[1, 2], [2, 3]]);
    expect(csv('x;y\n1,5;2,5\n2,5;3,5').model.series[0].points).toEqual([[1.5, 2.5], [2.5, 3.5]]);
    expect(csv('x y\n1 2\n2 3').model.series[0].points).toEqual([[1, 2], [2, 3]]);
  });
  it('copes without a header row', () => {
    const { model, warnings } = csv('1,2\n2,3');
    expect(model.series[0]).toMatchObject({ name: 'y', points: [[1, 2], [2, 3]] });
    expect(warnings.join(' ')).toContain('no header row');
  });
  it('rejects input with nothing to plot', () => {
    expect(() => csv('')).toThrow(ParseError);
    expect(() => csv('a,b')).toThrow(/no data rows/);
    expect(() => csv('a\n1\n2')).toThrow(/two columns/);
    expect(() => csv('a,b\n1,x\n2,y')).toThrow(/nothing to plot/);
  });
});

describe('Vega-Lite and Plotly', () => {
  it('splits a Vega-Lite color field into series', () => {
    const spec = {
      mark: 'line',
      data: { values: [{ t: 0, v: 1, who: 'a' }, { t: 1, v: 2, who: 'a' }, { t: 0, v: 3, who: 'b' }] },
      encoding: { x: { field: 't', type: 'quantitative' }, y: { field: 'v', type: 'quantitative' }, color: { field: 'who' } },
    };
    const { model } = parsePlot({ text: JSON.stringify(spec) });
    expect(model.series.map((s) => [s.name, s.points.length])).toEqual([['a', 2], ['b', 1]]);
  });
  it('reads a Vega-Lite bar chart with named categories as unordered', () => {
    const spec = {
      mark: 'bar',
      data: { values: [{ fruit: 'apple', n: 3 }, { fruit: 'pear', n: 9 }] },
      encoding: { x: { field: 'fruit', type: 'nominal' }, y: { field: 'n', type: 'quantitative' } },
    };
    const { model } = parsePlot({ text: JSON.stringify(spec) });
    expect(model).toMatchObject({ kind: 'bar', x: { categories: ['apple', 'pear'], ordered: false } });
  });
  it('explains a Vega-Lite chart whose data is only a URL', () => {
    const spec = { mark: 'line', data: { url: 'x.csv' }, encoding: { x: { field: 'a' }, y: { field: 'b' } } };
    expect(() => parsePlot({ text: JSON.stringify(spec) })).toThrow(/from a URL/);
  });
  it('reads Plotly traces and axis titles in both title forms', () => {
    const fig = { data: [{ y: [1, null, 3], name: 'first' }], layout: { xaxis: { title: 'step' }, yaxis: { title: { text: 'height (cm)' } } } };
    const { model, warnings } = parsePlot({ text: JSON.stringify(fig) });
    expect(model.x.name).toBe('step');
    expect(model.y).toMatchObject({ name: 'height', unit: { many: 'centimetres' } });
    expect(model.series[0].points).toEqual([[0, 1], [2, 3]]);
    expect(warnings.join(' ')).toContain('missing');
  });
  it('rejects broken JSON and unrelated JSON', () => {
    expect(() => parsePlot({ text: '{"data":' })).toThrow(/could not be read/);
    expect(() => parsePlot({ text: '{"hello":1}' })).toThrow(ParseError);
  });
});

describe('detect', () => {
  const score = (text: string, filename?: string) => detectPlot({ text, ...(filename ? { filename } : {}) });
  it('recognises plot data', () => {
    expect(score('time (s),v\n0,1\n1,2\n2,3')).toBeGreaterThan(0.8);
    expect(score('x\ty\n0\t1\n1\t2\n2\t3')).toBeGreaterThan(0.8);
    expect(score('{"data":[{"y":[1,2]}]}')).toBeGreaterThan(0.8);
    for (const s of plot.samples) expect(score(s.input.text)).toBeGreaterThan(0.8);
  });
  it('does not grab equations, DOT graphs, netlists or prose', () => {
    expect(score('x = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}')).toBe(0);
    expect(score('a^2 + b^2 = c^2')).toBe(0);
    expect(score('\\begin{aligned} a &= 1, b \\\\ c &= 2 \\end{aligned}')).toBe(0);
    expect(score('digraph {\n  q0 -> q1 [label="0,1"];\n  q1 -> q0;\n}')).toBe(0);
    expect(score('* RC filter\nV1 in 0 AC 1\nR1 in out 1k\nC1 out 0 100n\n.end')).toBeLessThan(0.3);
    expect(score('Hello, this is a sentence.\nAnd another, with a comma.')).toBeLessThan(0.3);
    expect(score('<math><mi>x</mi></math>')).toBe(0);
  });
});

describe('module', () => {
  it('parses edge cases into valid trees', async () => {
    const inputs = [
      'x,y\n1,5', // single point
      'x,y\n0,3\n1,3\n2,3', // constant
      'x,y\n0,-5\n1,-2\n2,-9', // negative only
      'x,y\n3,1\n1,NaN\n2,5\n0,0', // unsorted with NaN
      'x,a,b\n1,1,\n2,,2', // series that do not overlap
      'name,score (%)\nAsha,70\nBen,90\n{odd} <b>,40',
    ];
    for (const text of inputs) {
      const { tree } = await plot.parse({ text, filename: 't.csv' });
      expect(validateTree(tree), text).toEqual([]);
      expect(JSON.stringify(tree)).not.toMatch(/NaN|undefined/);
    }
  });
  it('describes a single point and a constant series in plain words', async () => {
    const one = await plot.parse({ text: 'x,y\n1,5', filename: 't.csv' });
    expect(one.tree.summary).toBe('There is only one point: 5 at 1.');
    const flat = await plot.parse({ text: 'time (s),v (V)\n0,3\n1,3\n2,3', filename: 't.csv' });
    expect(flat.tree.summary).toBe('The v stays at 3 volts the whole time.');
  });
  it('groups long data into chunks of 20', async () => {
    const rows = Array.from({ length: 45 }, (_, i) => `${i},${i * i}`).join('\n');
    const { tree } = await plot.parse({ text: `x,y\n${rows}`, filename: 't.csv' });
    const data = tree.children[1].children[0].children.find((c) => c.kind === 'data')!;
    expect(data.children.map((c) => c.label)).toEqual(['Points 1 to 20', 'Points 21 to 40', 'Points 41 to 45']);
    expect(data.children[2].children).toHaveLength(5);
  });
  it('does not split 20 points into groups', async () => {
    const rows = Array.from({ length: 20 }, (_, i) => `${i},${i}`).join('\n');
    const { tree } = await plot.parse({ text: `x,y\n${rows}`, filename: 't.csv' });
    const data = tree.children[1].children[0].children.find((c) => c.kind === 'data')!;
    expect(data.children).toHaveLength(20);
  });
});
