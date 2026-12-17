import { describe, expect, it } from 'vitest';
import { node } from '../navnode';
import { NavController } from './controller';
import { composeFocusText, composeTerseLabel } from './compose';

const tree = node({
  id: 'root',
  kind: 'circuit',
  label: 'Circuit',
  speech: 'Circuit with 2 components',
  children: [
    node({
      id: 'components',
      kind: 'group',
      label: 'Components',
      speech: 'Components',
      children: [
        node({ id: 'r1', kind: 'resistor', label: 'R1', speech: 'R1, 10 kilo-ohms', links: [{ label: 'to node a', targetId: 'na' }, { label: 'to ground', targetId: 'gnd' }] }),
        node({ id: 'c1', kind: 'capacitor', label: 'C1', speech: 'C1, 100 nano-farads', links: [{ label: 'missing', targetId: 'nope' }] }),
      ],
    }),
    node({
      id: 'nodes',
      kind: 'group',
      label: 'Nodes',
      speech: 'Nodes',
      children: [
        node({ id: 'na', kind: 'node', label: 'Node a', speech: 'Node a' }),
        node({ id: 'gnd', kind: 'node', label: 'Ground', speech: 'Ground' }),
      ],
    }),
  ],
});

describe('NavController', () => {
  it('starts on the root and moves into, along and out', () => {
    const c = new NavController(tree);
    expect(c.focusedId).toBe('root');
    expect(c.prev()).toMatchObject({ moved: false, earcon: 'edge' });
    expect(c.into()).toMatchObject({ moved: true, earcon: 'enter' });
    expect(c.focusedId).toBe('components');
    expect(c.expanded.has('root')).toBe(true);
    expect(c.next().moved).toBe(true);
    expect(c.focusedId).toBe('nodes');
    expect(c.next()).toMatchObject({ moved: false, earcon: 'edge' });
    expect(c.first().moved).toBe(true);
    expect(c.focusedId).toBe('components');
    c.into();
    expect(c.focusedId).toBe('r1');
    expect(c.into()).toMatchObject({ moved: false, earcon: 'edge' });
    expect(c.last().moved).toBe(true);
    expect(c.focusedId).toBe('c1');
    expect(c.out()).toMatchObject({ moved: true, earcon: 'exit' });
    expect(c.focusedId).toBe('components');
    c.out();
    expect(c.out()).toMatchObject({ moved: false, message: 'At the top' });
  });

  it('follows links and goes back along jumps', () => {
    const c = new NavController(tree);
    c.focusOn('r1');
    expect(c.openLinks().moved).toBe(false);
    expect(c.linkCursor).toBe(0);
    expect(c.cycleLink(1)?.targetId).toBe('gnd');
    expect(c.cycleLink(1)?.targetId).toBe('na'); // wraps
    expect(c.followLink()).toMatchObject({ moved: true, earcon: 'jump' });
    expect(c.focusedId).toBe('na');
    expect(c.expanded.has('nodes')).toBe(true);
    expect(c.linkCursor).toBeNull();
    expect(c.back()).toMatchObject({ moved: true });
    expect(c.focusedId).toBe('r1');
    expect(c.back()).toMatchObject({ moved: false, earcon: 'edge' });
  });

  it('ignores links to missing targets', () => {
    const c = new NavController(tree);
    c.focusOn('c1');
    expect(c.links()).toEqual([]);
    expect(c.openLinks()).toMatchObject({ moved: false, message: 'No links from this item' });
  });

  it('collapsing an ancestor pulls focus up to it', () => {
    const c = new NavController(tree);
    c.focusOn('c1');
    c.toggle('components');
    expect(c.focusedId).toBe('components');
    expect(c.expanded.has('components')).toBe(false);
  });

  it('reports position and depth', () => {
    const c = new NavController(tree);
    expect(c.position('gnd')).toEqual({ index: 1, count: 2 });
    expect(c.depth('gnd')).toBe(2);
    expect(c.depth('root')).toBe(0);
  });
});

describe('compose', () => {
  it('adds label, parts, links and position without repeating the label', () => {
    const r1 = tree.children[0].children[0];
    expect(composeFocusText(r1, { verbosity: 'normal', index: 0, count: 2, announcePosition: true })).toBe(
      'R1, 10 kilo-ohms. 2 links, 1 of 2.',
    );
    expect(composeFocusText(tree.children[0], { verbosity: 'normal', index: 0, count: 2, announcePosition: false })).toBe(
      'Components. 2 parts.',
    );
    const n = node({ id: 'x', kind: 'fraction', label: 'Numerator', speech: 'b squared' });
    expect(composeFocusText(n, { verbosity: 'brief', index: 0, count: 1, announcePosition: true })).toBe('Numerator, b squared');
    expect(composeTerseLabel(n, { index: 1, count: 3 })).toBe('Numerator, 2 of 3');
  });
});
