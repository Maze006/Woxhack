/** Readings that once came out wrong: each says something false if it regresses. */
import { beforeAll, describe, expect, it } from 'vitest';
import { validateTree } from '../../core/navnode';
import equationModule from '.';
import { installSreFetch } from './sre-test-setup';

const R = String.raw;

describe('correct readings', () => {
  beforeAll(installSreFetch);
  const read = async (text: string, plainText = false) => {
    const { tree } = await equationModule.parse({ text, options: { plainText } });
    expect(validateTree(tree)).toEqual([]);
    return tree;
  };

  it.each([
    [R`P(A|B)`, false, /A given B/, /divides/],
    [R`E(X \mid Y)`, false, /X given Y/, /divides/],
    [R`3 \mid 12`, false, /3 divides 12/, /given/],
    [R`\binom{n}{k}`, false, /n choose k/, /matrix/],
    [R`\vec{a}\cdot\vec{b}=0`, false, /vector a times vector b/, /arrow/],
    [R`\lim_{x\to0}\frac{\sin x}{x}`, false, /limit as x approaches 0/, /arrow/],
    [R`\sum_{n=0}^{\infty}x^n`, false, /infinity/, /normal/],
    [R`\ce{2H2 + O2 -> 2H2O}`, false, /2 H sub 2 O/, /normal|H of/],
    [R`F=G\frac{m_1m_2}{r^2}`, false, /G times the fraction/, /G of/],
    [R`f(x)=2`, false, /f of x/, /times/],
    [R`PV=nRT`, false, /P V|P times V/, /P of/],
    ['sin(x)^2', true, /sine squared x/, /x squared/],
    ['m1 + m2', true, /m sub 1 plus m sub 2/, /m 1/],
    ['∀x ∈ ℝ', true, /for all x/, /\?/],
  ] as const)('%s', async (text, plain, good, bad) => {
    const t = await read(text, plain);
    expect(t.speech.normal).toMatch(good);
    expect(t.speech.normal).not.toMatch(bad);
  });

  it('recognises known equations however products and fractions are written', async () => {
    for (const s of ['F = G*m1*m2/r^2', 'F = (G m1 m2)/r^2']) expect((await read(s, true)).label, s).toBe("Newton's law of universal gravitation");
    expect((await read('P(A|B) = P(B|A)*P(A)/P(B)', true)).label).toBe("Bayes' theorem");
    expect((await read('E = m v^2 / 2', true)).label).toBe('Equation');
    expect((await read('y = mx + c')).summary).not.toMatch(/at b\b/);
  });

  it('can highlight parts of MathML that carries its own ids, as on Wikipedia', async () => {
    const t = await read('<math class="mwe-math-element" id="mwAQ" data-mw="{&quot;a&quot;:1}"><mrow id="mwAg"><mi id="mwBA">y</mi><mo id="mwBQ">=</mo><mi id="mwBg">u</mi></mrow></math>');
    const left = t.children.find((c) => c.label === 'Left side')!;
    expect(String(t.meta?.svg)).toContain(`id="${left.highlight}"`);
    expect(String(t.meta?.svg)).not.toMatch(/mwBA|mwe-math/);
  });

  it('explains "n choose k" for what it is', async () => {
    const t = await read(R`C=\binom{n}{k}`);
    expect(t.children.find((c) => c.label === 'Right side')?.summary).toBe('The number of ways to choose k things from n.');
  });
});
