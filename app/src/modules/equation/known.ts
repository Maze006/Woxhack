/**
 * Known-equation matching.
 *
 * Two normal forms, tried in order:
 *  1. `normalizeLatex` — a cheap textual form: no whitespace or spacing commands, no
 *     \left/\right/\bigl sizes, \dfrac/\tfrac → \frac, {x} → x for single tokens, \mathrm{d} → d,
 *     \varepsilon → \epsilon, …
 *  2. `canonicalKey` — built from SRE's semantic tree, so it also ignores operand order in sums
 *     and products, which side of "=" is which, a − b versus −b + a, and grouping parentheses.
 *     It works for MathML input too.
 */
import { KNOWN_EQUATIONS, type KnownEquation, type KnownPart } from './known-equations';
import { isMisreadProduct, normSymbol, realChildren, variableKey, type SemNode } from './semantic';

// ---------------------------------------------------------------------------
// 1. Textual normal form
// ---------------------------------------------------------------------------

const DROP_COMMANDS = new Set([
  'left', 'right', 'bigl', 'bigr', 'Bigl', 'Bigr', 'biggl', 'biggr', 'Biggl', 'Biggr', 'big', 'Big', 'bigg', 'Bigg',
  'displaystyle', 'textstyle', 'scriptstyle', 'quad', 'qquad', 'nonumber', 'notag', 'middle',
]);
const RENAME: Record<string, string> = {
  dfrac: 'frac', tfrac: 'frac', cfrac: 'frac', varepsilon: 'epsilon', varphi: 'phi', vartheta: 'theta',
  varrho: 'rho', varsigma: 'sigma', varpi: 'pi', vert: '|', lvert: '|', rvert: '|', mid: '|', ge: 'geq', le: 'leq',
  ne: 'neq', to: 'rightarrow', gets: 'leftarrow', dots: 'ldots', lbrace: '{', rbrace: '}',
};

function tokenize(s: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === '\\') {
      const m = /^\\([a-zA-Z]+|.)/.exec(s.slice(i));
      if (m) {
        out.push(m[0]);
        i += m[0].length;
        continue;
      }
    }
    if (ch === '%') {
      // comment to end of line
      while (i < s.length && s[i] !== '\n') i++;
      continue;
    }
    out.push(ch);
    i++;
  }
  return out;
}

/** Textual normal form of a LaTeX string (see file comment). */
export function normalizeLatex(latex: string): string {
  let toks = tokenize(latex.trim());
  // Drop whitespace, spacing and sizing commands; rename synonyms.
  const t2: string[] = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (/^\s$/.test(t) || t === '~') continue;
    if (t === '\\,' || t === '\\;' || t === '\\:' || t === '\\!' || t === '\\ ' || t === '\\>') continue;
    if (t.startsWith('\\') && /^[a-zA-Z]+$/.test(t.slice(1))) {
      const name = t.slice(1);
      if (DROP_COMMANDS.has(name)) continue;
      const r = RENAME[name];
      if (r !== undefined) {
        t2.push(/^[a-zA-Z]+$/.test(r) ? `\\${r}` : r);
        continue;
      }
      // \mathrm{d} / \text{d} / \operatorname{x} → plain content
      if ((name === 'mathrm' || name === 'text' || name === 'mathit' || name === 'operatorname') && toks[i + 1] === '{') {
        let depth = 0;
        let j = i + 1;
        const inner: string[] = [];
        for (; j < toks.length; j++) {
          if (toks[j] === '{') depth++;
          else if (toks[j] === '}') depth--;
          if (depth === 0) break;
          if (!(toks[j] === '{' && depth === 1)) inner.push(toks[j]);
        }
        t2.push(...inner.filter((x) => !/^\s$/.test(x)));
        i = j;
        continue;
      }
    }
    t2.push(t);
  }
  toks = t2;
  // {x} → x when the group holds a single token (repeat until stable).
  for (let changed = true; changed; ) {
    changed = false;
    const t3: string[] = [];
    for (let i = 0; i < toks.length; i++) {
      if (toks[i] === '{' && toks[i + 2] === '}' && toks[i + 1] !== '{' && toks[i + 1] !== '}' && toks[i - 1] !== '\\begin' && toks[i - 1] !== '\\end') {
        t3.push(toks[i + 1]);
        i += 2;
        changed = true;
      } else t3.push(toks[i]);
    }
    toks = t3;
  }
  // Join: keep a space after a control word only when a letter follows.
  let out = '';
  for (let i = 0; i < toks.length; i++) {
    out += toks[i];
    if (/^\\[a-zA-Z]+$/.test(toks[i]) && /^[a-zA-Z]/.test(toks[i + 1] ?? '')) out += ' ';
  }
  return out;
}

