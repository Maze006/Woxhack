import { afterEach, describe, expect, it } from 'vitest';
import { findById, type NavNode } from '../../core/navnode';
import { nextCursorIndex, plotActions } from './actions';
import plot from './index';
import { getPlaybackState, player, stopPlayback } from './sonify';
import { mockContext } from './test-mocks';

afterEach(() => stopPlayback());

async function load(id: string): Promise<NavNode> {
  return (await plot.parse(plot.samples.find((s) => s.id === id)!.input)).tree;
}
function press(key: string, tree: NavNode, id: string, m: ReturnType<typeof mockContext>) {
  const action = plotActions.find((a) => a.key === key)!;
  void action.run(findById(tree, id)!, tree, m.ctx);
}

describe('keys', () => {
  it('uses only keys the core leaves free', () => {
    expect(plotActions.map((a) => a.key)).toEqual(['p', 'P', ',', '.']);
  });
  it('p plays the focused part and Shift P stops it', async () => {
    const tree = await load('damped-sine');
    const m = mockContext();
    press('p', tree, 's0-seg1', m);
    expect(player.isPlaying()).toBe(true);
    const melody = m.audio.oscillators[0];
    // Segment 2 falls, so the pitch goes down.
    expect(melody.frequency.events.at(-1)![1]).toBeLessThan(melody.frequency.events[0][1]);
    press('P', tree, 's0-seg1', m);
    expect(player.isPlaying()).toBe(false);
    expect(m.spoken).toEqual([]);
    press('P', tree, 's0-seg1', m);
    expect(m.spoken).toEqual(['Nothing is playing.']);
  });
  it('keeps the second series\' own timbre', async () => {
    const tree = await load('city-temperatures');
    const m = mockContext();
    press('p', tree, 's0', m);
    press('p', tree, 's1', m);
    const types = m.audio.oscillators.map((o) => o.type);
    expect(types).toContain('triangle');
    expect(types).toContain('square');
  });
  it('plays something for every node, including ones with no sound of their own', async () => {
    const tree = await load('free-fall');
    const m = mockContext();
    press('p', tree, 'cmp-0-1-crossings', m);
    expect(player.isPlaying()).toBe(true);
  });
});

describe('audio cursor', () => {
  it('steps through the data and speaks each point', async () => {
    const tree = await load('damped-sine');
    const m = mockContext();
    press('.', tree, 's0', m);
    press('.', tree, 's0', m);
    press(',', tree, 's0', m);
    press(',', tree, 's0', m);
    expect(m.spoken).toEqual([
      'x 0 seconds, y 0.015 volts',
      'x 0.05 seconds, y 0.81 volts',
      'x 0 seconds, y 0.015 volts',
      'First point. x 0 seconds, y 0.015 volts',
    ]);
    expect(m.earcons).toEqual(['edge']);
    expect(getPlaybackState()).toMatchObject({ source: 'cursor', x: 0, y: 0.015 });
  });
  it('starts from the focused point or segment and names the series', async () => {
    const tree = await load('city-temperatures');
    const m = mockContext();
    press('.', tree, 's1-p4', m);
    press('.', tree, 's0-seg1', m);
    press(',', tree, 's1-seg0', m);
    expect(m.spoken).toEqual([
      'Sydney: x June, y 14.2 degrees Celsius',
      'London: x July, y 19 degrees Celsius',
      'Sydney: x July, y 13.4 degrees Celsius',
    ]);
  });
  it('clamps at the last point', () => {
    expect(nextCursorIndex(9, {}, 1, 10)).toEqual({ index: 9, atEnd: true });
    expect(nextCursorIndex(null, {}, -1, 10)).toEqual({ index: 9, atEnd: false });
    expect(nextCursorIndex(null, { index: 3 }, 1, 10)).toEqual({ index: 4, atEnd: false });
    expect(nextCursorIndex(null, { range: [2, 5] }, 1, 10)).toEqual({ index: 2, atEnd: false });
  });
});
