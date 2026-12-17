import { beforeAll, describe, expect, it, vi } from 'vitest';
import { installSreFetch, mockCtx, requestedUrls } from './sre-test-setup';
import mod from './index';
import { getSreBasePath, setSreBasePath } from './config';
import { KNOWN_EQUATIONS } from './known-equations';
import { ParseError, type ModuleInput } from '../../core/module';
import { findById, validateTree, walk, type NavNode } from '../../core/navnode';
import { QUADRATIC } from './samples';

const parse = (input: ModuleInput) => mod.parse(input).then((r) => r.tree);

/** Follow labels from the root, e.g. child(tree, 'Right side', 'Numerator'). */
function child(tree: NavNode, ...labels: string[]): NavNode {
  let cur = tree;
  for (const l of labels) {
    const next = cur.children.find((c) => c.label === l);
    if (!next) throw new Error(`No child "${l}" under "${cur.label}": ${cur.children.map((c) => c.label).join(', ')}`);
    cur = next;
  }
  return cur;
}

const BRAILLE = /^[\u2800-\u28FF\n]+$/;

beforeAll(() => installSreFetch());

describe('samples', () => {
  it('every sample parses into a valid tree', async () => {
    for (const s of mod.samples) {
      const r = await mod.parse(s.input);
      expect(validateTree(r.tree), s.id).toEqual([]);
      expect(r.warnings, s.id).toEqual([]);
      expect(r.tree.summary, s.id).toBeTruthy();
    }
  }, 60_000);

  it('loads SRE rules only from the configured base path, never a CDN', () => {
    expect(requestedUrls.length).toBeGreaterThan(0);
    for (const u of requestedUrls) expect(u.startsWith('/sre/mathmaps/')).toBe(true);
    expect(requestedUrls.some((u) => u.endsWith('/en.json'))).toBe(true);
    expect(requestedUrls.some((u) => u.endsWith('/nemeth.json'))).toBe(true);
  });

  it('setSreBasePath changes the base path', () => {
    setSreBasePath('chrome-extension://abc/sre/mathmaps/');
    expect(getSreBasePath()).toBe('chrome-extension://abc/sre/mathmaps');
    setSreBasePath('/sre/mathmaps');
  });
});

describe('quadratic formula', () => {
  it('reads numerator, denominator and discriminant in ClearSpeak', async () => {
    const t = await parse({ text: QUADRATIC });
    expect(t.label).toBe('Quadratic formula');
    expect(t.speech.normal).toBe(
      'Quadratic formula: x equals the fraction with numerator negative b plus or minus the square root of b squared minus 4 a c and denominator 2 a.',
    );
    expect(t.summary).toMatch(/solutions x of any quadratic equation/);
    const num = child(t, 'Right side', 'Numerator');
    expect(num.speech.normal).toBe('negative b plus or minus the square root of b squared minus 4 a c');
    expect(child(t, 'Right side', 'Denominator').speech.normal).toBe('2 a');
    const sqrt = child(num, 'Term 2');
    expect(sqrt.speech.brief).toBe('square root');
    const disc = child(sqrt, 'Discriminant');
    expect(disc.speech.normal).toBe('b squared minus 4 a c');
    expect(disc.summary).toMatch(/how many real solutions/);
    expect(child(disc, 'Term 1', 'Exponent').speech.normal).toBe('2');
    expect(child(t, 'Left side').children).toEqual([]); // a single identifier is a leaf
    expect(child(t, 'Right side').speech.verbose).toMatch(/end root and denominator 2 a end fraction/);
  });

  it('reads the same parts in MathSpeak', async () => {
    const t = await parse({ text: QUADRATIC, options: { mathStyle: 'mathspeak' } });
    expect(validateTree(t)).toEqual([]);
    expect(t.speech.normal).toBe(
      'Quadratic formula: x equals StartFrac negative b plus or minus StartRoot b squared minus 4 a c EndRoot Over 2 a EndFrac.',
    );
    expect(t.speech.verbose).toContain('StartFraction negative b plus or minus StartRoot b squared minus 4 a c EndRoot Over 2 a EndFraction');
    const num = child(t, 'Right side', 'Numerator');
    expect(num.speech.normal).toBe('negative b plus or minus StartRoot b squared minus 4 a c EndRoot');
    expect(child(num, 'Term 2', 'Discriminant').speech.normal).toBe('b squared minus 4 a c');
  });

  it('has Nemeth Braille for the root and its parts', async () => {
    const t = await parse({ text: QUADRATIC });
    expect(t.braille).toMatch(BRAILLE);
    expect(t.braille).toBe('⠭⠀⠨⠅⠀⠹⠤⠃⠬⠤⠜⠃⠘⠆⠐⠤⠲⠁⠉⠻⠌⠆⠁⠼');
    expect(child(t, 'Right side', 'Denominator').braille).toBe('⠆⠁');
    let withBraille = 0;
    walk(t, (n) => {
      if (n.braille) withBraille++;
    });
    expect(withBraille).toBeGreaterThan(15);
  });

  it('lists the variables with their meanings', async () => {
    const t = await parse({ text: QUADRATIC });
    const vars = child(t, 'Variables');
    expect(vars.children.map((c) => c.label).sort()).toEqual(['a', 'b', 'c', 'x']);
    expect(child(vars, 'a').speech.normal).toBe('a: the number multiplying x squared');
    const a = child(vars, 'a');
    expect(a.links?.length).toBe(2); // in the discriminant and in the denominator
    for (const l of a.links ?? []) expect(findById(t, l.targetId)).not.toBeNull();
    expect(String(t.meta?.glossary)).toMatch(/^Variables: x, the unknown/);
  });
});

