import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { beforeEach, describe, expect, it } from 'vitest';
import { StartPage } from '../components/StartPage';
import { node } from '../navnode';
import { profileSettings } from '../profile';
import { createCoreServices, type CoreServices } from '../services';
import { memoryBackend, sanitize } from '../settings';
import { StepExplorer } from './StepExplorer';
import { currentPart, framesTo, partsOf, shortText } from './steps';

const leaf = (id: string, links?: { label: string; targetId: string }[]) =>
  node({ id, kind: 'part', label: id.toUpperCase(), speech: `${id} reading`, links });
const tree = node({
  id: 'root',
  kind: 'circuit',
  label: 'Filter',
  speech: 'A filter: 2 parts',
  summary: 'Filter. It keeps 3.5 volts. It is slow. It is old.',
  children: [
    node({ id: 'components', kind: 'category', label: 'Components', speech: 'Components', children: [leaf('r1', [{ label: 'to c1', targetId: 'c1' }]), leaf('c1')] }),
    node({ id: 'more', kind: 'analysis', label: 'Analysis', speech: 'Analysis', children: [leaf('x'), leaf('y')] }),
  ],
});

describe('steps', () => {
  it('shows the whole first, then list members directly', () => {
    expect(partsOf(tree, 'root').map((n) => n.id)).toEqual(['root', 'r1', 'c1', 'more']);
    expect(partsOf(tree, 'more').map((n) => n.id)).toEqual(['x', 'y']);
  });
  it('finds the way to every node', () => {
    for (const id of ['root', 'r1', 'c1', 'more', 'x', 'y']) expect(currentPart(tree, framesTo(tree, id)).id).toBe(id);
    expect(currentPart(tree, framesTo(tree, 'components')).id).toBe('r1');
  });
  it('keeps to two sentences and drops a repeated title', () => {
    expect(shortText(tree)).toBe('It keeps 3.5 volts. It is slow.');
  });
  it('never changes the case of a name', () => {
    for (const t of ['q1 is a state', 'x', 'phi, appears 1 time', 'nu is the viscosity']) expect(shortText(node({ id: 'n', kind: 'k', label: 'L', speech: t }))).toBe(t);
  });
  it('says what a part is before what it means, when that is short', () => {
    const sum = { id: 'n', kind: 'sum', label: 'Numerator', summary: 'Terms added or subtracted.' };
    expect(shortText(node({ ...sum, speech: 'negative b plus 2' }))).toBe('Negative b plus 2. Terms added or subtracted.');
    expect(shortText(node({ ...sum, speech: 'term '.repeat(30) }))).toBe('Terms added or subtracted.');
    expect(shortText(node({ ...sum, speech: 'x: the unknown' }))).toBe('Terms added or subtracted.');
  });
});

describe('start page and step screen', () => {
  let services: CoreServices;
  beforeEach(async () => {
    services = createCoreServices(memoryBackend());
    await services.settings.whenReady();
  });

  it('offers three boxes and saves one press as a whole profile', async () => {
    let done = 0;
    const { container } = render(
      <main>
        <StartPage services={services} onDone={() => done++} />
      </main>,
    );
    expect(screen.getAllByRole('group').map((g) => g.querySelector('h3')?.textContent)).toEqual(['Listen', 'Easy reading', 'One step at a time']);
    const res = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
    expect(res.violations.map((v) => v.id)).toEqual([]);
    await userEvent.click(screen.getAllByRole('button', { name: 'No voice' })[1]);
    expect(done).toBe(1);
    expect(services.settings.get()).toMatchObject({ profile: 'steps', outputMode: 'screenreader', ndMode: true });
  });

  it('drops an unknown profile', () => expect(sanitize({ profile: 'x' as never }).profile).toBeNull());

  it('walks, looks inside, follows a link and comes back', async () => {
    const user = userEvent.setup();
    services.settings.set(profileSettings('steps', false));
    const { container } = render(
      <main>
        <h1>T</h1>
        <h2>T</h2>
        <StepExplorer tree={tree} services={services} />
      </main>,
    );
    const title = () => container.querySelector('.steps-title')?.textContent;
    const press = (name: RegExp) => user.click(screen.getByRole('button', { name }));
    expect(title()).toBe('Filter');
    expect(screen.getByText('Part 1 of 4')).toBeInTheDocument();
    await press(/^Next/);
    expect(title()).toBe('R1');
    await waitFor(() => expect(document.body.textContent).toContain('R1. r1 reading'));
    await press(/To c1/);
    expect(title()).toBe('C1');
    await press(/Return to R1/);
    expect(title()).toBe('R1');
    await user.keyboard('{Tab}');
    await press(/^Next/);
    await press(/^Next/);
    await press(/Look inside/);
    expect(screen.getByText('Part 1 of 2, inside Analysis')).toBeInTheDocument();
    await press(/^Next/);
    await press(/Done: back to Analysis/);
    expect(title()).toBe('Analysis');
    expect(screen.queryByRole('button', { name: /Hear it/ })).toBeNull();
    expect(screen.queryByText('All parts')).toBeNull();
    const res = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
    expect(res.violations.map((v) => v.id)).toEqual([]);
  });

  it('easy reading also lists every part', () => {
    services.settings.set(profileSettings('reading', true));
    render(<StepExplorer tree={tree} services={services} />);
    expect(screen.getByText('All parts')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Hear it/ })).toBeInTheDocument();
  });
});
