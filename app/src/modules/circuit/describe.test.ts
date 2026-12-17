import { describe, expect, it } from 'vitest';
import { countNodes, findById, validateTree, walk } from '../../core/navnode';
import type { NavNode } from '../../core/navnode';
import { describeCircuit } from './describe';
import { detect } from './detect';
import circuit from './index';
import { samples } from './samples';

const say = (t: NavNode, id: string) => findById(t, id)!.speech.normal;
const treeFor = (id: string) => describeCircuit(samples.find((s) => s.id === id)!.input.text).tree;
function allSpeech(t: NavNode): string {
  const out: string[] = [];
  walk(t, (n) => {
    out.push(n.speech.brief, n.speech.normal, n.speech.verbose, n.summary ?? '', n.label);
    for (const l of n.links ?? []) out.push(l.label);
  });
  return out.join('\n');
}

describe('sample trees', () => {
  it('are valid, warning-free, and have the four categories', () => {
    for (const s of samples) {
      const r = describeCircuit(s.input.text);
      expect(validateTree(r.tree), s.id).toEqual([]);
      expect(r.warnings, s.id).toEqual([]);
      expect(r.tree.children.map((c) => c.id)).toEqual(['components', 'nodes', 'structure', 'analysis']);
      expect(countNodes(r.tree)).toBeGreaterThan(10);
      expect(allSpeech(r.tree)).not.toMatch(/undefined|NaN|null|Ω|µ/);
    }
  });
  it('describes the RC filter', () => {
    const t = treeFor('rc-lowpass');
    expect(t.speech.normal).toBe(
      'RC low-pass filter: a 5 volt source, R1 10 kilo-ohms in series, C1 100 nano-farads to ground, cutoff frequency 159 hertz.',
    );
    expect(t.summary).toContain('low-pass filter');
    expect(say(t, 'analysis-cutoff')).toBe('Cutoff frequency: 159 hertz');
    expect(say(t, 'comp-R1')).toBe('resistor R1, 10 kilo-ohms, between node in and node out');
    expect(say(t, 'node-out')).toBe('node out: connects R1 and C1');
    expect(say(t, 'node-0')).toContain('ground: connects');
  });
  it('lets you walk the wires with links', () => {
    const t = treeFor('rc-lowpass');
    expect(findById(t, 'comp-R1')!.links).toEqual([
      { label: 'follow wire to node in', targetId: 'node-in' },
      { label: 'follow wire to node out', targetId: 'node-out' },
    ]);
    expect(findById(t, 'node-out')!.links!.map((l) => l.targetId)).toEqual(['comp-R1', 'comp-C1']);
  });
  it('describes the other samples', () => {
    expect(treeFor('voltage-divider').speech.normal).toContain('output 6 volts at node out');
    const sp = treeFor('series-parallel');
    expect(say(sp, 'analysis-req')).toBe('Equivalent resistance: 400 ohms');
    expect(say(sp, 'structure')).toContain('R2 and R3 in parallel, then in series with R1 and R4');
    const led = treeFor('led-resistor');
    expect(say(led, 'analysis-led-current')).toContain('about 21.2 milli-amps');
    expect(say(led, 'analysis-led-current')).toContain('2 volt forward drop');
  });
  it('stays valid for other circuits, including awkward names', () => {
    const inputs = [
      'b\nV1 in 0 10\nR1 in a 100\nR2 in b 200\nR3 a 0 300\nR4 b 0 400\nR5 a b 500',
      't\nV1 in 0 AC 1\nR1 in a 10\nL1 a b 10m\nC1 b 0 1u',
      't\nV1 in 0 AC 1\nR1 in t 1k\nL1 t 0 10m\nC1 t 0 1u',
      't\nV1 in 0 SIN(0 10 50)\nD1 in out 1N4148\nR1 out 0 1k',
      't\nV1 in 0 5\nR1 in {x} 1k\nR2 {x} <y> 1k\nS1 <y> 0 OFF',
      't\nV1 a b 5\nI1 c 0 1m\nR1 a a 1k\nR2 p q 1k',
      'R1 a b 1k\nR2 b c 1k',
      't\nV1 in 0 5',
      't\nV1 in 0 5\nR1 in x 1k',
    ];
    for (const text of inputs) expect(validateTree(describeCircuit(text).tree), text).toEqual([]);
    expect(say(describeCircuit(inputs[0]).tree, 'analysis-req')).toContain('not series-parallel reducible');
  });
});

describe('module', () => {
  it('detects netlists and leaves other formats alone', () => {
    for (const s of samples) expect(detect({ text: s.input.text }), s.id).toBeGreaterThan(0.6);
    expect(detect({ text: '', filename: 'a.cir' })).toBeGreaterThan(0.9);
    for (const text of [
      'x,y\n1,2\n2,4',
      'time voltage current\n0 1 2',
      'digraph { a -> b }',
      'start: q0\nq0 --1--> q1',
      '\\frac{a}{b}',
      'x = 1 + 2',
      'I am going home today\nSee you soon my friend',
      '<?xml version="1.0"?><structure/>',
    ]) {
      expect(detect({ text }), text).toBeLessThan(0.3);
    }
  });
  it('parses through the StemModule contract', async () => {
    for (const s of circuit.samples) expect(validateTree((await circuit.parse(s.input)).tree)).toEqual([]);
    await expect(circuit.parse({ text: 't\nQ1 a b c' })).rejects.toMatchObject({ name: 'ParseError', line: 2 });
  });
});
