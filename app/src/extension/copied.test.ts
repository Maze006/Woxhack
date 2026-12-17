import { afterEach, describe, expect, it } from 'vitest';
import { readCopied } from './copied';
import { findEquations } from './find-math';

const math = (v: string) => `<math><mi>${v}</mi><mo>=</mo><mn>1</mn></math>`;
const copy = (own: string) => Object.assign(new Event('copy'), { clipboardData: { getData: () => own } }) as unknown as ClipboardEvent;

function select(from: Node, a: number, to: Node, b: number) {
  const r = document.createRange();
  r.setStart(from, a);
  r.setEnd(to, b);
  const s = window.getSelection()!;
  s.removeAllRanges();
  s.addRange(r);
}
const read = (own = '') => readCopied(copy(own), findEquations(document));

describe('copying on a page', () => {
  afterEach(() => window.getSelection()?.removeAllRanges());

  it('finds the copied equation, selected exactly, partly or loosely', () => {
    document.body.innerHTML = `<p id="p">Here ${math('a')} and so ${math('b')} holds.</p>`;
    const p = document.getElementById('p')!;
    const [, b] = document.querySelectorAll('math');
    select(b, 0, b, 3);
    expect(read()).toEqual({ type: 'equation', index: 1 });
    select(b.firstChild!, 0, b.firstChild!, 1);
    expect(read()).toEqual({ type: 'equation', index: 1 });
    select(p.childNodes[2], 3, p.childNodes[4], 4);
    expect(read()).toEqual({ type: 'equation', index: 1 });
  });

  it('ignores a paragraph that contains maths', () => {
    document.body.innerHTML = `<p id="p">This long sentence talks about many things before ${math('a')} and after it as well.</p>`;
    const p = document.getElementById('p')!;
    select(p, 0, p, p.childNodes.length);
    expect(read()).toBeNull();
  });

  it('takes formula text, prefers what the page put on the clipboard, and ignores the rest', () => {
    document.body.innerHTML = '<p id="f">x^2 + 3x = 5</p><p id="t">my secret note</p>';
    const all = (id: string) => select(document.getElementById(id)!, 0, document.getElementById(id)!, 1);
    all('f');
    expect(read()).toEqual({ type: 'text', text: 'x^2 + 3x = 5' });
    expect(read('\\frac{a}{b}')).toEqual({ type: 'text', text: '\\frac{a}{b}' });
    all('t');
    expect(read()).toBeNull();
  });
});
