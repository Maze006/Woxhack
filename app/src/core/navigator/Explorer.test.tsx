import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StemModule } from '../module';
import { node, validateTree } from '../navnode';
import { createCoreServices, type CoreServices } from '../services';
import { memoryBackend } from '../settings';
import { welcomeTree } from '../../ui/welcome';
import { Explorer } from './Explorer';

let services: CoreServices;

beforeEach(async () => {
  services = createCoreServices(memoryBackend({ earcons: false }));
  await services.settings.whenReady();
});
afterEach(() => services.destroy());

/** Text currently in the polite live regions (jsdom has no speechSynthesis, so speech lands there). */
function spoken(): string {
  return Array.from(document.querySelectorAll('[data-stemsense-announcer] [aria-live="polite"]'))
    .map((e) => e.textContent ?? '')
    .join(' ');
}

const focused = () => document.activeElement as HTMLElement;

describe('Explorer', () => {
  it('the welcome tour is a valid tree', () => {
    expect(validateTree(welcomeTree)).toEqual([]);
  });

  it('renders a WAI-ARIA tree with one tabbable item', () => {
    render(<Explorer tree={welcomeTree} services={services} label="Tour" />);
    const tree = screen.getByRole('tree', { name: 'Tour' });
    const items = screen.getAllByRole('treeitem');
    expect(items).toHaveLength(1); // collapsed: only the root is rendered
    expect(items[0]).toHaveAttribute('aria-level', '1');
    expect(items[0]).toHaveAttribute('aria-expanded', 'false');
    expect(items[0]).toHaveAttribute('tabindex', '0');
    expect(tree).toContainElement(items[0]);
  });

  it('moves with arrow keys, speaks, and updates aria attributes', async () => {
    const user = userEvent.setup();
    render(<Explorer tree={welcomeTree} services={services} label="Tour" />);
    await user.tab();
    expect(focused()).toHaveAttribute('aria-label', 'Welcome to STEMSense');
    await user.keyboard('{ArrowRight}');
    expect(focused()).toHaveAttribute('aria-label', 'Moving around, 1 of 5');
    expect(focused()).toHaveAttribute('aria-level', '2');
    expect(focused()).toHaveAttribute('aria-posinset', '1');
    expect(focused()).toHaveAttribute('aria-setsize', '5');
    const root = screen.getAllByRole('treeitem')[0];
    expect(root).toHaveAttribute('aria-expanded', 'true');
    await waitFor(() => expect(spoken()).toContain('Moving around: 4 tips'));
    await user.keyboard('{ArrowDown}');
    expect(focused()).toHaveAttribute('aria-label', 'Listening, 2 of 5');
    await user.keyboard('{End}');
    expect(focused()).toHaveAttribute('aria-label', 'Help, 5 of 5');
    await user.keyboard('{ArrowDown}');
    await waitFor(() => expect(spoken()).toContain('End of this level'));
    expect(focused()).toHaveAttribute('aria-label', 'Help, 5 of 5');
    await user.keyboard('{Home}');
    expect(focused()).toHaveAttribute('aria-label', 'Moving around, 1 of 5');
    await user.keyboard('{Escape}');
    expect(focused()).toHaveAttribute('aria-label', 'Welcome to STEMSense');
    // only one item is ever tabbable
    expect(document.querySelectorAll('[role="treeitem"][tabindex="0"]')).toHaveLength(1);
  });

  it('reads at three detail levels and gives summaries', async () => {
    const user = userEvent.setup();
    render(<Explorer tree={welcomeTree} services={services} label="Tour" />);
    await user.tab();
    await user.keyboard('1');
    await waitFor(() => expect(spoken()).toContain('Welcome to STEMSense, Welcome'));
    await user.keyboard('3');
    await waitFor(() => expect(spoken()).toContain('explore by ear'));
    await user.keyboard('s');
    await waitFor(() => expect(spoken()).toContain('This is a short tour'));
  });

  it('lists, cycles and follows links, then goes back', async () => {
    const user = userEvent.setup();
    render(<Explorer tree={welcomeTree} services={services} label="Tour" />);
    await user.tab();
    await user.keyboard('{ArrowRight}{ArrowDown}{ArrowDown}'); // Jumping along links
    expect(focused()).toHaveAttribute('aria-label', 'Jumping along links, 3 of 5');
    await user.keyboard('l');
    await waitFor(() => expect(spoken()).toContain('2 links. Link 1 of 2: jump to Detail levels'));
    await user.keyboard('{Tab}');
    await waitFor(() => expect(spoken()).toContain('Link 2 of 2: jump to What you can open'));
    // Tab was captured: focus is still in the tree
    expect(focused()).toHaveAttribute('aria-label', 'Jumping along links, 3 of 5');
    await user.keyboard('{Shift>}{Tab}{/Shift}{Enter}');
    expect(focused()).toHaveAttribute('aria-label', 'Detail levels, 1 of 3');
    await user.keyboard('b');
    expect(focused()).toHaveAttribute('aria-label', 'Jumping along links, 3 of 5');
    await user.keyboard('b');
    await waitFor(() => expect(spoken()).toContain('No jump to go back from'));
  });

  it('uses full text as aria-label in screen-reader mode', async () => {
    services.settings.set({ outputMode: 'screenreader' });
    render(<Explorer tree={welcomeTree} services={services} label="Tour" />);
    const root = screen.getAllByRole('treeitem')[0];
    expect(root.getAttribute('aria-label')).toBe(
      'Welcome to STEMSense. Press right arrow to go inside and learn the keys. 5 parts.',
    );
  });

  it('runs module actions and passes a working AppContext', async () => {
    const user = userEvent.setup();
    const run = vi.fn((_n, _t, ctx) => ctx.speak('played'));
    const mod: StemModule = {
      id: 'plot',
      name: 'Plot',
      extensions: ['.csv'],
      placeholder: '',
      detect: () => 0,
      parse: async () => ({ tree: welcomeTree, warnings: [] }),
      actions: [{ key: 'p', label: 'Play', run }],
      samples: [],
    };
    render(<Explorer tree={welcomeTree} module={mod} services={services} label="Tour" />);
    await user.tab();
    await user.keyboard('p');
    expect(run).toHaveBeenCalledOnce();
    await waitFor(() => expect(spoken()).toContain('played'));
  });

  it('stop-all reaches module listeners via ctx.onStopAll', async () => {
    const stopped = vi.fn();
    let ctxRef: Parameters<NonNullable<React.ComponentProps<typeof Explorer>['onContext']>>[0] | null = null;
    render(<Explorer tree={welcomeTree} services={services} label="Tour" onContext={(c) => (ctxRef = c)} />);
    expect(ctxRef).not.toBeNull();
    const unsub = ctxRef!.onStopAll(stopped);
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control', ctrlKey: true }));
    });
    expect(stopped).toHaveBeenCalledOnce();
    unsub();
  });

  it('ctx.focus moves to any node and expands its ancestors', async () => {
    let ctxRef: Parameters<NonNullable<React.ComponentProps<typeof Explorer>['onContext']>>[0] | null = null;
    render(<Explorer tree={welcomeTree} services={services} label="Tour" onContext={(c) => (ctxRef = c)} />);
    act(() => ctxRef!.focus('w-inside'));
    await waitFor(() => expect(focused()).toHaveAttribute('aria-label', 'You are inside'));
    expect(focused()).toHaveAttribute('aria-level', '4');
  });

  it('says why it cannot go further', async () => {
    const user = userEvent.setup();
    const leaf = node({ id: 'only', kind: 'x', label: 'Only', speech: 'Only item' });
    render(<Explorer tree={leaf} services={services} label="One" />);
    await user.tab();
    await user.keyboard('{ArrowRight}');
    await waitFor(() => expect(spoken()).toContain('No more detail inside this item'));
    await user.keyboard('{ArrowLeft}');
    await waitFor(() => expect(spoken()).toContain('At the top'));
    await user.keyboard('l');
    await waitFor(() => expect(spoken()).toContain('No links from this item'));
  });

  it('has no axe violations, collapsed and expanded', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <main>
        <Explorer tree={welcomeTree} services={services} label="Tour" />
      </main>,
    );
    const check = async () => {
      const res = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
      expect(res.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ') + ' :: ' + n.failureSummary).join(', ')}`)).toEqual([]);
    };
    await check();
    await user.tab();
    await user.keyboard('{ArrowRight}{ArrowRight}{ArrowDown}{ArrowRight}l');
    await check();
  });
});
