import { beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import { installSreFetch, mockCtx } from './sre-test-setup';
import mod from './index';
import { QUADRATIC } from './samples';

beforeAll(() => installSreFetch());

describe('EquationView', () => {
  it('renders an aria-hidden SVG, highlights the focused part and selects on click', async () => {
    const { tree } = await mod.parse({ text: QUADRATIC });
    const View = mod.View!;
    const onSelect = vi.fn();
    const num = tree.children[1].children[0];
    const { container, rerender } = render(<View tree={tree} focusedId={null} onSelect={onSelect} ctx={mockCtx()} />);
    const view = container.querySelector('.equation-view')!;
    expect(view.getAttribute('aria-hidden')).toBe('true');
    expect(view.querySelector('svg')).not.toBeNull();
    expect(view.querySelectorAll('[tabindex], a, button').length).toBe(0);
    rerender(<View tree={tree} focusedId={num.id} onSelect={onSelect} ctx={mockCtx()} />);
    const el = view.querySelector(`[id="${num.highlight}"]`)!;
    expect(el).not.toBeNull();
    expect(el.classList.contains('equation-hl')).toBe(true);
    expect(view.querySelectorAll('.equation-hl').length).toBe(1);
    const den = tree.children[1].children[1];
    fireEvent.click(view.querySelector(`[id="${den.highlight}"]`)!);
    expect(onSelect).toHaveBeenLastCalledWith(den.id);
    // A click on a glyph selects the deepest part that contains it (here the 2 of "2 a").
    fireEvent.click(view.querySelector(`[id="${den.highlight}"] path`)!);
    expect(onSelect).toHaveBeenLastCalledWith(den.children[0].id);
  });
});
