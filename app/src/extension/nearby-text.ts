/**
 * The words around an equation on a web page, where its letters are usually defined ("where m is
 * the mass"). Only visible text is read: never form fields, editors, scripts or hidden copies.
 */
const MAX = 1500;
const BLOCK = 'p, li, dd, dt, td, th, figcaption, blockquote';
const STOP = 'article, section, main, body, nav, aside, header, footer, [role="main"]';
const SKIP =
  'script, style, noscript, template, textarea, input, select, option, button, svg, canvas, iframe, [hidden], [contenteditable=""], [contenteditable="true"], [role="textbox"], [role="combobox"]';
const MATHS = 'math, .katex, mjx-container, .mwe-math-element, .MathJax, .MathJax_Display, img.mwe-math-fallback-image-inline, img.mwe-math-fallback-image-display, img.tex, img.latex';

/** MathML as one line: m_1, x^2. Annotations (the LaTeX copy) are left out. */
function mathText(n: Node): string {
  if (n.nodeType === Node.TEXT_NODE) return n.textContent?.trim() ?? '';
  if (!(n instanceof Element)) return '';
  const tag = n.tagName.toLowerCase();
  if (tag === 'annotation' || tag === 'annotation-xml') return '';
  const kids = Array.from(n.childNodes, mathText).filter(Boolean);
  if (tag === 'msub') return kids.join('_');
  if (tag === 'msup') return kids.join('^');
  if (tag === 'msubsup') return `${kids[0] ?? ''}_${kids[1] ?? ''}^${kids[2] ?? ''}`;
  if (tag === 'mfrac') return kids.join('/');
  return kids.join('');
}

function latexText(tex: string): string {
  return tex
    .replace(/\\(?:displaystyle|textstyle)\b/g, '')
    .replace(/\\(?:mathrm|mathbf|mathit|text|operatorname)\b/g, '')
    .replace(/\\([a-zA-Z]+)/g, '$1')
    .replace(/[{}$\\\s]/g, '');
}

function equationText(el: Element): string {
  const math = el.tagName.toLowerCase() === 'math' ? el : el.querySelector('math');
  if (math) return mathText(math);
  const alt = el.getAttribute('alt') ?? el.querySelector('img[alt]')?.getAttribute('alt');
  return alt ? latexText(alt) : (el.textContent ?? '').trim();
}

/** Readable text of a node. The explored equation itself becomes a pause. */
function read(n: Node, eq: Element): string {
  if (n === eq) return ' ; ';
  if (n.nodeType === Node.TEXT_NODE) return n.textContent ?? '';
  if (!(n instanceof Element) || n.matches(SKIP)) return '';
  if (n.matches(MATHS)) return n.contains(eq) ? ' ; ' : ` ${equationText(n)} `;
  if (n.tagName === 'BR') return '\n';
  if (n.getAttribute('aria-hidden') === 'true') return '';
  const text = Array.from(n.childNodes, (c) => read(c, eq)).join('');
  return n.matches(`${BLOCK}, div, ul, ol, dl, table, tr`) ? `\n${text}\n` : text;
}

const tidy = (s: string) =>
  s
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n[\s]*/g, '\n')
    .replace(/ +([,;:.)])/g, '$1')
    .trim();

/** Nothing but the equation, perhaps with its number: "(3)", "(A)", "(2.1a)". */
function isOnlyEquation(p: Element, eq: Element): boolean {
  const rest = read(p, eq).replace(/[;\s]/g, '');
  return !/\p{L}/u.test(rest) || /^\(?[A-Za-z]?[\d.]{0,5}[A-Za-z]?\)?$/.test(rest);
}

/** The node to start from: the paragraph around an inline equation, or a displayed one's wrapper. */
function blockOf(eq: Element): Element {
  let el = eq;
  // A displayed equation sits in wrappers that hold nothing else, apart from a number like (3).
  for (let p = el.parentElement; p && !p.matches(STOP) && isOnlyEquation(p, eq); p = p.parentElement) el = p;
  const block = el.closest(BLOCK);
  return block && !el.contains(block) && !block.querySelector(STOP) ? block : el;
}

/** Text of up to `count` sibling blocks on one side; loose text between them comes along. */
function beside(block: Element, side: 'nextSibling' | 'previousSibling', count: number, eq: Element): string[] {
  const out: string[] = [];
  let blocks = 0;
  for (let n = block[side]; n && blocks < count; n = n[side]) {
    if (n instanceof Element && n.matches('h1, h2, h3, h4, h5, h6, hr')) break;
    const t = tidy(read(n, eq));
    if (!t) continue;
    out.push(t);
    if (n instanceof Element) blocks++;
  }
  return out;
}

/** Text around a page equation, what follows it first: that is where "where …" normally is. */
export function nearbyText(eq: Element): string {
  const block = blockOf(eq);
  const parts = [...beside(block, 'nextSibling', 2, eq), tidy(read(block, eq)), ...beside(block, 'previousSibling', 1, eq)];
  return parts
    .filter((p) => /\p{L}/u.test(p))
    .join('\n')
    .slice(0, MAX);
}
