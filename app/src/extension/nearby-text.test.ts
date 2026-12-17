import { describe, expect, it } from 'vitest';
import { findDefinitions } from '../modules/equation/context';
import { nearbyText } from './nearby-text';

const m = (inner: string, id = '') => `<math${id ? ` id="${id}"` : ''}>${inner}</math>`;
const near = (html: string) => {
  document.body.innerHTML = html;
  return nearbyText(document.getElementById('eq')!);
};

describe('text near an equation', () => {
  it('climbs out of display wrappers and reads the next paragraphs first', () => {
    const t = near(`<div><p>Before it.</p><dl><dd><span class="mwe-math-element">${m('<mi>F</mi>', 'eq')}</span>,</dd></dl>
      <p>where ${m('<msub><mi>m</mi><mn>1</mn></msub>')} is the mass and ${m('<mi>a</mi>')} is the acceleration.</p><p>Second.</p><p>Third.</p></div>`);
    expect(t).toBe('where m_1 is the mass and a is the acceleration.\nSecond.\nBefore it.');
    expect(findDefinitions(t, ['m_1', 'a']).map((d) => d.meaning)).toEqual(['the mass', 'the acceleration']);
  });

  it('uses the paragraph around an inline equation', () => {
    expect(near(`<p>We use ${m('<mi>E</mi>', 'eq')}, where m is the mass.</p>`)).toBe('We use;, where m is the mass.');
  });

  it('skips a numbered equation table, and stops at a heading', () => {
    const t = near(`<section><table><tbody><tr><td>${m('<mi>x</mi>', 'eq')}</td><td>(3)</td></tr></tbody></table><p>where x is the cost.</p><h2>Other</h2><p>Far away.</p></section>`);
    expect(t).toBe('where x is the cost.');
  });

  it('reads each formula once, without its hidden LaTeX copy', () => {
    const katex = `<span class="katex"><span class="katex-mathml">${m('<semantics><mi>k</mi><annotation encoding="application/x-tex">k</annotation></semantics>')}</span><span class="katex-html" aria-hidden="true">k</span></span>`;
    expect(near(`<p>${m('<mi>x</mi>', 'eq')}</p><p>where ${katex} is the rate.</p>`)).toBe('where k is the rate.');
    expect(near(`<p>${m('<mi>x</mi>', 'eq')}</p><p>where <img class="mwe-math-fallback-image-inline" alt="{\\displaystyle \\varepsilon _{0}}"> is it.</p>`)).toContain('varepsilon_0 is it');
  });

  it('never reads what the user typed', () => {
    const t = near(`<p>${m('<mi>x</mi>', 'eq')}</p><form>Name <input value="secret1"><textarea>secret2</textarea><div contenteditable="true">secret3</div><select><option>secret4</option></select></form>`);
    expect(t).not.toContain('secret');
  });

  it('is never longer than its limit', () => {
    expect(near(`<p>${m('<mi>x</mi>', 'eq')}</p><p>${'word '.repeat(900)}</p>`).length).toBeLessThanOrEqual(1500);
  });
});

describe('a numbered equation in a layout table', () => {
  it('looks past the table for the definitions', () => {
    document.body.innerHTML =
      '<section><table><tbody><tr><td><math><mi>v</mi></math></td><td>(<b>A</b>)</td></tr></tbody></table><p>where:</p><ul><li>v is the flow speed</li></ul></section>';
    expect(nearbyText(document.querySelector('math')!)).toContain('v is the flow speed');
  });
});
