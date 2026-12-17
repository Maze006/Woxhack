import { describe, expect, it } from 'vitest';
import { detectScore, extractEquations, extractFromMarkdown, splitMultiline } from './extract';
import { normalizeLatex } from './known';
import { ParseError } from '../../core/module';
import { DERIVATION, MARKDOWN } from './samples';

describe('extractEquations', () => {
  it('reads bare LaTeX and every delimiter as a single equation', () => {
    for (const t of ['x^2', '$x^2$', '$$x^2$$', '\\[x^2\\]', '\\(x^2\\)']) {
      expect(extractEquations({ text: t })).toEqual({ mode: 'single', items: [{ kind: 'latex', text: 'x^2', line: 1 }] });
    }
  });
  it('keeps an align environment whole', () => {
    const r = extractEquations({ text: DERIVATION });
    expect(r.mode).toBe('single');
    expect(r.items[0].text).toContain('\\begin{align}');
  });
  it('lists the equations in Markdown, ignoring code, prices and lone symbols', () => {
    const r = extractEquations({ text: MARKDOWN });
    expect(r.mode).toBe('list');
    expect(r.items.map((i) => i.text)).toEqual(['a^2 + b^2 = c^2', 'e^{i\\pi} + 1 = 0', 'E = mc^2']);
    expect(r.items[1].line).toBe(7);
    const md = 'It costs $5 and $10. Code: `$x$`. Then $y = 2x$ and \\(z=1\\).';
    expect(extractFromMarkdown(md).map((i) => i.text)).toEqual(['y = 2x', 'z=1']);
  });
  it('reads the Markdown cells of a Jupyter notebook', () => {
    const nb = JSON.stringify({ cells: [
      { cell_type: 'markdown', source: ['Energy: $E = mc^2$\n'] },
      { cell_type: 'code', source: ['x = "$a = b$"'] },
      { cell_type: 'markdown', source: 'and $$F = ma$$' },
    ] });
    const r = extractEquations({ text: nb, filename: 'physics.ipynb' });
    expect(r.items.map((i) => i.text)).toEqual(['E = mc^2', 'F = ma']);
    expect(() => extractEquations({ text: '{oops', filename: 'a.ipynb' })).toThrow(ParseError);
  });
  it('finds MathML', () => {
    const r = extractEquations({ text: '<math><mi>x</mi></math>' });
    expect(r.items[0].kind).toBe('mathml');
  });
  it('rejects empty input', () => {
    expect(() => extractEquations({ text: '   ' })).toThrow(ParseError);
  });
});

describe('splitMultiline', () => {
  it('splits align into lines without alignment marks, labels or tags', () => {
    expect(splitMultiline('\\begin{align*} a &= b + c \\label{x} \\\\[2pt] &= d \\nonumber \\end{align*}')).toEqual(['a = b + c', '= d']);
  });
  it('does not split inside a nested matrix', () => {
    const l = splitMultiline('\\begin{aligned} M &= \\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix} \\\\ x &= 1 \\end{aligned}');
    expect(l).toEqual(['M = \\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}', 'x = 1']);
  });
  it('unwraps equation around aligned/split', () => {
    expect(splitMultiline('\\begin{equation}\\begin{split} a&=1\\\\b&=2\\end{split}\\end{equation}')).toEqual(['a=1', 'b=2']);
    expect(splitMultiline('x = 1')).toBeNull();
  });
});

describe('detectScore', () => {
  it('scores math high and other modules’ formats low', () => {
    expect(detectScore({ text: '\\frac{a}{b}' })).toBeGreaterThan(0.8);
    expect(detectScore({ text: '<math><mi>x</mi></math>' })).toBeGreaterThan(0.9);
    expect(detectScore({ text: DERIVATION })).toBeGreaterThan(0.9);
    expect(detectScore({ text: MARKDOWN })).toBeGreaterThanOrEqual(0.8);
    expect(detectScore({ text: 'digraph G { q0 -> q1 [label="1"]; }' })).toBeLessThan(0.3);
    expect(detectScore({ text: 'x,y\n0,1\n1,2\n2,4' })).toBeLessThan(0.3);
    expect(detectScore({ text: '.title RC\nR1 1 2 10k\nC1 2 0 100n' })).toBeLessThan(0.3);
    expect(detectScore({ text: '' })).toBe(0);
  });
});

describe('normalizeLatex', () => {
  it('removes whitespace, sizing, spacing and brace noise', () => {
    const a = normalizeLatex('x=\\dfrac{-b\\pm\\sqrt{b^{2}-4ac}}{2a}');
    const b = normalizeLatex('x = \\frac{ -b \\pm \\sqrt{ b^2 - 4 a c } }{ 2 a }');
    expect(a).toBe(b);
    expect(normalizeLatex('\\left( a \\right)\\,\\mathrm{d}x')).toBe(normalizeLatex('(a)dx'));
    expect(normalizeLatex('\\varepsilon_0')).toBe(normalizeLatex('\\epsilon_{0}'));
    expect(normalizeLatex('\\alpha x')).toBe('\\alpha x');
  });
});
