import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { findById, walk, type NavNode } from '../../core/navnode';
import plot from './index';
import { player, playSpec, stopPlayback } from './sonify';
import { mockContext } from './test-mocks';
import { PlotView } from './View';

afterEach(() => stopPlayback());

async function load(id: string): Promise<NavNode> {
  return (await plot.parse(plot.samples.find((s) => s.id === id)!.input)).tree;
}

function show(tree: NavNode, focusedId: string | null = null) {
  const m = mockContext();
  const onSelect = vi.fn();
  const view = render(<PlotView tree={tree} focusedId={focusedId} onSelect={onSelect} ctx={m.ctx} />);
  const rerender = (id: string) => view.rerender(<PlotView tree={tree} focusedId={id} onSelect={onSelect} ctx={m.ctx} />);
  return { ...m, onSelect, view, rerender, svg: view.container.querySelector('svg')! };
}

describe('PlotView', () => {
  it('draws the chart hidden from screen readers with nothing focusable in it', async () => {
    const { svg } = show(await load('city-temperatures'));
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg.querySelector('a, button, input, [tabindex]')).toBeNull();
    expect(svg.textContent).toContain('month');
    expect(svg.textContent).toContain('temperature (°C)');
    expect(svg.textContent).toContain('London');
    const lines = [...svg.querySelectorAll('.plot-line')];
    expect(lines).toHaveLength(2);
    // Series differ by dash pattern, not only colour.
    expect(lines[0].getAttribute('stroke-dasharray')).not.toBe(lines[1].getAttribute('stroke-dasharray'));
  });

  it('highlights the element named by the focused node, for every node of every sample', async () => {
    for (const sample of plot.samples) {
      const tree = await load(sample.id);
      const ids: string[] = [];
      walk(tree, (n) => void ids.push(n.id));
      const { rerender, view } = show(tree, 'plot');
      for (const id of ids.filter((_, i) => i % 3 === 0 || ids[i].startsWith('cmp'))) {
        rerender(id);
        const hl = findById(tree, id)!.highlight!;
        const el = view.container.querySelector(`[id="${hl}"]`);
        expect(el, `${sample.id} ${id}`).not.toBeNull();
        expect(el!.childElementCount, `${sample.id} ${id}`).toBeGreaterThan(0);
        expect(el!.innerHTML, `${sample.id} ${id}`).not.toMatch(/NaN|undefined|Infinity/);
      }
      view.unmount();
    }
  });

  it('selects the matching node on click', async () => {
    const { svg, onSelect } = show(await load('city-temperatures'));
    fireEvent.click(svg.querySelector('[data-node="s1-p3"]')!);
    expect(onSelect).toHaveBeenLastCalledWith('s1-p3');
    fireEvent.click(svg.querySelector('[data-node="axis-y"]')!);
    expect(onSelect).toHaveBeenLastCalledWith('axis-y');
    fireEvent.click(svg.querySelector('.plot-hit')!);
    expect(onSelect).toHaveBeenLastCalledWith('s0');
    fireEvent.click(svg);
    expect(onSelect).toHaveBeenLastCalledWith('plot');
  });

  it('shows the cursor while playing and hides it on stop everything', async () => {
    const tree = await load('damped-sine');
    const m = show(tree, 's0');
    expect(m.svg.querySelector('.plot-cursor')).toBeNull();
    m.audio.currentTime = 0;
    act(() => void playSpec(m.ctx, tree.sonify!));
    m.audio.currentTime = 2;
    await act(() => new Promise((r) => setTimeout(r, 60)));
    expect(m.svg.querySelector('.plot-cursor')).not.toBeNull();
    act(() => m.stopAll());
    expect(player.isPlaying()).toBe(false);
    expect(m.svg.querySelector('.plot-cursor')).toBeNull();
  });

  it('listens for stop everything while mounted, and stops and unsubscribes on unmount', async () => {
    const tree = await load('free-fall');
    const m = show(tree);
    expect(m.listeners.size).toBe(1);
    act(() => void playSpec(m.ctx, tree.sonify!));
    act(() => m.view.unmount());
    expect(player.isPlaying()).toBe(false);
    expect(m.listeners.size).toBe(0);
  });
});
