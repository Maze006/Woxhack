/**
 * Read SRE's enriched MathML (data-semantic-* attributes) back into a small semantic tree.
 * SRE adds an element for every semantic node (inserting mrows where needed), so the
 * `data-semantic-children` / `data-semantic-content` id lists give us the full tree.
 */

export interface SemNode {
  id: string;
  /** SRE semantic type: "fraction", "infixop", "identifier", … */
  type: string;
  /** SRE semantic role: "division", "addition", "latinletter", … */
  role: string;
  /** Text of the element (for leaves: the symbol itself). */
  text: string;
  /** MathML tag name, e.g. "mfrac". */
  tag: string;
  /** mathvariant / font, e.g. "bold". */
  font: string;
  /** SRE's position prefix ("Numerator", "Exponent", "Index", …), when it computed one. */
  prefix: string;
  children: SemNode[];
  /** Operators and fences that belong to this node (the "+" of a sum, the "(" ")" of a fence). */
  content: SemNode[];
  parent: SemNode | null;
}

const A = 'data-semantic-';

function allElements(root: Element): Element[] {
  return [root, ...Array.from(root.getElementsByTagName('*'))];
}

/** Map semantic id → element for one enriched MathML tree. */
export function elementsById(root: Element): Map<string, Element> {
  const m = new Map<string, Element>();
  for (const el of allElements(root)) {
    const id = el.getAttribute(`${A}id`);
    if (id !== null && !m.has(id)) m.set(id, el);
  }
  return m;
}

/** Map semantic id → `data-semantic-speech` (also Braille, when enriched in Braille modality). */
export function speechById(root: Element): Map<string, string> {
  const m = new Map<string, string>();
  for (const el of allElements(root)) {
    const id = el.getAttribute(`${A}id`);
    const sp = el.getAttribute(`${A}speech`);
    if (id !== null && sp !== null && !m.has(id)) m.set(id, sp);
  }
  return m;
}

function idList(v: string | null): string[] {
  return v ? v.split(',').map((s) => s.trim()).filter(Boolean) : [];
}

/** Build the semantic tree. Throws if the enriched MathML has no semantic root. */
export function buildSemTree(root: Element): SemNode {
  const byId = elementsById(root);
  let top: Element | undefined;
  for (const el of allElements(root)) {
    if (el.getAttribute(`${A}id`) !== null && el.getAttribute(`${A}parent`) === null) {
      top = el;
      break;
    }
  }
  if (!top) throw new Error('No semantic structure was found in this expression.');
  const seen = new Set<string>();
  const make = (el: Element, parent: SemNode | null): SemNode => {
    const id = el.getAttribute(`${A}id`) ?? '';
    seen.add(id);
    const n: SemNode = {
      id,
      type: el.getAttribute(`${A}type`) ?? 'unknown',
      role: el.getAttribute(`${A}role`) ?? 'unknown',
      text: (el.textContent ?? '').replace(/[⁡-⁤]/g, '').trim(),
      tag: el.localName || el.nodeName,
      font: el.getAttribute(`${A}font`) ?? el.getAttribute('mathvariant') ?? '',
      prefix: el.getAttribute(`${A}prefix`) ?? '',
      children: [],
      content: [],
      parent,
    };
    for (const cid of idList(el.getAttribute(`${A}children`))) {
      const ce = byId.get(cid);
      if (ce && !seen.has(cid)) n.children.push(make(ce, n));
    }
    for (const cid of idList(el.getAttribute(`${A}content`))) {
      const ce = byId.get(cid);
      if (ce && !seen.has(cid)) {
        seen.add(cid);
        n.content.push({
          id: cid,
          type: ce.getAttribute(`${A}type`) ?? 'unknown',
          role: ce.getAttribute(`${A}role`) ?? 'unknown',
          text: (ce.textContent ?? '').replace(/[⁡-⁤]/g, '').trim(),
          tag: ce.localName || ce.nodeName,
          font: '',
          prefix: '',
          children: [],
          content: [],
          parent: n,
        });
      }
    }
    return n;
  };
  return make(top, null);
}

