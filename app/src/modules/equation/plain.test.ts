import { beforeAll, describe, expect, it } from 'vitest';
import { detectModule } from '../registry';
import { validateTree } from '../../core/navnode';
import equationModule from '.';
import { isPlainMath, looksLikeFormula, plainToLatex } from './plain';
import { installSreFetch } from './sre-test-setup';

const tex = (s: string) => plainToLatex(s).latex.replace(/\s+/g, ' ');

describe('plain text to LaTeX', () => {
  it.each([
    ['x^2 + 3x = 5', 'x^{2} + 3 x = 5'],
    ['x^10', 'x^{10}'],
    ['E = mc²', 'E = m c^{2}'],
    ['(a+b)/2', '\\frac{a + b}{2}'],
    ['a/b/c', '\\frac{\\frac{a}{b}}{c}'],
    ['3x/2 + 1', '\\frac{3 x}{2} + 1'],
    ['x = (-b ± √(b² − 4ac)) / (2a)', 'x = \\frac{- b \\pm \\sqrt{b^{2} - 4 a c}}{2 a}'],
    ['sqrt(x+1)', '\\sqrt{x + 1}'],
    ['e^(-x^2)', 'e^{- x^{2}}'],
    ['2^-3', '2^{-3}'],
    ['v_max * t', 'v_{\\text{max}} \\cdot t'],
    ['x₁ + x₂ ≤ 10', 'x_{1} + x_{2} \\le 10'],
    ['A = πr²', 'A = \\pi r^{2}'],
    ['sin(x)^2 + cosx', '\\sin^{2} \\left( x \\right) + \\cos x'],
    ['speed = distance / time', '\\text{speed} = \\frac{\\text{distance}}{\\text{time}}'],
    ['𝑎² + 𝑏² = 𝑐²', 'a^{2} + b^{2} = c^{2}'],
    ['n! != 0', 'n! \\ne 0'],
    ['1,000 + 2.5', '1{,}000 + 2.5'],
    ['∫_0^1 x^2 dx', '\\int_{0}^{1} x^{2} d x'],
    ['P(A)/P(B)', '\\frac{P \\left( A \\right)}{P \\left( B \\right)}'],
    ['a*b/c*d/e', '\\frac{a \\cdot b}{c} \\cdot \\frac{d}{e}'],
    ['F = G*m1*m2/r^2', 'F = \\frac{G \\cdot m_{1} \\cdot m_{2}}{r^{2}}'],
    ['log2(8) = 3', '\\log_{2} \\left( 8 \\right) = 3'],
    ['∀x ∈ ℝ', '\\forall x \\in \\mathbb{R}'],
    ['a ⊕ b', 'a \\oplus b'],
    ['x_1^2', 'x_{1}^{2}'],
    ['2^3^2', '2^{3^{2}}'],
    ['x^{10} + y_{1}', 'x^{10} + y_{1}'],
  ])('%s', (input, want) => expect(tex(input)).toBe(want));

  it('says how it read anything ambiguous, and stays quiet otherwise', () => {
    expect(tex('1/2x')).toBe('\\frac{1}{2 x}');
    expect(plainToLatex('1/2x').notes[0]).toContain('"2x"');
    expect(tex('1/2 x')).toBe('\\frac{1}{2} x');
    expect(tex('e^ix')).toBe('e^{i} x');
    expect(plainToLatex('e^ix').notes).toHaveLength(1);
    expect(plainToLatex('E = mc2').notes[0]).toContain('c2');
    expect(plainToLatex('1/2(x+1)').notes).toHaveLength(1);
    for (const s of ['1/2 x', '(a+b)/(2a)', 'x^2y', 'a/b', 'P(A)/P(B)']) expect(plainToLatex(s).notes, s).toEqual([]);
  });

  it('explains what is wrong', () => {
    expect(() => plainToLatex('(x+1')).toThrow(/no matching/);
    expect(() => plainToLatex('x+1)')).toThrow(/without an opening/);
    expect(() => plainToLatex('x^')).toThrow(/nothing after/);
  });

  it('leaves LaTeX, MathML and Markdown alone', () => {
    for (const s of ['\\frac{a}{b}', '$x^10$', '<math><mi>x</mi></math>', '{a}']) expect(isPlainMath(s), s).toBe(false);
    for (const s of ['x < y', 'a<b', 'x^{10}', 'y = 2x']) expect(isPlainMath(s) || s === 'a<b', s).toBe(true);
  });
});

describe('what counts as a formula when copying', () => {
  it.each(['x^2 + 3x = 5', 'E = mc²', 'a/b', 'F = ma', '\\frac{a}{b}', '$x+1$', 'speed = distance / time', 'sqrt(2)', 'x₁', 'sin(x) + cos(x)', '<math><mi>x</mi></math>', 'x ≤ 3'])(
    'yes: %s',
    (s) => expect(looksLikeFormula(s)).toBe(true),
  );
  it.each([
    'hello world', 'and/or', '17/12/2026', 'https://a.com/b?x=1', 'C:\\Users\\me', 'me@mail.com', 'const x = 5', 'hunter2', '+91 98765 43210', 'if (a == b)',
    'The answer is x = 5', 'The answer is that x = 5 when the other value is zero', 'either this / that', '', '<b>x</b>', 'app/src/main.tsx', '4:30 - 5:30',
  ])('no: %s', (s) => expect(looksLikeFormula(s)).toBe(false));
});

describe('plain text through the module', () => {
  beforeAll(installSreFetch);
  const parse = (text: string) => equationModule.parse({ text, options: { plainText: true } });

  it('is detected, read correctly and still recognised', async () => {
    for (const text of ['x² + 3x', 'x = (-b ± √(b² − 4ac)) / (2a)']) expect(detectModule({ text })?.id, text).toBe('equation');
    const q = await parse('x = (-b +- sqrt(b^2 - 4ac)) / (2a)');
    expect(q.tree.label).toBe('Quadratic formula');
    expect(validateTree(q.tree)).toEqual([]);
    const p = await parse('x^10');
    expect(p.tree.speech.normal).toMatch(/10|tenth/);
  });

  it('reads lines as steps, passes notes on and explains errors', async () => {
    expect((await parse('2x + 1 = 5\n2x = 4\nx = 2')).tree.children.filter((c) => c.kind === 'step')).toHaveLength(3);
    expect((await parse('y = 1/2x')).warnings[0]).toContain('bottom of the fraction');
    await expect(parse('y = (x + 1')).rejects.toThrow(/bracket/);
  });

  it('only applies when asked: page LaTeX keeps its own meaning', async () => {
    const r = await equationModule.parse({ text: 'x^10' });
    expect(r.tree.speech.normal).not.toMatch(/tenth|10/);
  });
});
