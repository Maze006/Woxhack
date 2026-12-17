import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppContext } from '../../core/module';
import Controls from './Controls';
import mod from './index';
import { stopSimulation } from './runner';
import { DIV3_DOT } from './samples';
import { resetSimState, setSimState } from './store';
import { simulate } from './simulate';
import { automatonOf } from './describe';
import View from './View';

const unsubscribe = vi.fn();

function fakeCtx() {
  return {
    speak: vi.fn(),
    speakQueued: vi.fn(),
    stopSpeech: vi.fn(),
    earcon: vi.fn(),
    focus: vi.fn(),
    audio: vi.fn(),
    onStopAll: vi.fn((_listener: () => void) => unsubscribe),
  } satisfies Record<keyof AppContext, unknown>;
}

afterEach(() => {
  stopSimulation();
  resetSimState();
  vi.useRealTimers();
});

describe('View', () => {
  it('draws the graph with ids, highlights focus and maps clicks back to nodes', async () => {
    const { tree } = await mod.parse({ text: DIV3_DOT, filename: 'd.dot' });
    const onSelect = vi.fn();
    const ctx = fakeCtx();
    const { container, rerender } = render(<View tree={tree} focusedId="sm-state-1" onSelect={onSelect} ctx={ctx} />);

    await waitFor(() => expect(container.querySelector('#smv-node-1')).not.toBeNull(), { timeout: 15000 });
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelectorAll('a, [tabindex]')).toHaveLength(0);
    for (const id of ['smv-node-0', 'smv-node-2', 'smv-edge-0', 'smv-edge-5', 'smv-start-edge']) {
      expect(container.querySelector(`#${id}`), id).not.toBeNull();
    }
    // Accepting state drawn with a double circle (two ellipses).
    expect(container.querySelectorAll('#smv-node-0 ellipse')).toHaveLength(2);
    expect(container.querySelectorAll('#smv-node-1 ellipse')).toHaveLength(1);

    await waitFor(() => expect(container.querySelector('#smv-node-1')!.classList.contains('sm-hl')).toBe(true));

    rerender(<View tree={tree} focusedId="sm-state-0-out-1" onSelect={onSelect} ctx={ctx} />);
    await waitFor(() => expect(container.querySelector('#smv-edge-1')!.classList.contains('sm-hl')).toBe(true));
    expect(container.querySelector('#smv-node-1')!.classList.contains('sm-hl')).toBe(false);

    fireEvent.click(container.querySelector('#smv-node-2 text')!);
    expect(onSelect).toHaveBeenLastCalledWith('sm-state-2');
    fireEvent.click(container.querySelector('#smv-edge-3 path')!);
    expect(onSelect).toHaveBeenLastCalledWith('sm-state-1-out-3');

    // Simulation state from the store marks the current state and the path taken.
    const result = simulate(automatonOf(tree)!, ['1', '1']);
    act(() => setSimState({ tree, result, step: 0, running: true, done: false }));
    await waitFor(() => expect(container.querySelector('#smv-node-1')!.classList.contains('sm-current')).toBe(true));
    expect(container.querySelector('#smv-edge-1')!.classList.contains('sm-step')).toBe(true);
    act(() => setSimState({ step: 1, running: false, done: true }));
    await waitFor(() => expect(container.querySelector('#smv-node-0')!.classList.contains('sm-final-accept')).toBe(true));
    expect(container.querySelector('#smv-edge-1')!.classList.contains('sm-path')).toBe(true);
    expect(container.querySelector('#smv-edge-3')!.classList.contains('sm-step')).toBe(true);
  }, 30000);
});

describe('Controls', () => {
  it('runs a simulation with queued speech, ticks and a final earcon', async () => {
    const { tree } = await mod.parse({ text: DIV3_DOT, filename: 'd.dot' });
    const ctx = fakeCtx();
    vi.useFakeTimers();
    render(<Controls tree={tree} focusedId={null} onSelect={() => {}} ctx={ctx} />);
    const input = screen.getByLabelText('Simulate input string');
    fireEvent.change(input, { target: { value: '110' } });
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));

    expect(ctx.speak).toHaveBeenCalledWith('Simulating one one zero. Start at q0.');
    for (let i = 0; i < 4; i++) {
      await act(async () => {
        vi.advanceTimersByTime(1100);
      });
    }
    expect(ctx.speakQueued.mock.calls.map((c) => c[0])).toEqual([
      'read one: from q0 to q1',
      'read one: from q1 to q0',
      'read zero: from q0 to q0',
      'Accepted: ended in q0, which is accepting.',
    ]);
    expect(ctx.earcon.mock.calls.map((c) => c[0])).toEqual(['tick', 'tick', 'tick', 'success']);
    expect(screen.getByText(/ended in q0, which is accepting/)).toBeInTheDocument();
  });

  it('plays the error earcon on rejection, and the t action focuses the input', async () => {
    const { tree } = await mod.parse({ text: DIV3_DOT, filename: 'd.dot' });
    const ctx = fakeCtx();
    vi.useFakeTimers();
    render(<Controls tree={tree} focusedId={null} onSelect={() => {}} ctx={ctx} />);
    const input = screen.getByLabelText('Simulate input string');

    const action = mod.actions!.find((a) => a.key === 't')!;
    action.run(tree, tree, ctx);
    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(input).toHaveFocus();

    fireEvent.change(input, { target: { value: '10' } });
    fireEvent.submit(input.closest('form')!);
    await act(async () => {
      vi.advanceTimersByTime(1100 * 3);
    });
    expect(ctx.earcon.mock.calls.map((c) => c[0])).toEqual(['tick', 'tick', 'error']);
    expect(ctx.speakQueued).toHaveBeenLastCalledWith('Rejected: ended in q2, which is not accepting.');
  });

  it('"stop everything" cancels the remaining steps and unsubscribes', async () => {
    const { tree } = await mod.parse({ text: DIV3_DOT, filename: 'd.dot' });
    const ctx = fakeCtx();
    unsubscribe.mockClear();
    vi.useFakeTimers();
    const { unmount } = render(<Controls tree={tree} focusedId={null} onSelect={() => {}} ctx={ctx} />);
    const input = screen.getByLabelText('Simulate input string');
    fireEvent.change(input, { target: { value: '1111' } });
    fireEvent.submit(input.closest('form')!);
    await act(async () => {
      vi.advanceTimersByTime(1100);
    });
    act(() => ctx.onStopAll.mock.calls[0][0]());
    await act(async () => {
      vi.advanceTimersByTime(1100 * 6);
    });
    expect(ctx.speakQueued).toHaveBeenCalledTimes(1);
    expect(ctx.earcon.mock.calls.map((c) => c[0])).toEqual(['tick']);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Stop' })).not.toBeInTheDocument();
    unmount();
  });

  it('the t action says so when no simulate box is shown', async () => {
    const { tree } = await mod.parse({ text: DIV3_DOT, filename: 'd.dot' });
    const ctx = fakeCtx();
    mod.actions![0].run(tree, tree, ctx);
    expect(ctx.speak).toHaveBeenCalledWith('The simulate box is not shown here.');
  });
});
