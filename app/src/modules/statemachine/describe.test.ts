import { describe, expect, it } from 'vitest';
import { findById, validateTree, walk } from '../../core/navnode';
import type { NavNode } from '../../core/navnode';
import { automatonOf } from './describe';
import mod from './index';
import { toDot } from './toDot';

async function load(text: string, filename?: string) {
  return mod.parse({ text, filename });
}

function sample(id: string) {
  const s = mod.samples.find((x) => x.id === id);
  if (!s) throw new Error(id);
  return s.input;
}

function all(tree: NavNode): NavNode[] {
  const out: NavNode[] = [];
  walk(tree, (n) => {
    out.push(n);
  });
  return out;
}

describe('every sample', () => {
  it.each(mod.samples.map((s) => [s.title, s] as const))('%s builds a valid tree whose highlights exist in the drawing', async (_t, s) => {
    const { tree } = await mod.parse(s.input);
    expect(validateTree(tree)).toEqual([]);
    expect(tree.children.map((c) => c.kind)).toEqual(['states', 'table', 'findings']);
    expect(tree.summary).toBeTruthy();

    const a = automatonOf(tree);
    expect(a).not.toBeNull();
    const dot = toDot(a!);
    for (const n of all(tree)) {
      const hl = [n.highlight, ...((n.meta?.highlights as string[] | undefined) ?? [])].filter(Boolean);
      for (const id of hl) expect(dot, `${n.id} → ${id}`).toContain(`id="${id}"`);
      // Speech never shows raw epsilon characters.
      for (const level of ['brief', 'normal', 'verbose'] as const) expect(n.speech[level]).not.toMatch(/[εϵλ]/);
    }
  });
});

describe('div-by-3 DFA tree', () => {
  it('has the overview, state, transition and table wording', async () => {
    const { tree, warnings } = await mod.parse(sample('sm-div3'));
    expect(warnings).toEqual([]);
    expect(tree.label).toBe('DFA with 3 states');
    expect(tree.speech.normal).toBe(
      'Deterministic finite automaton with 3 states, alphabet zero and one, starts at q0, accepting state q0.',
    );
    const q1 = findById(tree, 'sm-state-1')!;
    expect(q1.speech.normal).toBe('q1: 2 transitions out, 2 in, not accepting');
    expect(q1.links).toEqual([
      { label: 'on zero, go to q2', targetId: 'sm-state-2' },
      { label: 'on one, go to q0', targetId: 'sm-state-0' },
    ]);
    expect(q1.highlight).toBe('smv-node-1');

    const q0 = findById(tree, 'sm-state-0')!;
    expect(q0.label).toBe('q0 (start, accepting)');
    expect(q0.speech.normal).toBe('q0, start state: 2 transitions out, 2 in, accepting');
    expect(q0.summary).toMatch(/^q0 is where the machine starts\. q0 is an accepting state/);
    // Outgoing transitions first (each links to its target), then incoming (each links to its source).
    expect(q0.children.map((c) => c.speech.normal)).toEqual([
      'on zero, stay at q0',
      'on one, go to q1',
      'in from itself, on zero',
      'in from q1, on one',
    ]);
    expect(q0.children[1].links).toEqual([{ label: 'go to q1', targetId: 'sm-state-1' }]);
    expect(q0.children[3].links).toEqual([{ label: 'go to q1', targetId: 'sm-state-1' }]);

    const row = findById(tree, 'sm-row-1')!;
    expect(row.speech.normal).toBe('q1: on zero, q2; on one, q0');
    expect(row.children.map((c) => c.speech.normal)).toEqual(['q1 on zero: q2', 'q1 on one: q0']);

    const findings = findById(tree, 'sm-findings')!.children.map((c) => c.speech.normal);
    expect(findings).toContain('Complete: every state has a move for every symbol.');
    expect(findings).toContain('Accepts the empty string, because the start state q0 is accepting.');
    expect(findings).toContain('Strongly connected: every one of the 3 states can reach every other.');
  });

  it('following links walks the graph and always lands on a state', async () => {
    const { tree } = await mod.parse(sample('sm-div3'));
    // Read 1, 1, 0 by following links: q0 -1-> q1 -1-> q0 -0-> q0.
    let at = findById(tree, 'sm-state-0')!;
    for (const sym of ['one', 'one', 'zero']) {
      const link = at.links!.find((l) => l.label.startsWith(`on ${sym},`))!;
      at = findById(tree, link.targetId)!;
      expect(at.kind).toBe('state');
    }
    expect(at.id).toBe('sm-state-0');
  });
});