describe('known equations', () => {
  it('matches spelling variants: \\dfrac, braces, spacing, \\left/\\right', async () => {
    const t = await parse({ text: 'x=\\dfrac{-b\\pm\\sqrt{b^{2}-4ac}}{2a}' });
    expect(t.label).toBe('Quadratic formula');
    expect((await parse({ text: '$$ e^{i \\pi}+1=0 $$' })).label).toBe("Euler's identity");
    expect((await parse({ text: 'F = \\left( m \\right) a' })).label).toBe("Newton's second law");
  });

  it('matches reordered variants through the semantic key', async () => {
    expect((await parse({ text: 'mc^2 = E' })).label).toBe('Mass–energy equivalence');
    expect((await parse({ text: 'x = \\frac{-b \\pm \\sqrt{-4ac + b^2}}{2a}' })).label).toBe('Quadratic formula');
    expect((await parse({ text: 'b^2 + a^2 = c^2' })).label).toBe('Pythagorean theorem');
    expect((await parse({ text: 'V = R I' })).label).toBe("Ohm's law");
  });

  it('matches MathML input', async () => {
    const t = await parse({ text: '<math xmlns="http://www.w3.org/1998/Math/MathML"><mi>E</mi><mo>=</mo><mi>m</mi><msup><mi>c</mi><mn>2</mn></msup></math>' });
    expect(t.label).toBe('Mass–energy equivalence');
    expect(child(t, 'Variables', 'c').speech.normal).toMatch(/speed of light/);
  });

  it('does not claim an unknown equation', async () => {
    const t = await parse({ text: 'y = 3x^2 - 7' });
    expect(t.label).toBe('Equation');
    expect(t.summary).toBe('This equation gives y in terms of x. It contains a power. It uses 2 variables: y and x.');
  });

  it('recognises every library entry from its first pattern', async () => {
    for (const e of KNOWN_EQUATIONS) {
      const t = await parse({ text: e.patterns[0] });
      expect(t.label, e.id).toBe(e.name);
      expect(validateTree(t), e.id).toEqual([]);
    }
  }, 120_000);

  it('labels Gauss’s law and its integral', async () => {
    const t = await parse({ text: mod.samples[1].input.text });
    expect(t.label).toBe("Gauss's law, integral form");
    const lhs = child(t, 'Left side');
    expect(lhs.speech.brief).toBe('contour integral over S');
    expect(lhs.children.map((c) => c.label)).toEqual(['Region', 'Integrand', 'Differential']);
    expect(child(t, 'Variables', 'epsilon sub 0').speech.normal).toMatch(/permittivity/);
  });
});