// ---------------------------------------------------------------------------
// 2. Semantic canonical key
// ---------------------------------------------------------------------------

function normOp(s: string): string {
  const t = normSymbol(s);
  if (t === '-' || t === '−' || t === '–') return '-';
  if (t === '' || t === '⋅' || t === '·' || t === '∙' || t === '∗' || t === '*') return '·';
  if (t === '∣' || t === '|') return '|';
  if (t === '≤' || t === '⩽') return '≤';
  if (t === '≥' || t === '⩾') return '≥';
  return t;
}

const COMMUTATIVE_MUL = new Set(['·']);

interface Signed {
  key: string;
  neg: boolean;
}

function addTerms(n: SemNode, neg: boolean, out: Signed[]): void {
  const ch = realChildren(n);
  if (n.type === 'infixop' && (n.role === 'addition' || n.role === 'subtraction')) {
    const ops = n.content.map((c) => normOp(c.text));
    if (ops.length > 0 && ops.every((o) => o === '+' || o === '-')) {
      ch.forEach((c, i) => {
        const op = i === 0 ? '+' : (ops.length === 1 ? ops[0] : ops[i - 1]);
        addTerms(c, op === '-' ? !neg : neg, out);
      });
      return;
    }
  }
  if (n.type === 'prefixop' && n.role === 'negative' && ch.length === 1) {
    addTerms(ch[0], !neg, out);
    return;
  }
  if (n.type === 'fenced' && ch.length === 1 && isGrouping(n)) {
    addTerms(ch[0], neg, out);
    return;
  }
  out.push({ key: canonicalKey(n), neg });
}

/**
 * Factors above and below the line, so a·(b/c), (a·b)/c and (1/c)·a·b compare equal.
 * Everything that is not a product or fraction goes above as one factor.
 */
function ratio(n: SemNode, above: string[], below: string[]): void {
  const ch = realChildren(n);
  if (!variableKey(n)) {
    if (n.type === 'fraction' && ch.length === 2) {
      ratio(ch[0], above, below);
      ratio(ch[1], below, above);
      return;
    }
    if (n.type === 'fenced' && ch.length === 1 && isGrouping(n)) return ratio(ch[0], above, below);
    if (isMisreadProduct(n)) {
      for (const c of ch) ratio(c, above, below);
      return;
    }
    if (n.type === 'infixop' && (n.role === 'implicit' || n.role === 'multiplication') && n.content.every((c) => COMMUTATIVE_MUL.has(normOp(c.text)))) {
      for (const c of ch) ratio(c, above, below);
      return;
    }
  }
  above.push(canonicalKey(n));
}

function productKey(n: SemNode): string {
  const above: string[] = [];
  const below: string[] = [];
  ratio(n, above, below);
  const mul = (f: string[]) => {
    const g = f.filter((k) => k !== 'n:1').sort();
    return g.length === 0 ? 'n:1' : g.length === 1 ? g[0] : `mul(${g.join(',')})`;
  };
  return below.length === 0 ? mul(above) : `frac(${mul(above)},${mul(below)})`;
}

function isGrouping(n: SemNode): boolean {
  const fences = n.content.map((c) => c.text).join('');
  return fences === '()' || fences === '[]' || fences === '';
}

