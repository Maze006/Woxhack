/**
 * Finds the equations on any web page (plan phase P8), in document order, for the extension's
 * content script. Reads only what the page already contains: the LaTeX that MathJax, KaTeX and
 * Wikipedia keep beside their rendering, and MathML. Nothing is guessed or recognised.
 */

export interface PageEquation {
  /** The rendered element on the page, for highlighting and scrolling. */
  element: Element;
  /** LaTeX or a MathML string, as the equation module accepts it. */
  source: string;
  format: 'latex' | 'mathml';
}

const SELECTOR = [
  'math',
  '.katex',
  'mjx-container',
  '.MathJax',
  '.MathJax_Display',
  'script[type^="math/tex"]',
  'script[type^="math/mml"]',
  'img.mwe-math-fallback-image-inline',
  'img.mwe-math-fallback-image-display',
  'img.tex',
  'img.latex',
  '[data-latex]',
].join(',');

/** Drop the wrappers that Wikipedia and others put around their LaTeX. */
export function cleanLatex(tex: string): string {
  let t = tex.trim();
  const ds = /^\{\\(displaystyle|textstyle)\s*(.*)\}$/s.exec(t);
  if (ds) t = ds[2].trim();
  t = t.replace(/^\\\(|\\\)$/g, '').replace(/^\\\[|\\\]$/g, '').replace(/^\$\$?|\$\$?$/g, '');
  return t.trim();
}

function texAnnotation(el: Element): string | null {
  const a = el.querySelector('annotation[encoding="application/x-tex"], annotation[encoding="TeX"]');
  const t = a?.textContent?.trim();
  return t ? t : null;
}

/** The source of one candidate element, or null if it holds no readable maths. */
export function readEquation(el: Element): Omit<PageEquation, 'element'> | null {
  const tag = el.tagName.toLowerCase();
  const latex = (t: string | null | undefined) => {
    const c = t ? cleanLatex(t) : '';
    return c ? { source: c, format: 'latex' as const } : null;
  };
  if (el.hasAttribute('data-latex')) return latex(el.getAttribute('data-latex'));
  if (tag === 'script') {
    const type = el.getAttribute('type') ?? '';
    const text = el.textContent ?? '';
    if (type.startsWith('math/mml')) return text.trim() ? { source: text.trim(), format: 'mathml' } : null;
    return latex(text);
  }
  if (tag === 'img') return latex(el.getAttribute('alt'));
  // KaTeX, MathJax 3 (assistive MathML), Wikipedia and plain MathML all end in a <math> element.
  const math = tag === 'math' ? el : el.querySelector('math');
  const tex = texAnnotation(el) ?? math?.getAttribute('alttext');
  if (tex) return latex(tex);
  if (math) {
    const clone = math.cloneNode(true) as Element;
    clone.querySelectorAll('annotation, annotation-xml').forEach((n) => n.remove());
    const html = clone.outerHTML;
    return math.textContent?.trim() ? { source: html, format: 'mathml' } : null;
  }
  // MathJax 2 keeps the TeX in a script element right after the rendered span.
  const next = el.nextElementSibling;
  if (next?.tagName.toLowerCase() === 'script' && (next.getAttribute('type') ?? '').startsWith('math/tex')) {
    return latex(next.textContent);
  }
  return null;
}

function isHidden(el: Element): boolean {
  // Hidden copies (screen-reader MathML, fallback images) are read through their visible owner.
  return !!el.closest('[hidden], .mwe-math-mathml-a11y, mjx-assistive-mml, .katex-mathml, .MJX_Assistive_MathML');
}

/** Every equation on the page, outermost element first, each once. */
export function findEquations(root: ParentNode = document): PageEquation[] {
  const out: PageEquation[] = [];
  const taken = new Set<Element>();
  for (const el of Array.from(root.querySelectorAll(SELECTOR))) {
    if (taken.has(el)) continue;
    // Inside an element already read (e.g. the <math> inside .katex): skip.
    let p = el.parentElement;
    let inside = false;
    while (p) {
      if (taken.has(p)) {
        inside = true;
        break;
      }
      p = p.parentElement;
    }
    if (inside) continue;
    const tag = el.tagName.toLowerCase();
    // Wikipedia: the visible element is the image; its MathML twin is hidden.
    if (tag !== 'script' && isHidden(el)) {
      const owner = el.closest('.mwe-math-element');
      if (!owner) continue;
      if (taken.has(owner)) continue;
      const eq = readEquation(owner);
      if (eq) {
        taken.add(owner);
        out.push({ element: owner.querySelector('img') ?? owner, ...eq });
      }
      continue;
    }
    const eq = readEquation(el);
    if (!eq) continue;
    taken.add(el);
    // MathJax 2: the script is the source, the rendered span before it is what to highlight.
    const shown = tag === 'script' ? (el.previousElementSibling ?? el.parentElement ?? el) : el;
    if (tag === 'script' && shown !== el) taken.add(shown);
    if (out.some((o) => o.element === shown)) continue;
    out.push({ element: shown, ...eq });
  }
  return out;
}

/** The equation that holds `node`, if any. */
export function equationContaining(list: PageEquation[], node: Node | null): number {
  if (!node) return -1;
  const el = node instanceof Element ? node : node.parentElement;
  if (!el) return -1;
  return list.findIndex((e) => e.element === el || e.element.contains(el));
}
