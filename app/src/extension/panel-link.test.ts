import { afterEach, describe, expect, it, vi } from 'vitest';
import { isQuickKey, PANEL_PORT, startPanelLink } from './panel-link';

describe('plain M', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('ignores typing, modifiers, repeats and other keys', () => {
    document.body.innerHTML = '<p id="p">x</p><input id="i"><textarea id="t"></textarea><div id="c" contenteditable="true"><b id="b">y</b></div>';
    const press = (id: string, init: KeyboardEventInit) => {
      let hit = false;
      const l = (e: KeyboardEvent) => (hit = isQuickKey(e));
      window.addEventListener('keydown', l, { once: true });
      document.getElementById(id)!.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, composed: true, ...init }));
      return hit;
    };
    expect(press('p', { key: 'm' })).toBe(true);
    expect(press('p', { key: 'M' })).toBe(true); // Caps Lock
    for (const id of ['i', 't', 'b']) expect(press(id, { key: 'm' }), id).toBe(false);
    for (const mod of ['ctrlKey', 'altKey', 'metaKey', 'shiftKey', 'repeat']) expect(press('p', { key: 'm', [mod]: true }), mod).toBe(false);
    expect(press('p', { key: 'n' })).toBe(false);
  });

  it('belongs to the page unless the panel is open', () => {
    let connect!: (p: object) => void;
    let close!: () => void;
    vi.stubGlobal('chrome', { runtime: { onConnect: { addListener: (l: typeof connect) => (connect = l) } } });
    const page = vi.fn();
    document.addEventListener('keydown', page);
    const press = () => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', bubbles: true, composed: true }));
    const postMessage = vi.fn();
    startPanelLink(() => ({ type: 'copied', copied: { type: 'text', text: 'x=1' }, count: 0 }));
    const copy = () => document.body.dispatchEvent(new Event('copy', { bubbles: true }));
    copy();
    press();
    expect(page).toHaveBeenCalledTimes(1);
    connect({ name: PANEL_PORT, postMessage, onDisconnect: { addListener: (l: () => void) => (close = l) } });
    press();
    expect(page).toHaveBeenCalledTimes(1);
    expect(postMessage).toHaveBeenCalledExactlyOnceWith({ type: 'explore' });
    copy();
    expect(postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'copied' }));
    close();
    press();
    copy();
    expect(page).toHaveBeenCalledTimes(2);
    expect(postMessage).toHaveBeenCalledTimes(2);
    document.removeEventListener('keydown', page);
  });
});