/** Pre-order walk of the semantic tree (children only, not content operators). */
export function walkSem(n: SemNode, visit: (n: SemNode) => void): void {
  visit(n);
  for (const c of n.children) walkSem(c, visit);
}

/** Children that carry meaning (drops SRE's "empty" placeholders). */
export function realChildren(n: SemNode): SemNode[] {
  return n.children.filter((c) => c.type !== 'empty');
}

/** Text of the operators of a node, e.g. ["±"] or ["∇", "×"]. */
export function operatorTexts(n: SemNode): string[] {
  return n.content.filter((c) => c.type === 'operator' || c.type === 'relation' || c.type === 'largeop' || c.type === 'identifier').map((c) => c.text);
}

/**
 * SRE reads "G m" as the function G applied to m. Without brackets around the second part it is
 * a product: people write f(x), not f x.
 */
export function isMisreadProduct(n: SemNode): boolean {
  const ch = realChildren(n);
  const named = (x: SemNode): boolean => x.role === 'simple function' || (x.type === 'subscript' && !!x.children[0] && named(x.children[0]));
  return n.type === 'appl' && ch.length === 2 && named(ch[0]) && ch[1].type !== 'fenced';
}

// ---------------------------------------------------------------------------
// Variables
// ---------------------------------------------------------------------------

const LETTER_ROLES = new Set(['latinletter', 'greekletter', 'otherletter', 'simple function', 'unknown']);
const ARROW_ACCENTS = /^(?:→|⃗|⇀|⟶|←)$/;

const VARIANTS: Record<string, string> = {
  'ϵ': 'ε', // lunate epsilon → epsilon
  'ϕ': 'φ', // phi symbol → phi
  'ϑ': 'θ', // theta symbol → theta
  'ϰ': 'κ',
  'ϖ': 'π',
  'ϱ': 'ρ',
  'ς': 'σ',
  'ℎ': 'h', // Planck constant h (italic h)
};

/** Normalise a symbol so ordinary variants compare equal (bold/italic letters, ϵ/ε, …). */
export function normSymbol(s: string): string {
  const nfkc = s.normalize('NFKC');
  let out = '';
  for (const ch of nfkc) out += VARIANTS[ch] ?? ch;
  return out.replace(/\s+/g, '');
}

function isPlainIdentifier(n: SemNode): boolean {
  return n.type === 'identifier' && LETTER_ROLES.has(n.role) && n.text.length > 0;
}

function isSimpleScript(n: SemNode): boolean {
  if (n.type === 'number' || n.type === 'identifier' || n.type === 'text') return true;
  if ((n.type === 'punctuated' || (n.type === 'infixop' && n.role === 'implicit')) && n.children.length <= 4) {
    return n.children.every((c) => c.type === 'number' || c.type === 'identifier' || c.type === 'text' || c.type === 'punctuation');
  }
  return false;
}

/**
 * If this semantic node names one variable (x, σ, ε₀, F_net, bold E, x̄, …), return its key;
 * otherwise null. Keys ignore font and vector arrows, so E, 𝐄 and E⃗ are the same variable.
 */
export function variableKey(n: SemNode): string | null {
  if (isPlainIdentifier(n)) {
    // Multi-letter upright words (sin, log, max) are functions/words, not variables.
    if (n.role === 'unknown' && n.text.length > 1) return null;
    return normSymbol(n.text);
  }
  const ch = realChildren(n);
  if (n.type === 'subscript' && ch.length === 2 && isPlainIdentifier(ch[0]) && isSimpleScript(ch[1])) {
    return `${normSymbol(ch[0].text)}_${normSymbol(ch[1].text)}`;
  }
  if ((n.type === 'overscore' || n.type === 'underscore') && ch.length === 2) {
    const base = variableKey(ch[0]);
    const acc = ch[1];
    if (base && (acc.role === 'overaccent' || acc.role === 'underaccent' || acc.type === 'operator' || acc.type === 'relation')) {
      if (ARROW_ACCENTS.test(acc.text)) return base;
      return `${base}${normSymbol(acc.text)}`;
    }
  }
  return null;
}
