import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { node } from '../core/navnode';
import { createCoreServices } from '../core/services';
import { memoryBackend } from '../core/settings';
import { BlindAiOverview, buildStemOverview, hasSeenOverviewPopup, TextOverviewPopup } from './OverviewAssist';

const sampleTree = node({
  id: 'eq',
  kind: 'equation',
  label: 'Quadratic equation',
  speech: 'x squared plus 3 x equals 5',
  summary: 'A quadratic equation in x.',
  children: [
    node({ id: 'lhs', kind: 'sum', label: 'Left-hand side', speech: 'x squared plus 3 x', summary: 'Polynomial terms.' }),
    node({ id: 'rhs', kind: 'number', label: 'Right-hand side', speech: '5', summary: 'Constant value 5.' }),
  ],
});

const fakeModule = {
  id: 'equation' as const,
  name: 'Equation',
  placeholder: 'Paste equation',
  extensions: [],
  samples: [],
  detect: () => 1,
  parse: async () => ({ tree: sampleTree, warnings: [] }),
};

describe('Blind AI Overview & Visual Text Pop-up', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('builds a blind audio overview before and after content is opened and passes axe', async () => {
    const services = createCoreServices(memoryBackend());
    await services.settings.whenReady();
    const speakSpy = vi.spyOn(services.speech, 'speakAloud').mockImplementation(() => undefined);

    const { container, rerender } = render(<BlindAiOverview services={services} tree={null} warnings={[]} />);
    expect(screen.getByRole('heading', { name: 'AI Audio Overview' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Listen to AI Overview/i }));
    expect(speakSpy).toHaveBeenCalledOnce();

    rerender(<BlindAiOverview services={services} tree={sampleTree} module={fakeModule} warnings={['Read x^2 as a power.']} />);
    expect(screen.getByRole('heading', { name: 'AI Overview: Quadratic equation' })).toBeInTheDocument();
    expect(screen.getByText(/Input note: Read x\^2 as a power\./)).toBeInTheDocument();

    const res = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
    expect(res.violations.map((v) => v.id)).toEqual([]);
  });

  it('shows the text pop-up for visual modes and remembers dismissal', async () => {
    expect(hasSeenOverviewPopup()).toBe(false);
    const onClose = vi.fn();
    render(<TextOverviewPopup open onClose={onClose} profile="reading" tree={null} warnings={[]} />);
    expect(screen.getByRole('heading', { name: 'Quick Guide' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Got it' }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(hasSeenOverviewPopup()).toBe(true);
    expect(buildStemOverview(sampleTree, fakeModule, [], 'steps').headline).toContain('A quadratic equation in x.');
  });
});
