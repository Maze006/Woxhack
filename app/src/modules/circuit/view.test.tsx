import { fireEvent, render, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AppContext } from '../../core/module';
import CircuitView from './CircuitView';
import { describeCircuit } from './describe';
import { samples } from './samples';

const ctx: AppContext = {
  speak: vi.fn(),
  speakQueued: vi.fn(),
  stopSpeech: vi.fn(),
  earcon: vi.fn(),
  focus: vi.fn(),
  audio: () => {
    throw new Error('no audio in tests');
  },
  onStopAll: () => () => {},
};

describe('CircuitView', () => {
  it('draws the circuit, highlights the focused item and selects on click', async () => {
    const { tree } = describeCircuit(samples[0].input.text);
    const onSelect = vi.fn();
    const { container, rerender } = render(
      <CircuitView tree={tree} focusedId="comp-R1" onSelect={onSelect} ctx={ctx} />,
    );
    const byId = (id: string) => container.querySelector(`[id="${id}"]`);
    await waitFor(() => expect(byId('circuit-comp-R1')?.classList.contains('circuit-hl')).toBe(true), { timeout: 10000 });
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    for (const id of ['circuit-comp-V1', 'circuit-comp-C1', 'circuit-node-out', 'circuit-node-0', 'circuit-wire-R1-1']) {
      expect(byId(id), id).not.toBeNull();
    }

    rerender(<CircuitView tree={tree} focusedId="node-out" onSelect={onSelect} ctx={ctx} />);
    await waitFor(() => expect(byId('circuit-node-out')?.classList.contains('circuit-hl')).toBe(true));
    expect(byId('circuit-comp-R1')?.classList.contains('circuit-hl')).toBe(false);
    expect(byId('circuit-wire-C1-1')?.classList.contains('circuit-hl')).toBe(true);

    fireEvent.click(byId('circuit-comp-C1')!.querySelector('text')!);
    expect(onSelect).toHaveBeenCalledWith('comp-C1');
  });
});
