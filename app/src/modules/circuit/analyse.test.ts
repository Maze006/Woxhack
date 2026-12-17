import { describe, expect, it } from 'vitest';
import { analyse, leaves } from './analyse';
import type { SPTree } from './analyse';
import { sayTree } from './describe';
import { samples } from './samples';
import { parseNetlist } from './spice';

const run = (...lines: string[]) => analyse(parseNetlist(['t', ...lines].join('\n')));
const sample = (id: string) => analyse(parseNetlist(samples.find((s) => s.id === id)!.input.text));
const near = (actual: number | undefined, expected: number) => {
  expect(actual).toBeDefined();
  expect(Math.abs((actual as number) - expected) / Math.abs(expected)).toBeLessThan(0.001);
};

describe('series and parallel reduction', () => {
  it('adds series resistors and combines parallel ones', () => {
    const series = run('V1 in 0 10', 'R1 in a 100', 'R2 a 0 200');
    expect(series.structure.fullyReduced).toBe(true);
    expect(series.structure.blocks[0].type).toBe('series');
    const par = run('V1 in 0 10', 'R1 in 0 200', 'R2 in 0 300');
    expect(par.structure.blocks[0].type).toBe('parallel');
    expect(par.req).toMatchObject({ ok: true });
    near((par.req as { ohms: number }).ohms, 120);
  });
  it('matches the hand calculation for the series-parallel sample: 100 + (200 || 300 = 120) + 180 = 400', () => {
    const a = sample('series-parallel');
    expect(a.req?.ok).toBe(true);
    const req = a.req as { ohms: number; tree: SPTree };
    near(req.ohms, 400);
    expect(sayTree(req.tree)).toBe('R2 and R3 in parallel, then in series with R1 and R4');
    expect(leaves(req.tree).sort()).toEqual(['R1', 'R2', 'R3', 'R4']);
    near(Math.abs(a.dc!.currents.get('V1')!), 0.03);
    expect(a.loops).toBe(2);
  });
  it('reports a Wheatstone bridge as not reducible (solved value 17000/71 ohms)', () => {
    const a = run('V1 in 0 10', 'R1 in a 100', 'R2 in b 200', 'R3 a 0 300', 'R4 b 0 400', 'R5 a b 500');
    expect(a.structure.fullyReduced).toBe(false);
    expect(a.req).toMatchObject({ ok: false, reason: 'bridge' });
    near((a.req as { solvedOhms: number }).solvedOhms, 17000 / 71);
    expect(a.pattern).toBeNull();
    expect(a.loops).toBe(3);
  });
  it('handles a balanced bridge', () => {
    const a = run('V1 in 0 10', 'R1 in a 100', 'R2 in b 200', 'R3 a 0 300', 'R4 b 0 600', 'R5 a b 500');
    near((a.req as { solvedOhms: number }).solvedOhms, 800 / 3);
    near(a.dc!.voltages.get('a'), 7.5);
    expect(Math.abs(a.dc!.currents.get('R5')!)).toBeLessThan(1e-9);
  });
  it('warns about floating nodes, disconnected parts, shorts and missing ground', () => {
    const texts = (lines: string[]) => run(...lines).warnings.map((w) => w.text).join(' ');
    expect(texts(['V1 in 0 5', 'R1 in 0 1k', 'R2 in x 1k'])).toContain('floating');
    expect(texts(['V1 in 0 5', 'R1 in 0 1k', 'R2 p q 1k', 'R3 p q 1k'])).toContain('not connected');
    expect(texts(['V1 in 0 5', 'R1 in in 1k', 'R2 in 0 1k'])).toContain('shorted');
    expect(texts(['V1 a b 5', 'R1 a b 1k'])).toContain('no ground');
    expect(texts(['R1 a 0 1k', 'R2 a 0 1k'])).toContain('no voltage or current source');
  });
});

describe('pattern library', () => {
  it('finds each sample pattern and no other', () => {
    expect(sample('rc-lowpass').pattern?.id).toBe('rc-lowpass');
    expect(sample('voltage-divider').pattern?.id).toBe('voltage-divider');
    expect(sample('series-parallel').pattern).toBeNull();
    expect(sample('led-resistor').pattern?.id).toBe('led-resistor');
  });
  it('computes the sample numbers', () => {
    near(sample('rc-lowpass').pattern?.cutoffHz, 159.1549);
    near(sample('voltage-divider').pattern?.outputVolts, 6);
    near(sample('led-resistor').pattern?.ledCurrent, 7 / 330);
  });
  it('matches on structure, not names, in either line order', () => {
    const a = run('Vs n1 0 5', 'Cload n2 0 100n', 'Rfoo n1 n2 10k');
    expect(a.pattern?.id).toBe('rc-lowpass');
    near(a.pattern?.cutoffHz, 159.1549);
  });
  it('RC high-pass and RL filters', () => {
    const hp = run('V1 in 0 AC 1', 'C1 in out 100n', 'R1 out 0 10k').pattern;
    expect(hp?.id).toBe('rc-highpass');
    near(hp?.cutoffHz, 159.1549);
    const lp = run('V1 in 0 AC 1', 'L1 in out 10m', 'R1 out 0 100').pattern;
    expect(lp?.id).toBe('rl-lowpass');
    near(lp?.cutoffHz, 1591.549);
    expect(run('V1 in 0 AC 1', 'R1 in out 100', 'L1 out 0 10m').pattern?.id).toBe('rl-highpass');
  });
  it('RLC series and parallel', () => {
    const s = run('V1 in 0 AC 1', 'R1 in a 10', 'L1 a b 10m', 'C1 b 0 1u').pattern;
    expect(s?.id).toBe('rlc-series');
    near(s?.resonantHz, 1591.549);
    near(s?.qFactor, 10);
    const p = run('V1 in 0 AC 1', 'R1 in t 1k', 'L1 t 0 10m', 'C1 t 0 1u').pattern;
    expect(p?.id).toBe('rlc-parallel');
    near(p?.resonantHz, 1591.549);
    expect(run('I1 0 t 1m', 'R1 t 0 1k', 'L1 t 0 10m', 'C1 t 0 1u').pattern?.id).toBe('rlc-parallel');
  });
  it('half-wave rectifier, and a backwards LED', () => {
    const r = run('V1 in 0 SIN(0 10 50)', 'D1 in out 1N4148', 'R1 out 0 1k').pattern;
    expect(r?.id).toBe('half-wave-rectifier');
    near(r?.outputVolts, 9.3);
    const back = run('V1 in 0 9', 'R1 in a 330', 'D1 0 a LED');
    expect(back.pattern?.forwardBiased).toBe(false);
    expect(back.warnings.map((w) => w.text).join(' ')).toContain('backwards');
  });
  it('does not match near misses', () => {
    expect(run('V1 in 0 5', 'R1 in out 1k', 'R2 out 0 1k', 'R3 out 0 1k').pattern).toBeNull();
    expect(run('V1 in 0 5', 'C1 in out 1u', 'C2 out 0 1u').pattern).toBeNull();
    expect(run('V1 in 0 5', 'R1 in out 1k', 'D1 out 0 1N4148').pattern).toBeNull();
    expect(run('V1 in 0 5', 'V2 x 0 5', 'R1 in out 1k', 'C1 out 0 1u', 'R2 x 0 1k').pattern).toBeNull();
    expect(run('V1 in 0 5', 'R1 in out 1k', 'C1 out 0 1u', 'R2 p q 1k').pattern).toBeNull();
  });
});