describe('structures', () => {
  it('labels integrals with limits, functions and matrices', async () => {
    const t = await parse({ text: '\\int_a^b \\sin(x)\\,dx' });
    expect(t.speech.brief).toBe('integral, from a to b');
    expect(t.children.map((c) => c.label)).toEqual(['Limits', 'Integrand', 'Differential', 'Variables']);
    expect(child(t, 'Limits').children.map((c) => c.label)).toEqual(['Lower limit', 'Upper limit']);
    expect(child(t, 'Integrand').children.map((c) => c.label)).toEqual(['Function', 'Argument of sine']);
    const d = await parse({ text: mod.samples[2].input.text });
    const m = child(d, 'Left side', 'Argument of determinant');
    expect(m.speech.brief).toBe('2 by 2 matrix');
    expect(child(m, 'Row 2', 'Column 1').speech.normal).toBe('c');
  });

  it('turns align into steps', async () => {
    const t = await parse(mod.samples[4].input);
    expect(t.kind).toBe('derivation');
    expect(t.children.map((c) => c.label)).toEqual(['Step 1 of 4', 'Step 2 of 4', 'Step 3 of 4', 'Step 4 of 4', 'Variables']);
    expect(t.speech.normal).toBe('A derivation in 4 steps, from 3 x plus 5 equals 11 to x equals 2.');
    expect(child(t, 'Step 2 of 4').speech.normal).toBe('Step 2 of 4: 3 x equals 11 minus 5.');
    expect(child(t, 'Step 2 of 4', 'Right side').speech.normal).toBe('11 minus 5');
  });

  it('lists the equations of Markdown text', async () => {
    const t = await parse(mod.samples[5].input);
    expect(t.label).toBe('3 equations');
    expect(t.speech.normal).toBe("Text with 3 equations: Pythagorean theorem, Euler's identity and Mass–energy equivalence.");
    expect(t.children.map((c) => c.label)).toEqual(['Equation 1 of 3', 'Equation 2 of 3', 'Equation 3 of 3']);
    expect(t.children[0].speech.normal).toBe('Pythagorean theorem: a squared plus b squared equals c squared.');
    expect(child(t, 'Equation 3 of 3', 'Variables').children.length).toBe(3);
  });

  it('skips a broken equation in a list with a warning', async () => {
    const r = await mod.parse({ text: 'Good $x = 1$ and bad $\\frac{a}{b$ and $y=2$.' });
    expect(r.tree.children.length).toBe(2);
    expect(r.warnings[0]).toMatch(/Equation 2 .* skipped/);
  });
});

describe('errors', () => {
  it('reports malformed LaTeX helpfully', async () => {
    await expect(parse({ text: '\\frac{a}{b' })).rejects.toThrow(/closing brace/);
    await expect(parse({ text: '\\frac{a}{b' })).rejects.toBeInstanceOf(ParseError);
    await expect(parse({ text: '\\foo{x} = 1' })).rejects.toThrow(/unknown command \\foo/);
    await expect(parse({ text: 'x^' })).rejects.toThrow(/superscript/);
    await expect(parse({ text: '\\left( x' })).rejects.toThrow(/\\left/);
    await expect(parse({ text: '' })).rejects.toThrow(ParseError);
  });
});

describe('actions', () => {
  it('g speaks the glossary of the nearest equation', async () => {
    const t = await parse({ text: QUADRATIC });
    const ctx = mockCtx();
    const g = mod.actions!.find((a) => a.key === 'g')!;
    await g.run(child(t, 'Right side', 'Denominator'), t, ctx);
    expect(ctx.spoken[0]).toMatch(/^Variables: x, the unknown; .*c, the constant term\.$/);
  });

  it('c copies the focused part’s Braille and confirms', async () => {
    const t = await parse({ text: QUADRATIC });
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    const ctx = mockCtx();
    const c = mod.actions!.find((a) => a.key === 'c')!;
    await c.run(child(t, 'Right side', 'Denominator'), t, ctx);
    expect(writeText).toHaveBeenCalledWith('⠆⠁');
    expect(ctx.spoken[0]).toBe('Copied the Nemeth Braille for Denominator to the clipboard.');
  });
});