describe('epsilon NFA tree', () => {
  it('says nondeterministic with epsilon reasons and speaks epsilon', async () => {
    const { tree } = await mod.parse(sample('sm-abc-epsilon'));
    expect(tree.label).toBe('NFA with 3 states');
    expect(tree.speech.normal).toBe(
      'Nondeterministic finite automaton with 3 states, alphabet ay, b and c, plus epsilon moves, starts at q0, accepting state q2.',
    );
    const type = findById(tree, 'sm-finding-type')!;
    expect(type.speech.normal).toBe('Nondeterministic, because q0 has an epsilon move to q1 and q1 has an epsilon move to q2.');
    const q0 = findById(tree, 'sm-state-0')!;
    expect(q0.links?.[0]).toEqual({ label: 'on epsilon, go to q1', targetId: 'sm-state-1' });
    expect(findById(tree, 'sm-table')!.speech.normal).toBe(
      'Transition table: 3 rows, one per state, and 4 columns: ay, b, c and epsilon.',
    );
    expect(findById(tree, 'sm-finding-empty-string')!.speech.normal).toBe(
      'Accepts the empty string, because epsilon moves lead from the start state q0 to the accepting state q2.',
    );
  });
});

describe('ends-in-01 draft tree', () => {
  it('reports the missing transition as a finding and a warning', async () => {
    const { tree, warnings } = await mod.parse(sample('sm-ends-01'));
    expect(warnings).toEqual(['Missing transition: q2 on one.']);
    const missing = findById(tree, 'sm-finding-missing')!;
    expect(missing.speech.normal).toBe('Incomplete: 1 transition is missing: q2 on one.');
    expect(missing.links).toEqual([{ label: 'go to q2', targetId: 'sm-state-2' }]);
    expect(findById(tree, 'sm-cell-2-1')!.speech.normal).toBe('q2 on one: no transition');
    expect(findById(tree, 'sm-finding-shortest')!.speech.normal).toBe(
      'The shortest accepted inputs have 2 symbols, for example zero one.',
    );
    expect(tree.speech.verbose).toMatch(/It is incomplete: 1 transition is missing\./);
  });
});

describe('purpose-built trees', () => {
  it('describes unreachable, dead and trap states', async () => {
    const { tree, warnings } = await load(`start: s
accept: f
s --0--> f
s --1--> t
t --0,1--> t
f --0,1--> f
x --0--> f`);
    expect(validateTree(tree)).toEqual([]);
    expect(warnings).toContain('Unreachable state: x.');
    expect(findById(tree, 'sm-finding-unreachable')!.speech.normal).toBe(
      'x is unreachable: no path leads there from the start state s.',
    );
    const trap = tree.children[2].children.find((c) => c.label === 'Trap state t')!;
    expect(trap.speech.normal).toBe('t is a trap state: once the machine enters it, it stays there and can never accept.');
    expect(findById(tree, 'sm-state-2')!.label).toBe('t (trap)');
    expect(findById(tree, 'sm-finding-universal')).toBeNull();
  });

  it('warns about no accepting states', async () => {
    const { tree, warnings } = await load('start: a\na --0--> a');
    expect(validateTree(tree)).toEqual([]);
    expect(warnings).toEqual(['There are no accepting states, so this machine rejects every input.']);
    expect(tree.speech.normal).toMatch(/no accepting states\.$/);
  });

  it('keeps speech free of markup for awkward names and symbols', async () => {
    const { tree } = await load(
      'digraph { i [shape=point]; i -> "{q0,q1}"; "{q0,q1}" -> "<q2>" [label="<, {"]; "<q2>" [shape=doublecircle]; "<q2>" -> "<q2>" [label="\\\\a"]; }',
    );
    expect(validateTree(tree)).toEqual([]);
    expect(findById(tree, 'sm-state-0')!.speech.normal).toBe('set q0,q1, start state: 2 transitions out, 0 in, not accepting');
    expect(findById(tree, 'sm-state-0')!.links![0].label).toBe('on open brace or less than, go to q2');
  });

  it('nondeterminism by several targets is explained', async () => {
    const { tree } = await load('start: p\naccept: r\np --a--> q\np --a--> r');
    expect(findById(tree, 'sm-finding-type')!.speech.normal).toBe('Nondeterministic, because p on ay can go to q or r.');
    expect(findById(tree, 'sm-cell-0-0')!.speech.normal).toBe('p on ay: q and r');
    expect(findById(tree, 'sm-cell-0-0')!.meta?.highlights).toEqual(['smv-edge-0', 'smv-edge-1']);
  });
});
