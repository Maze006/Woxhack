import { describe, expect, it } from 'vitest';
import { cleanLatex, equationContaining, findEquations } from './find-math';

function page(html: string): HTMLElement {
  const d = document.createElement('div');
  d.innerHTML = html;
  return d;
}

describe('findEquations', () => {
  it('reads KaTeX from its TeX annotation, once', () => {
    const root = page(`<p>Energy <span class="katex"><span class="katex-mathml"><math><semantics><mrow><mi>E</mi></mrow>
      <annotation encoding="application/x-tex">E = mc^2</annotation></semantics></math></span><span class="katex-html">E=mc2</span></span></p>`);
    const eqs = findEquations(root);
    expect(eqs).toHaveLength(1);
    expect(eqs[0]).toMatchObject({ source: 'E = mc^2', format: 'latex' });
    expect(eqs[0].element.classList.contains('katex')).toBe(true);
  });

  it('reads Wikipedia maths from the alt text, highlighting the image', () => {
    const root = page(`<span class="mwe-math-element"><span class="mwe-math-mathml-inline mwe-math-mathml-a11y" style="display:none">
      <math alttext="{\\displaystyle a^{2}+b^{2}=c^{2}}"><semantics><mrow/><annotation encoding="application/x-tex">{\\displaystyle a^{2}+b^{2}=c^{2}}</annotation></semantics></math></span>
      <img class="mwe-math-fallback-image-inline" alt="{\\displaystyle a^{2}+b^{2}=c^{2}}" src="x.svg"></span>`);
    const eqs = findEquations(root);
    expect(eqs).toHaveLength(1);
    expect(eqs[0].source).toBe('a^{2}+b^{2}=c^{2}');
    expect(eqs[0].element.tagName).toBe('IMG');
  });

  it('reads MathJax 3 output through its assistive MathML, and plain MathML', () => {
    const root = page(`<mjx-container class="MathJax" jax="CHTML"><mjx-math aria-hidden="true">x</mjx-math>
      <mjx-assistive-mml><math><mi>x</mi><mo>=</mo><mn>2</mn></math></mjx-assistive-mml></mjx-container>
      <p><math display="block"><mfrac><mn>1</mn><mn>2</mn></mfrac></math></p>`);
    const eqs = findEquations(root);
    expect(eqs.map((e) => e.format)).toEqual(['mathml', 'mathml']);
    expect(eqs[0].source).toMatch(/^<math[\s>].*<mn>2<\/mn><\/math>$/s);
    expect(eqs[1].source).toContain('<mfrac>');
  });

  it('reads MathJax 2 TeX scripts and highlights the rendered span', () => {
    const root = page(`<span class="MathJax" id="MathJax-Element-1-Frame">rendered</span><script type="math/tex; mode=display">\\int_0^1 x\\,dx</script>
      <span>and</span><script type="math/tex">y=2</script>`);
    const eqs = findEquations(root);
    expect(eqs.map((e) => e.source)).toEqual(['\\int_0^1 x\\,dx', 'y=2']);
    expect(eqs[0].element.id).toBe('MathJax-Element-1-Frame');
  });

  it('reads data-latex and skips elements with no maths', () => {
    const root = page(`<span data-latex="\\(\\alpha + \\beta\\)">αβ</span><math></math><img class="tex" alt="">`);
    const eqs = findEquations(root);
    expect(eqs).toHaveLength(1);
    expect(eqs[0].source).toBe('\\alpha + \\beta');
  });

  it('finds the equation holding a node', () => {
    const root = page(`<p><span class="katex" id="a"><span class="katex-mathml"><math><semantics><annotation encoding="application/x-tex">a</annotation></semantics></math></span><b id="inner">a</b></span></p>`);
    const eqs = findEquations(root);
    expect(equationContaining(eqs, root.querySelector('#inner')!.firstChild)).toBe(0);
    expect(equationContaining(eqs, root.querySelector('p'))).toBe(-1);
  });
});

describe('cleanLatex', () => {
  it('drops displaystyle wrappers and delimiters', () => {
    expect(cleanLatex('{\\displaystyle x^2}')).toBe('x^2');
    expect(cleanLatex('$$x$$')).toBe('x');
    expect(cleanLatex('\\[x\\]')).toBe('x');
  });
});

describe('punctuation after a displayed equation', () => {
  const first = (html: string) => {
    document.body.innerHTML = html;
    return findEquations(document)[0].source;
  };
  it('is dropped from LaTeX, but not from inside it', () => {
    expect(cleanLatex('{\\displaystyle x=1,}')).toBe('x=1');
    expect(cleanLatex('x=1\\,.')).toBe('x=1');
    expect(cleanLatex('f(x,y)')).toBe('f(x,y)');
    expect(cleanLatex('x\\,')).toBe('x\\,');
  });
  it('is dropped from MathML, also when nested, but not from a subscript', () => {
    expect(first('<math><mrow><mstyle><mi>x</mi><mo>=</mo><mn>1</mn><mspace></mspace><mo>,</mo></mstyle></mrow></math>')).not.toContain(',');
    expect(first('<math><msub><mi>a</mi><mrow><mi>i</mi><mo>,</mo></mrow></msub></math>')).toContain(',');
  });
});
