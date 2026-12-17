/**
 * Turn SRE's semantic tree (plus its per-node speech and Braille) into NavNodes.
 * Labels come from structure ("Numerator", "Exponent", "Argument of sine"), not SRE type names.
 * Trivial wrappers (parentheses, a lone minus sign, table cells) are merged into their content,
 * and a variable (x, σ, ε₀, bold E) is always a leaf.
 */
import { node, type NavNode, type NavLink } from '../../core/navnode';
import { listJoin, plural } from '../../core/format';
import { isMisreadProduct, operatorTexts, realChildren, variableKey, walkSem, type SemNode } from './semantic';
import type { KnownPart } from './known-equations';

export type MathStyle = 'clearspeak' | 'mathspeak';

export interface KnownInfo {
  name: string;
  meaning: string;
  variables: Map<string, string>;
  /** Named parts by semantic id (e.g. the discriminant). */
  parts: Map<string, KnownPart>;
}

/** Everything known about one equation (one line of a derivation, or one equation in a list). */
export interface EqData {
  /** Prefix for NavNode ids, unique within the tree, e.g. "eq", "eq2", "eq-l3". */
  prefix: string;
  /** Prefix for element ids in the rendered SVG. */
  svgPrefix: string;
  latex?: string;
  mathml: string;
  sem: SemNode;
  normal: Map<string, string>;
  verbose: Map<string, string>;
  braille: Map<string, string>;
  svg: string;
  known?: KnownInfo;
}

// ---------------------------------------------------------------------------
// Speech helpers
// ---------------------------------------------------------------------------