/** A string that is the same for semantically identical expressions (see file comment). */
export function canonicalKey(n: SemNode): string {
  const v = variableKey(n);
  if (v) return `v:${v}`;
  const ch = realChildren(n);
  if (isMisreadProduct(n)) return productKey(n);
  const keys = () => ch.map(canonicalKey);
  const ops = () => n.content.map((c) => normOp(c.text)).join('');
  switch (n.type) {
    case 'number':
      return `n:${normSymbol(n.text)}`;
    case 'identifier':
      return `i:${normSymbol(n.text)}`;
    case 'text':
      return `t:${n.text.trim().toLowerCase()}`;
    case 'function':
    case 'operator':
    case 'relation':
    case 'largeop':
    case 'punctuation':
    case 'fence':
      return `o:${normOp(n.text)}`;
    case 'empty':
      return '';
    case 'fraction':
      return ch.length === 2 ? productKey(n) : `fraction(${keys().join(',')})`;
    case 'fenced':
      if (ch.length === 1 && isGrouping(n)) return canonicalKey(ch[0]);
      return `fenced[${ops()}](${keys().join(',')})`;
    case 'infixop': {
      const o = n.content.map((c) => normOp(c.text));
      if ((n.role === 'addition' || n.role === 'subtraction') && o.length > 0 && o.every((x) => x === '+' || x === '-')) {
        const terms: Signed[] = [];
        ch.forEach((c, i) => {
          const op = i === 0 ? '+' : o.length === 1 ? o[0] : o[i - 1];
          addTerms(c, op === '-', terms);
        });
        return `sum(${terms.map((t) => (t.neg ? `neg(${t.key})` : t.key)).sort().join(',')})`;
      }
      if ((n.role === 'implicit' || n.role === 'multiplication') && o.every((x) => COMMUTATIVE_MUL.has(x))) {
        return productKey(n);
      }
      return `op[${ops()}](${keys().join(',')})`;
    }
    case 'prefixop':
      if (n.role === 'negative' && ch.length === 1) {
        const inner = canonicalKey(ch[0]);
        return inner.startsWith('neg(') ? inner.slice(4, -1) : `neg(${inner})`;
      }
      return `pre[${ops()}](${keys().join(',')})`;
    case 'relseq':
    case 'multirel': {
      const o = n.content.map((c) => normOp(c.text));
      let k = keys();
      if (k.length === 2 && o.length === 1) {
        let op = o[0];
        if (op === '>' || op === '≥') {
          k = [k[1], k[0]];
          op = op === '>' ? '<' : '≤';
        }
        if (op === '=' || op === '≠' || op === '≈' || op === '≡') k = [...k].sort();
        return `rel[${op}](${k.join(',')})`;
      }
      return `rel[${o.join('')}](${k.join(',')})`;
    }
    default:
      return `${n.type}[${ops()}](${keys().join(',')})`;
  }
}

// ---------------------------------------------------------------------------
// Library
// ---------------------------------------------------------------------------

export interface LibraryEntry {
  entry: KnownEquation;
  latexForms: Set<string>;
  keys: Set<string>;
  parts: Array<{ key: string; part: KnownPart }>;
  /** Variable meanings, keyed by normalised symbol. */
  variables: Map<string, string>;
}

/** Converts pattern LaTeX into a semantic tree (provided by the pipeline, which owns MathJax/SRE). */
export type SemanticParser = (latexList: string[]) => Promise<Array<SemNode | null>>;

let libraryPromise: Promise<LibraryEntry[]> | null = null;

export function loadLibrary(parse: SemanticParser): Promise<LibraryEntry[]> {
  libraryPromise ??= (async () => {
    const all: string[] = [];
    for (const e of KNOWN_EQUATIONS) {
      all.push(...e.patterns);
      for (const p of e.parts ?? []) all.push(p.latex);
    }
    const trees = await parse(all);
    let i = 0;
    return KNOWN_EQUATIONS.map((entry) => {
      const keys = new Set<string>();
      for (let k = 0; k < entry.patterns.length; k++) {
        const t = trees[i++];
        if (t) keys.add(canonicalKey(t));
      }
      const parts: LibraryEntry['parts'] = [];
      for (const part of entry.parts ?? []) {
        const t = trees[i++];
        if (t) parts.push({ key: canonicalKey(t), part });
      }
      const variables = new Map<string, string>();
      for (const [k, v] of Object.entries(entry.variables)) {
        const [base, sub] = k.split('_');
        variables.set(sub === undefined ? normSymbol(base) : `${normSymbol(base)}_${normSymbol(sub)}`, v);
      }
      return { entry, latexForms: new Set(entry.patterns.map(normalizeLatex)), keys, parts, variables };
    });
  })();
  return libraryPromise;
}

/** Find a known equation by LaTeX (textual form) or by semantic key. */
export function findKnown(lib: LibraryEntry[], latex: string | undefined, key: string): LibraryEntry | undefined {
  if (latex !== undefined) {
    const norm = normalizeLatex(latex);
    const hit = lib.find((l) => l.latexForms.has(norm));
    if (hit) return hit;
  }
  return lib.find((l) => l.keys.has(key));
}