/** Make SRE output safe and natural: trim, drop SRE's stray "the 1" articles, no markup characters. */
export function cleanSpeech(s: string): string {
  return s
    .replace(/[{}\\]/g, ' ')
    .replace(/<(?=[a-zA-Z/])/g, ' less than ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^the (?=(\d+|[A-Za-z])(\s|$))/, '')
    // "normal" is SRE naming an upright font; nobody says "normal infinity".
    .replace(/\bnormal (?=(infinity|[A-Za-z])\b)/g, '')
    // SRE takes an element or letter before an index for a function: "H of sub 2".
    .replace(/ of sub /g, ' sub ')
    .replace(/\b([A-Z][a-z]? sub \d+) of (?=[A-Z]\b)/g, '$1 ')
    .replace(/\b(?:the )?(?:lim|limit) (?:over|as) (\w+) (?:right arrow|approaches) /g, 'the limit as $1 approaches ');
}

/** Functions whose "|" means "given", not "divides". */
const PROBABILITY = /^(P|Pr|p|E|Var|H|q|f)$/;

function cap(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

function article(s: string): string {
  if (/^(a|an|the) /.test(s) || /^\d/.test(s)) return s;
  return /^[aeiou]/i.test(s) ? `an ${s}` : `a ${s}`;
}

function words(s: string): number {
  return s.split(/\s+/).filter(Boolean).length;
}

class Ctx {
  readonly d: EqData;
  /** semantic id → NavNode id, for nodes that got their own NavNode. */
  readonly semToNav = new Map<string, string>();
  /** Letters with an arrow on top, as SRE says them: "a right arrow" is "vector a". */
  private readonly vectors: RegExp | null;
  /** Products that SRE says as "G of m". */
  private readonly products: Array<[SemNode, SemNode]> = [];
  constructor(d: EqData) {
    this.d = d;
    const bases = new Set<string>();
    walkSem(d.sem, (n) => {
      if (isMisreadProduct(n)) this.products.push(realChildren(n) as [SemNode, SemNode]);
      const [base, mark] = realChildren(n);
      if (n.type === 'overscore' && mark && /^[→⃗⇀⟶]$/.test(mark.text)) bases.add(cleanSpeech(d.normal.get(base.id) ?? ''));
    });
    const names = [...bases].filter((b) => /^[\w ]+$/.test(b));
    this.vectors = names.length > 0 ? new RegExp(`\\b(${names.join('|')}) right arrow\\b`, 'g') : null;
  }
  normal(n: SemNode): string {
    return this.correct(n, this.d.normal) || cleanSpeech(n.text) || 'expression';
  }
  verbose(n: SemNode): string {
    return this.correct(n, this.d.verbose) || this.normal(n);
  }
  /** Vector names, and "P of A divides B" → "P of A given B", in the function itself and in everything inside it. */
  private correct(n: SemNode, speech: Map<string, string>): string {
    let s = cleanSpeech(speech.get(n.id) ?? '');
    for (const [f, x] of this.products) {
      const [a, b] = [f, x].map((p) => cleanSpeech(speech.get(p.id) ?? ''));
      // SRE drops a leading "the" here and there, so compare from the first real word.
      const start = b.replace(/^the /, '').split(' ').slice(0, 3).join(' ');
      if (a && start) s = s.replace(`${a} of the ${start}`, `${a} times the ${start}`).replace(`${a} of ${start}`, `${a} times ${start}`);
    }
    if (this.vectors) s = s.replace(this.vectors, 'vector $1');
    if (!s.includes(' divides ')) return s;
    for (let p = n.parent; p; p = p.parent) {
      const f = p.type === 'appl' ? p.children[0]?.text : undefined;
      if (f && PROBABILITY.test(f)) return s.replace(/ divides /g, ' given ');
    }
    return s.replace(/(?:^|\s)(?:P|Pr|p|E|Var|H|q|f) of (?:(?!close).)*? divides /g, (m) => m.replace(/ divides $/, ' given '));
  }
  braille(n: SemNode): string | undefined {
    const b = this.d.braille.get(n.id);
    return b && b.trim() ? b.trim() : undefined;
  }
  hl(n: SemNode): string {
    return `${this.d.svgPrefix}-${n.id}`;
  }
  navId(n: SemNode): string {
    return `${this.d.prefix}-s${n.id}`;
  }
}

// ---------------------------------------------------------------------------
// Structure: merging, children, positions
// ---------------------------------------------------------------------------

const MERGE_TYPES = new Set(['fenced', 'prefixop', 'postfixop', 'enclose', 'cell', 'line', 'row']);

/** Follow single-child wrappers down to the node whose parts we show. */
function unwrap(n: SemNode): SemNode {
  let cur = n;
  for (;;) {
    if (variableKey(cur)) return cur;
    const ch = realChildren(cur);
    if (ch.length === 1 && MERGE_TYPES.has(cur.type)) cur = ch[0];
    else return cur;
  }
}

const INTEGRAL_NAMES: Record<string, string> = {
  '∫': 'integral', '∬': 'double integral', '∭': 'triple integral', '∮': 'contour integral',
  '∯': 'surface integral', '∰': 'volume integral', '∑': 'sum', '∏': 'product', '⋃': 'union',
  '⋂': 'intersection', '⨁': 'direct sum', '∐': 'coproduct',
};

function findLargeOp(n: SemNode): SemNode | undefined {
  if (n.type === 'largeop') return n;
  for (const c of n.children) {
    const f = findLargeOp(c);
    if (f) return f;
  }
  return undefined;
}

function isLimits(n: SemNode): boolean {
  return n.type === 'limboth' || n.type === 'limlower' || n.type === 'limupper';
}

interface Part {
  sem: SemNode;
  label: string;
}

/** Limits of an integral / big operator / limit, without the operator symbol itself. */
function limitParts(lim: SemNode, ctx: Ctx, forIntegral: boolean): Part[] {
  const ch = realChildren(lim).filter((c) => c.type !== 'largeop' && c.type !== 'function');
  if (lim.type === 'limboth' && ch.length === 2) return [{ sem: ch[0], label: 'Lower limit' }, { sem: ch[1], label: 'Upper limit' }];
  if (lim.type === 'limlower' && ch.length === 1) {
    const approach = approachLabel(ch[0], ctx);
    if (approach) return [{ sem: ch[0], label: approach }];
    return [{ sem: ch[0], label: forIntegral ? 'Region' : 'Lower limit' }];
  }
  if (lim.type === 'limupper' && ch.length === 1) return [{ sem: ch[0], label: 'Upper limit' }];
  return ch.map((c, i) => ({ sem: c, label: `Limit ${i + 1}` }));
}

/** "As x approaches 0" for the x → 0 under a limit. */
function approachLabel(n: SemNode, ctx: Ctx): string | null {
  if (n.type !== 'relseq' || !operatorTexts(n).some((o) => /[→⟶↦]/.test(o))) return null;
  const ch = realChildren(n);
  if (ch.length !== 2) return null;
  const label = `As ${ctx.normal(ch[0])} approaches ${ctx.normal(ch[1])}`;
  return words(label) <= 6 ? label : 'Approach';
}

function fnName(n: SemNode, ctx: Ctx): string {
  return ctx.normal(n);
}

/** The parts of a node, each with a label for its position. */
function parts(n: SemNode, ctx: Ctx): Part[] {
  const u = unwrap(n);
  if (variableKey(u)) return [];
  const ch = realChildren(u);
  if (ch.length === 0) return [];
  const numbered = (word: string) => ch.map((c, i) => ({ sem: c, label: `${word} ${i + 1}` }));
  switch (u.type) {
    case 'relseq':
    case 'multirel':
      return ch.length === 2 ? [{ sem: ch[0], label: 'Left side' }, { sem: ch[1], label: 'Right side' }] : ch.map((c, i) => ({ sem: c, label: `Part ${i + 1} of ${ch.length}` }));
    case 'fraction':
      return [{ sem: ch[0], label: 'Numerator' }, { sem: ch[1], label: 'Denominator' }].filter((p) => p.sem);
    case 'sqrt':
      return isLeafSem(ch[0]) ? [] : [{ sem: ch[0], label: 'Under the root' }];
    case 'root': {
      const idx = ch.find((c) => c.prefix === 'Index') ?? ch[0];
      const rad = ch.find((c) => c !== idx) ?? ch[1];
      return [{ sem: idx, label: 'Index' }, { sem: rad, label: 'Under the root' }].filter((p) => p.sem);
    }
    case 'superscript':
      return [{ sem: ch[0], label: 'Base' }, { sem: ch[1], label: u.role === 'prime' ? 'Prime' : 'Exponent' }].filter((p) => p.sem);
    case 'subscript':
      return [{ sem: ch[0], label: 'Base' }, { sem: ch[1], label: 'Subscript' }].filter((p) => p.sem);
    case 'overscore':
      return [{ sem: ch[0], label: 'Base' }, { sem: ch[1], label: 'Over' }].filter((p) => p.sem);
    case 'underscore':
      return [{ sem: ch[0], label: 'Base' }, { sem: ch[1], label: 'Under' }].filter((p) => p.sem);
    case 'limboth':
    case 'limlower':
    case 'limupper':
      return limitParts(u, ctx, false);
    case 'integral': {
      const out: Part[] = [];
      ch.forEach((c, i) => {
        if (c.type === 'largeop') return;
        if (i === 0 && isLimits(c)) {
          const lp = limitParts(c, ctx, true);
          if (lp.length === 1) out.push(lp[0]);
          else out.push({ sem: c, label: 'Limits' });
        } else if (c.type === 'prefixop' && c.role === 'integral') out.push({ sem: c, label: 'Differential' });
        else out.push({ sem: c, label: 'Integrand' });
      });
      return out;
    }
    case 'bigop': {
      const op = findLargeOp(u);
      const body = op && op.text === '∑' ? 'Summand' : 'Body';
      const out: Part[] = [];
      ch.forEach((c, i) => {
        if (c.type === 'largeop') return;
        if (i === 0 && isLimits(c)) {
          const lp = limitParts(c, ctx, false);
          if (lp.length === 1) out.push({ sem: lp[0].sem, label: lp[0].label === 'Lower limit' ? 'Index' : lp[0].label });
          else out.push({ sem: c, label: 'Limits' });
        } else out.push({ sem: c, label: body });
      });
      return out;
    }
    case 'appl': {
      if (isMisreadProduct(u)) return numbered('Factor');
      const [f, arg] = ch;
      if (u.role === 'limit function' && f && isLimits(f)) {
        const lp = limitParts(f, ctx, false);
        return [...lp, ...(arg ? [{ sem: arg, label: 'Expression' }] : [])];
      }
      if (!arg) return numbered('Part');
      const name = fnName(f, ctx);
      const argLabel = words(name) <= 3 ? `Argument of ${name}` : 'Argument';
      return [{ sem: f, label: 'Function' }, { sem: arg, label: argLabel }];
    }
    case 'infixop':
      if (u.role === 'addition' || u.role === 'subtraction') return numbered('Term');
      if (u.role === 'implicit' || u.role === 'multiplication') return numbered('Factor');
      if (u.role === 'division' && ch.length === 2) return [{ sem: ch[0], label: 'Dividend' }, { sem: ch[1], label: 'Divisor' }];
      return numbered('Operand');
    case 'prefixop':
    case 'postfixop':
      return numbered('Operand');
    case 'punctuated':
      return ch.filter((c) => c.type !== 'punctuation').map((c, i) => ({ sem: c, label: `Item ${i + 1}` }));
    case 'matrix':
    case 'vector':
    case 'cases':
    case 'table':
    case 'multiline': {
      if (u.role === 'binomial' && ch.length === 2) return [{ sem: ch[0], label: 'Choose from' }, { sem: ch[1], label: 'How many are chosen' }];
      const word = u.type === 'vector' ? 'Entry' : u.type === 'cases' ? 'Case' : u.type === 'matrix' ? 'Row' : 'Line';
      return ch.map((c, i) => ({ sem: c, label: `${word} ${i + 1}` }));
    }
    case 'row': {
      const grand = u.parent?.type;
      if (grand === 'cases') return ch.map((c, i) => ({ sem: c, label: i === 0 ? 'Value' : i === 1 ? 'Condition' : `Column ${i + 1}` }));
      return ch.map((c, i) => ({ sem: c, label: `Column ${i + 1}` }));
    }
    default:
      return numbered('Part');
  }
}

function isLeafSem(n: SemNode): boolean {
  return variableKey(n) !== null || parts(n, DUMMY_CTX).length === 0;
}

// A context with no speech, only used to ask "does this have parts?".
const DUMMY_CTX = new Ctx({
  prefix: '', svgPrefix: '', mathml: '', svg: '', normal: new Map(), verbose: new Map(), braille: new Map(),
  sem: { id: '', type: 'empty', role: '', text: '', tag: '', font: '', prefix: '', children: [], content: [], parent: null },
});

// ---------------------------------------------------------------------------
// "What is it" descriptions and plain-language summaries
// ---------------------------------------------------------------------------

const FENCE_NAMES: Record<string, string> = {
  '()': 'expression in parentheses', '[]': 'expression in brackets', '{}': 'expression in braces',
  '||': 'absolute value', '‖‖': 'norm', '⟨⟩': 'angle brackets', '⌊⌋': 'floor', '⌈⌉': 'ceiling',
};

const RELATION_WORDS: Record<string, string> = {
  '=': 'equals', '<': 'is less than', '>': 'is greater than', '≤': 'is at most', '≥': 'is at least',
  '≠': 'is not equal to', '≈': 'is approximately', '∝': 'is proportional to', '≡': 'is identical to',
};

function relationWord(n: SemNode): string {
  const o = operatorTexts(n)[0] ?? '=';
  return RELATION_WORDS[o] ?? 'is related to';
}

function opName(n: SemNode, ctx: Ctx): string {
  const op = findLargeOp(n);
  if (!op) return 'operator';
  return INTEGRAL_NAMES[op.text] ?? ctx.normal(op);
}

function limitsPhrase(lim: SemNode | undefined, ctx: Ctx): string {
  if (!lim || !isLimits(lim)) return '';
  const ch = realChildren(lim).filter((c) => c.type !== 'largeop');
  if (lim.type === 'limboth' && ch.length === 2) return `, from ${ctx.normal(ch[0])} to ${ctx.normal(ch[1])}`;
  if (lim.type === 'limlower' && ch.length === 1) return ` over ${ctx.normal(ch[0])}`;
  if (lim.type === 'limupper' && ch.length === 1) return ` up to ${ctx.normal(ch[0])}`;
  return '';
}

/** Short phrase for "what it is": brief speech, and the label when there is no position. */
function what(n: SemNode, ctx: Ctx): string {
  if (n.type === 'cell' || n.type === 'line' || n.type === 'row' || n.type === 'enclose') {
    const u = unwrap(n);
    if (u !== n) return what(u, ctx);
  }
  const key = variableKey(n);
  if (key) {
    const base = realChildren(n)[0];
    if ((n.type === 'overscore' || n.type === 'underscore') && base && key === variableKey(base)) return `vector ${ctx.normal(base)}`;
    return n.role === 'simple function' ? `function ${ctx.normal(n)}` : `variable ${ctx.normal(n)}`;
  }
  const ch = realChildren(n);
  const ops = operatorTexts(n);
  if (isMisreadProduct(n)) return 'product of 2 factors';
  switch (n.type) {
    case 'number': return `number ${ctx.normal(n)}`;
    case 'identifier': return ctx.normal(n);
    case 'text': return `text ${ctx.normal(n)}`;
    case 'function': return `function ${ctx.normal(n)}`;
    case 'operator': case 'relation': case 'punctuation': case 'largeop': return `symbol ${ctx.normal(n)}`;
    case 'fraction': {
      const isDiff = ch.length === 2 && ch.every((c) => /^(d|∂)/.test(c.text));
      if (isDiff) return ch[0].text.startsWith('∂') ? 'partial derivative' : 'derivative';
      return 'fraction';
    }
    case 'sqrt': return 'square root';
    case 'root': {
      const idx = ch.find((c) => c.prefix === 'Index') ?? ch[0];
      if (idx?.text === '3') return 'cube root';
      return `root with index ${idx ? ctx.normal(idx) : ''}`.trim();
    }
    case 'superscript':
      if (n.role === 'prime') return 'derivative';
      if (ch[1]?.text === '2') return 'square';
      if (ch[1]?.text === '3') return 'cube';
      return 'power';
    case 'subscript': return 'subscripted expression';
    case 'infixop':
      if (ops.includes('±') || ops.includes('∓')) return 'plus or minus expression';
      if (n.role === 'addition') return `sum of ${ch.length} terms`;
      if (n.role === 'subtraction') return `difference of ${ch.length} terms`;
      if (n.role === 'implicit' || n.role === 'multiplication') return ops.includes('×') ? 'cross product' : `product of ${ch.length} factors`;
      if (n.role === 'division') return 'division';
      return 'operation';
    case 'prefixop': {
      const joined = ops.join('');
      const inner = ch.length === 1 && isLeafSem(ch[0]) ? ` ${ctx.normal(ch[0])}` : '';
      if (n.role === 'negative') return inner ? `negative${inner}` : 'negative expression';
      if (joined.startsWith('∇')) {
        if (joined.includes('×')) return `curl${inner && ` of${inner}`}`;
        if (/[·⋅]/.test(joined)) return `divergence${inner && ` of${inner}`}`;
        return `gradient${inner && ` of${inner}`}`;
      }
      if (joined.startsWith('∂')) return `partial differential${inner}`;
      if (n.role === 'integral') return `differential${inner}`;
      return words(ctx.normal(n)) <= 4 ? ctx.normal(n) : 'operator expression';
    }
    case 'postfixop': return ops.includes('!') ? 'factorial' : words(ctx.normal(n)) <= 4 ? ctx.normal(n) : 'postfix expression';
    case 'relseq': {
      const o = ops[0] ?? '=';
      if (o === '=') return 'equation';
      if (/[<>≤≥≪≫]/.test(o)) return 'inequality';
      return 'relation';
    }
    case 'multirel': return 'chain of relations';
    case 'appl': {
      if (n.role === 'limit function') {
        const lim = ch[0];
        const lp = lim ? realChildren(lim).filter((c) => c.type !== 'function') : [];
        const a = lp.length === 1 ? approachLabel(lp[0], ctx) : null;
        return a && a !== 'Approach' ? `limit ${a.toLowerCase()}` : 'limit';
      }
      return ch[0] ? `function ${fnName(ch[0], ctx)}` : 'function';
    }
    case 'integral': return `${opName(n, ctx)}${limitsPhrase(ch[0], ctx)}`;
    case 'bigop': return `${opName(n, ctx)}${limitsPhrase(ch[0], ctx)}`;
    case 'limboth': case 'limlower': case 'limupper': return 'limits';
    case 'fenced': {
      const f = n.content.map((c) => c.text).join('');
      const inner = unwrap(n);
      if (f === '()' || f === '[]') return inner !== n ? what(inner, ctx) : FENCE_NAMES[f];
      return FENCE_NAMES[f] ?? 'fenced expression';
    }
    case 'matrix': {
      const rows = ch.length;
      const cols = ch[0] ? realChildren(ch[0]).length : 0;
      return n.role === 'determinant' ? `determinant, ${rows} by ${cols}` : `${rows} by ${cols} matrix`;
    }
    case 'vector':
      if (n.role === 'binomial') return 'binomial coefficient';
      return `vector with ${plural(ch.length, 'entry', 'entries')}`;
    case 'cases': return `cases, ${plural(ch.length, 'case')}`;
    case 'table': case 'multiline': return plural(ch.length, 'line');
    case 'row': return 'row';
    case 'cell': return 'cell';
    case 'line': return 'line';
    case 'punctuated': return `list of ${plural(ch.filter((c) => c.type !== 'punctuation').length, 'item')}`;
    case 'enclose': return /strike/.test(n.role) ? 'crossed-out expression' : 'boxed expression';
    case 'overscore': case 'underscore': return 'expression with a mark';
    default: return 'expression';
  }
}

/** Plain-language explanation of a structure, for summary mode. */
function typeSummary(n: SemNode, ctx: Ctx): string | undefined {
  const u = unwrap(n);
  switch (u.type) {
    case 'fraction': return 'A fraction: the top part is divided by the bottom part.';
    case 'sqrt': return 'A square root: the number that, multiplied by itself, gives what is under the root.';
    case 'root': return 'A root: the number that, multiplied by itself as many times as the index says, gives what is under the root.';
    case 'superscript': return u.role === 'prime' ? 'A derivative, marked with a prime.' : 'A power: the base is multiplied by itself as many times as the exponent says.';
    case 'integral': return `An integral: it adds up tiny pieces of the integrand${limitsPhrase(realChildren(u)[0], ctx)}.`;
    case 'bigop': return `A ${opName(u, ctx)}: the expression is combined for each value of the index${limitsPhrase(realChildren(u)[0], ctx)}.`;
    case 'vector': {
      const [from, pick] = realChildren(u);
      return u.role === 'binomial' && pick ? `The number of ways to choose ${ctx.normal(pick)} things from ${ctx.normal(from)}.` : undefined;
    }
    case 'matrix': return 'A matrix: numbers arranged in rows and columns.';
    case 'relseq': return relationWord(u) === 'equals' ? 'An equation: both sides have the same value.' : `A relation: the left side ${relationWord(u)} the right side.`;
    case 'appl':
      if (isMisreadProduct(u)) return 'Factors multiplied together.';
      return u.role === 'limit function' ? 'A limit: the value the expression gets closer and closer to.' : 'A function applied to an argument.';
    case 'infixop':
      if (u.role === 'addition' || u.role === 'subtraction') return 'Terms added or subtracted.';
      if (u.role === 'implicit' || u.role === 'multiplication') return 'Factors multiplied together.';
      return undefined;
    default: return undefined;
  }
}

// ---------------------------------------------------------------------------
// Building NavNodes
// ---------------------------------------------------------------------------

function buildPart(p: Part, ctx: Ctx): NavNode {
  const n = p.sem;
  const named = ctx.d.known?.parts.get(n.id);
  const w = what(n, ctx);
  const label = named ? named.name : p.label;
  const id = ctx.navId(n);
  ctx.semToNav.set(n.id, id);
  // Map merged-away wrappers too, so clicks and glossary links find this node.
  for (let cur = n; MERGE_TYPES.has(cur.type) && realChildren(cur).length === 1 && !variableKey(cur); ) {
    cur = realChildren(cur)[0];
    if (!ctx.semToNav.has(cur.id)) ctx.semToNav.set(cur.id, id);
  }
  const children = parts(n, ctx).map((c) => buildPart(c, ctx));
  const normal = ctx.normal(n);
  let verbose = ctx.verbose(n);
  if (named) verbose = `${verbose}. ${named.meaning}`;
  return node({
    id,
    kind: kindOf(n),
    label,
    speech: { brief: named ? `${named.name.toLowerCase()}, ${w}` : w, normal, verbose },
    summary: named ? named.meaning : typeSummary(n, ctx),
    braille: ctx.braille(n),
    highlight: ctx.hl(n),
    children,
    meta: { semanticId: n.id },
  });
}

function kindOf(n: SemNode): string {
  if (variableKey(n)) return 'variable';
  const u = unwrap(n);
  const map: Record<string, string> = {
    fraction: 'fraction', sqrt: 'square-root', root: 'root', superscript: 'power', subscript: 'subscript',
    integral: 'integral', bigop: 'large-operator', appl: 'function-application', relseq: 'relation',
    multirel: 'relation', matrix: 'matrix', vector: 'vector', cases: 'cases', row: 'row', cell: 'cell',
    number: 'number', identifier: 'identifier', text: 'text', function: 'function', punctuated: 'list',
    limboth: 'limits', limlower: 'limits', limupper: 'limits', fenced: 'fenced', table: 'table', multiline: 'table',
  };
  if (u.type === 'infixop') return u.role === 'addition' || u.role === 'subtraction' ? 'sum' : u.role === 'implicit' || u.role === 'multiplication' ? 'product' : 'operation';
  if (u.type === 'prefixop') return 'prefix-operation';
  return map[u.type] ?? 'expression';
}

// ---------------------------------------------------------------------------
// Variables (glossary)
// ---------------------------------------------------------------------------

export interface VariableInfo {
  key: string;
  name: string;
  meaning?: string;
  occurrences: SemNode[];
  braille?: string;
}

const DEFAULT_MEANINGS: Record<string, string> = {
  'π': 'the ratio of a circle’s circumference to its diameter, about 3.14159',
  '∞': 'infinity',
};

export function collectVariables(ctx: Ctx): VariableInfo[] {
  const byKey = new Map<string, VariableInfo>();
  const visit = (n: SemNode): void => {
    const key = variableKey(n);
    if (key) {
      let v = byKey.get(key);
      if (!v) {
        let meaning = ctx.d.known?.variables.get(key) ?? DEFAULT_MEANINGS[key];
        if (!meaning && key === 'e' && n.parent?.type === 'superscript' && n.parent.children[0] === n) meaning = "Euler's number, about 2.718";
        v = { key, name: ctx.normal(n), meaning, occurrences: [], braille: ctx.braille(n) };
        byKey.set(key, v);
      }
      v.occurrences.push(n);
      return;
    }
    // ∇ is an operator in SRE; list it when a known equation explains it.
    for (const c of n.content) {
      const k = c.text === '∇' ? '∇' : null;
      if (k && ctx.d.known?.variables.has(k) && !byKey.has(k)) {
        byKey.set(k, { key: k, name: 'del, nabla', meaning: ctx.d.known.variables.get(k), occurrences: [c] });
      }
    }
    for (const c of n.children) visit(c);
  };
  visit(ctx.d.sem);
  return [...byKey.values()];
}

function nearestNav(n: SemNode, ctx: Ctx): string | undefined {
  for (let cur: SemNode | null = n; cur; cur = cur.parent) {
    const id = ctx.semToNav.get(cur.id);
    if (id) return id;
  }
  return undefined;
}

/** One sentence per variable, used by the "g" key and the glossary node. */
export function glossaryText(vars: VariableInfo[]): string {
  if (vars.length === 0) return 'This equation has no variables; it uses only numbers.';
  return `Variables: ${vars.map((v) => (v.meaning ? `${v.name}, ${v.meaning}` : v.name)).join('; ')}.`;
}

function buildGlossary(id: string, vars: VariableInfo[], ctxs: Ctx[], rootNavId: string): NavNode {
  const children = vars.map((v, i) => {
    const links: NavLink[] = [];
    const hlIds: string[] = [];
    v.occurrences.forEach((o) => {
      const c = ctxs.find((x) => x.d.sem && containsSem(x.d.sem, o)) ?? ctxs[0];
      hlIds.push(c.hl(o));
      const target = nearestNav(o, c) ?? rootNavId;
      if (!links.some((l) => l.targetId === target)) links.push({ label: `Occurrence ${links.length + 1} of ${v.name}`, targetId: target });
    });
    const count = plural(v.occurrences.length, 'time');
    return node({
      id: `${id}-${i + 1}`,
      kind: 'variable',
      label: v.name,
      speech: {
        brief: v.name,
        normal: v.meaning ? `${v.name}: ${v.meaning}` : `${v.name}, appears ${count}`,
        verbose: `${v.name}. ${v.meaning ? `Meaning: ${v.meaning}. ` : 'No meaning is recorded for this variable. '}It appears ${count}.`,
      },
      summary: v.meaning ? `${v.name} is ${v.meaning}.` : `${v.name} is a variable in this equation.`,
      braille: v.braille,
      highlight: hlIds[0],
      links,
      meta: { variableKey: v.key, highlightIds: hlIds },
    });
  });
  const names = vars.map((v) => v.name);
  const text = glossaryText(vars);
  return node({
    id,
    kind: 'glossary',
    label: 'Variables',
    speech: {
      brief: plural(vars.length, 'variable'),
      normal: vars.length ? `${plural(vars.length, 'variable')}: ${listJoin(names)}.` : 'No variables.',
      verbose: text,
    },
    summary: text,
    children,
    meta: { glossary: text, highlightIds: children.flatMap((c) => (c.meta?.highlightIds as string[]) ?? []) },
  });
}

function containsSem(root: SemNode, target: SemNode): boolean {
  let found = false;
  walkSem(root, (n) => {
    if (n === target || n.content.includes(target)) found = true;
  });
  return found;
}

// ---------------------------------------------------------------------------
// Equation, derivation and list nodes
// ---------------------------------------------------------------------------

function features(ctx: Ctx): string[] {
  const seen = new Set<string>();
  const fns = new Set<string>();
  walkSem(ctx.d.sem, (n) => {
    const t: Record<string, string> = {
      fraction: 'a fraction', sqrt: 'a square root', root: 'a root', integral: 'an integral', matrix: 'a matrix',
      vector: 'a vector', cases: 'cases',
    };
    if (t[n.type]) seen.add(t[n.type]);
    if (n.type === 'bigop') seen.add(`a ${opName(n, ctx)}`);
    if (n.type === 'superscript' && n.role !== 'prime') seen.add('a power');
    if (n.type === 'appl' && n.role === 'limit function') seen.add('a limit');
    else if (n.type === 'appl' && n.children[0]?.type === 'function') fns.add(ctx.normal(n.children[0]));
  });
  const out = [...seen];
  if (fns.size) out.push(`the ${fns.size === 1 ? 'function' : 'functions'} ${listJoin([...fns])}`);
  return out;
}

function plainSummary(ctx: Ctx, vars: VariableInfo[]): string {
  const k = ctx.d.known;
  if (k) {
    const known = vars.filter((v) => v.meaning).map((v) => `${v.name} is ${v.meaning}`);
    return `${k.name}. ${k.meaning}${known.length ? ` Here, ${known.join('; ')}.` : ''}`;
  }
  const u = unwrap(ctx.d.sem);
  const out: string[] = [];
  const names = vars.map((v) => v.name);
  if (u.type === 'relseq' || u.type === 'multirel') {
    const ch = realChildren(u);
    const isEq = relationWord(u) === 'equals';
    if (ch.length === 2 && isEq && variableKey(ch[0])) {
      const lhs = ctx.normal(ch[0]);
      const others = names.filter((n) => n !== lhs);
      out.push(others.length ? `This equation gives ${lhs} in terms of ${listJoin(others)}.` : `This equation gives the value of ${lhs}.`);
    } else if (ch.length === 2) {
      out.push(`This ${isEq ? 'equation' : 'relation'} says that ${article(what(ch[0], ctx))} ${relationWord(u)} ${article(what(ch[1], ctx))}.`);
    } else out.push(`This is a chain of ${ch.length} expressions linked by relations.`);
  } else out.push(`This is ${article(what(u, ctx))}.`);
  const f = features(ctx);
  if (f.length) out.push(`It contains ${listJoin(f)}.`);
  if (vars.length) out.push(`It uses ${plural(vars.length, 'variable')}: ${listJoin(names)}.`);
  return out.join(' ');
}

export interface EquationNodeOptions {
  id: string;
  /** Label override, e.g. "Equation 2 of 3" or "Step 1 of 4". */
  label?: string;
  kind?: string;
  withGlossary: boolean;
}

export interface BuiltEquation {
  node: NavNode;
  vars: VariableInfo[];
  ctx: Ctx;
}

/** One equation: its parts, then (optionally) a "Variables" glossary. */
export function buildEquation(d: EqData, opts: EquationNodeOptions): BuiltEquation {
  const ctx = new Ctx(d);
  ctx.semToNav.set(d.sem.id, opts.id);
  let inner = d.sem;
  while (unwrap(inner) !== inner) {
    inner = realChildren(inner)[0];
    ctx.semToNav.set(inner.id, opts.id);
  }
  const partNodes = parts(d.sem, ctx).map((p) => buildPart(p, ctx));
  const vars = collectVariables(ctx);
  const children = [...partNodes];
  if (opts.withGlossary && vars.length > 0) children.push(buildGlossary(`${opts.id}-vars`, vars, [ctx], opts.id));
  const name = d.known?.name;
  const reading = ctx.normal(d.sem);
  const verboseReading = ctx.verbose(d.sem);
  const summary = plainSummary(ctx, vars);
  const label = opts.label ?? name ?? 'Equation';
  const title = name ?? cap(what(unwrap(d.sem), ctx));
  return {
    vars,
    ctx,
    node: node({
      id: opts.id,
      kind: opts.kind ?? 'equation',
      label,
      speech: {
        brief: name ? name : what(unwrap(d.sem), ctx),
        normal: `${title}: ${reading}.`,
        verbose: `${title}: ${verboseReading}. ${summary}`,
      },
      summary,
      braille: ctx.braille(d.sem),
      highlight: ctx.hl(d.sem),
      children,
      meta: {
        latex: d.latex,
        mathml: d.mathml,
        svg: d.svg,
        known: d.known?.name,
        glossary: glossaryText(vars),
        highlightIds: [ctx.hl(d.sem)],
      },
    }),
  };
}

/** An align-style derivation: one child per line ("Step 1 of 4"), then the variables of all lines. */
export function buildDerivation(lines: EqData[], id: string, label?: string): NavNode {
  const n = lines.length;
  const built = lines.map((d, i) =>
    buildEquation(d, { id: `${id}-step${i + 1}`, label: `Step ${i + 1} of ${n}`, kind: 'step', withGlossary: false }),
  );
  // Steps read as "Step 1 of 3: …" rather than "Equation: …".
  built.forEach((b, i) => {
    const reading = b.ctx.normal(b.ctx.d.sem);
    b.node.speech = {
      brief: `step ${i + 1} of ${n}`,
      normal: `Step ${i + 1} of ${n}: ${reading}.`,
      verbose: `Step ${i + 1} of ${n}: ${b.ctx.verbose(b.ctx.d.sem)}. ${b.node.summary ?? ''}`.trim(),
    };
  });
  const merged = new Map<string, VariableInfo>();
  for (const b of built) {
    for (const v of b.vars) {
      const m = merged.get(v.key);
      if (m) {
        m.occurrences.push(...v.occurrences);
        m.meaning ??= v.meaning;
      } else merged.set(v.key, { ...v, occurrences: [...v.occurrences] });
    }
  }
  const vars = [...merged.values()];
  const children = built.map((b) => b.node);
  if (vars.length) children.push(buildGlossary(`${id}-vars`, vars, built.map((b) => b.ctx), id));
  const first = built[0].ctx.normal(built[0].ctx.d.sem);
  const last = built[n - 1].ctx.normal(built[n - 1].ctx.d.sem);
  const summary = `A derivation in ${n} steps. Each line follows from the one before. It starts with ${first} and ends with ${last}.`;
  return node({
    id,
    kind: 'derivation',
    label: label ?? `Derivation, ${n} steps`,
    speech: {
      brief: `derivation, ${n} steps`,
      normal: `A derivation in ${n} steps, from ${first} to ${last}.`,
      verbose: built.map((b, i) => `Step ${i + 1}: ${b.ctx.verbose(b.ctx.d.sem)}.`).join(' '),
    },
    summary,
    braille: built.map((b) => b.node.braille ?? '').filter(Boolean).join('\n') || undefined,
    highlight: built[0].node.highlight,
    children,
    meta: {
      glossary: glossaryText(vars),
      lines: lines.map((l) => l.latex),
      highlightIds: built.map((b) => b.node.highlight).filter(Boolean),
    },
  });
}
