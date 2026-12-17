/**
 * Plain typed or copied maths ("x^10 + sqrt(y)/2", "E = mc²") → LaTeX. In LaTeX "x^10" means
 * x to the 1, then 0, and "a/b" is not a fraction, so text written by people needs its own reading.
 * Rule-based; where the text can be read two ways, `notes` says which way was chosen.
 * Pure and small: the extension's content script imports `looksLikeFormula`.
 */

export interface PlainResult {
  latex: string;
  /** How ambiguous parts were read, in plain words. */
  notes: string[];
}

const GREEK =
  'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau upsilon phi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Phi Psi Omega'.split(' ');
const GREEK_CHARS: Record<string, string> = {
  α: 'alpha', β: 'beta', γ: 'gamma', δ: 'delta', ε: 'varepsilon', ϵ: 'epsilon', ζ: 'zeta', η: 'eta', θ: 'theta', ι: 'iota', κ: 'kappa', λ: 'lambda', μ: 'mu', µ: 'mu',
  ν: 'nu', ξ: 'xi', π: 'pi', ρ: 'rho', σ: 'sigma', τ: 'tau', υ: 'upsilon', φ: 'varphi', ϕ: 'phi', χ: 'chi', ψ: 'psi', ω: 'omega',
  Γ: 'Gamma', Δ: 'Delta', '∆': 'Delta', Θ: 'Theta', Λ: 'Lambda', Ξ: 'Xi', Π: 'Pi', Σ: 'Sigma', Φ: 'Phi', Ψ: 'Psi', Ω: 'Omega',
};
const FUNCTIONS = 'arcsin arccos arctan sinh cosh tanh sin cos tan sec csc cot log ln exp min max lim det gcd'.split(' ');
const SUP: Record<string, string> = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁺': '+', '⁻': '-', '⁽': '(', '⁾': ')', ⁿ: 'n', ⁱ: 'i' };
const SUB: Record<string, string> = { '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9', '₊': '+', '₋': '-', ₙ: 'n', ᵢ: 'i', ⱼ: 'j', ₓ: 'x', ₖ: 'k', ₘ: 'm' };
const HALVES: Record<string, string> = { '½': '\\frac{1}{2}', '⅓': '\\frac{1}{3}', '⅔': '\\frac{2}{3}', '¼': '\\frac{1}{4}', '¾': '\\frac{3}{4}' };
/** Longest first. Everything here separates factors. */
const OPERATORS: Array<[string, string]> = [
  ['+/-', '\\pm'], ['<=>', '\\iff'], ['=>', '\\implies'], ['->', '\\to'], ['+-', '\\pm'], ['<=', '\\le'], ['>=', '\\ge'], ['!=', '\\ne'], ['~=', '\\approx'],
  ['±', '\\pm'], ['∓', '\\mp'], ['≤', '\\le'], ['≥', '\\ge'], ['≠', '\\ne'], ['≈', '\\approx'], ['≡', '\\equiv'], ['∝', '\\propto'], ['→', '\\to'], ['⇒', '\\implies'], ['⇔', '\\iff'],
  ['∪', '\\cup'], ['∩', '\\cap'], ['⊂', '\\subset'], ['⊆', '\\subseteq'], ['⊕', '\\oplus'], ['⊗', '\\otimes'], ['∧', '\\land'], ['∨', '\\lor'], ['∉', '\\notin'], ['∖', '\\setminus'],
  ['⟂', '\\perp'], ['⊥', '\\perp'], ['∥', '\\parallel'], ['∴', '\\therefore'],
  ['×', '\\times'], ['·', '\\cdot'], ['⋅', '\\cdot'], ['∙', '\\cdot'], ['*', '\\cdot'], ['÷', '\\div'], ['∈', '\\in'],
  ['−', '-'], ['–', '-'], ['+', '+'], ['-', '-'], ['=', '='], ['<', '<'], ['>', '>'], [',', ','], [':', ':'], [';', ';'], ['|', '|'],
];
/** Symbols that are factors themselves. */
const SYMBOLS: Record<string, string> = { '∞': '\\infty', '∫': '\\int', '∑': '\\sum', '∏': '\\prod', '∂': '\\partial', '∇': '\\nabla', '…': '\\dots', ℏ: '\\hbar', ħ: '\\hbar', '∀': '\\forall', '∃': '\\exists', '¬': '\\neg', '∅': '\\emptyset', '∠': '\\angle', ℝ: '\\mathbb{R}', ℕ: '\\mathbb{N}', ℤ: '\\mathbb{Z}', ℚ: '\\mathbb{Q}', ℂ: '\\mathbb{C}' };
const PRODUCTS = new Set(['\\cdot', '\\times']);
const PAIRS: Record<string, string> = { '(': ')', '[': ']', '{': '}' };

export class PlainMathError extends Error {}

/** Undo what copying does: styled maths letters, odd spaces, invisible characters. */
function tidy(s: string): string {
  return s
    .replace(/[\u{1D400}-\u{1D7FF}ℎ]/gu, (c) => c.normalize('NFKC'))
    .replace(/[\u200B-\u200D\u2060-\u2064\uFEFF]/g, '')
    .replace(/[\u00A0\u2000-\u200A\u202F\u205F]/g, ' ')
    .trim();
}

interface Factor {
  tex: string;
  /** The inside, when the factor is just one bracketed group: "(a+b)/2" needs no brackets. */
  inner?: string;
  /** 'prefix': big operators and functions, not part of a typed "a/b". 'times': a product sign. */
  kind: 'plain' | 'group' | 'prefix' | 'times' | 'fraction';
}

class Reader {
  private s: string;
  private i = 0;
  readonly notes = new Set<string>();
  /** Letters written right before digits: "m1". */
  readonly indexed = new Set<string>();

  constructor(s: string) {
    this.s = s;
  }

  all(): string {
    const tex = this.sequence(null);
    if (this.i < this.s.length) throw new PlainMathError(`there is a closing bracket ${this.s[this.i]} without an opening one`);
    return tex;
  }

  private space(): boolean {
    const from = this.i;
    while (/\s/.test(this.s[this.i] ?? '')) this.i++;
    return this.i > from;
  }

  private operator(): string | null {
    const hit = OPERATORS.find(([t]) => this.s.startsWith(t, this.i));
    if (!hit) return null;
    this.i += hit[0].length;
    return hit[1];
  }

  /** Factors, fractions and operators up to the closing bracket `end` (or the end of the text). */
  private sequence(end: string | null): string {
    const out: string[] = [];
    let run: Factor[] = [];
    const flush = () => {
      out.push(...run.map((f) => f.tex));
      run = [];
    };
    for (;;) {
      this.space();
      const c = this.s[this.i];
      if (c === undefined || c === end || c === ')' || c === ']' || c === '}') break;
      if ((c === '/' || c === '∕' || c === '⁄') && run.length > 0) {
        this.i++;
        // "a*b/c" is (a*b)/c; after an earlier fraction or a function, only what follows it counts.
        let from = run.findLastIndex((f) => f.kind === 'prefix' || f.kind === 'fraction') + 1;
        if (from === run.length && run[from - 1].kind === 'fraction') from--;
        if (run[from]?.kind === 'times') from++;
        const top = run.splice(from);
        if (top.length === 0) throw new PlainMathError('a division has nothing above it');
        run.push({ tex: `\\frac{${this.join(top)}}{${this.denominator()}}`, kind: 'fraction' });
        continue;
      }
      const op = this.operator();
      if (op && PRODUCTS.has(op) && run.length > 0) {
        run.push({ tex: op, kind: 'times' });
        continue;
      }
      if (op) {
        flush();
        out.push(op);
        continue;
      }
      run.push(...this.factors());
    }
    flush();
    return out.join(' ');
  }

  private join(fs: Factor[]): string {
    return fs.length === 1 ? (fs[0].inner ?? fs[0].tex) : fs.map((f) => f.tex).join(' ');
  }

  private denominator(): string {
    this.space();
    const start = this.i;
    const sign = /[-−+]/.test(this.s[this.i] ?? '') ? this.s[this.i++] : '';
    const fs = this.factors();
    // "1/2x" is written for 1 over 2x far more often than for half of x, but it can be either.
    let grew = fs.length > 1;
    while ((fs[fs.length - 1].kind === 'plain' || fs[fs.length - 1].kind === 'prefix') && /[\p{L}\d√(]/u.test(this.s[this.i] ?? '')) {
      if (this.s[this.i] === '(') {
        // "P(B)" and "2a(x)" belong together; in "1/2(x+1)" the bracket is usually multiplied.
        if (/\d/.test(this.s[this.i - 1])) {
          this.notes.add(`I read only "${this.s.slice(start, this.i)}" as the bottom of the fraction. If the bracket after it belongs there too, put brackets around both.`);
          break;
        }
        grew ||= fs.length > 1;
        fs.push(...this.factors());
        continue;
      }
      fs.push(...this.factors());
      grew = true;
    }
    if (grew) this.notes.add(`I read everything in "${this.s.slice(start, this.i)}" as the bottom of the fraction. If that is wrong, add brackets.`);
    return (sign ? '-' : '') + this.join(fs);
  }

  private group(): { open: string; inner: string; close: string } {
    const open = this.s[this.i++];
    const close = PAIRS[open];
    const inner = this.sequence(close);
    if (this.s[this.i] !== close) throw new PlainMathError(`an opening bracket ${open} has no matching ${close}`);
    this.i++;
    return { open, inner, close };
  }

  private run(map: Record<string, string>): string {
    let t = '';
    while (map[this.s[this.i]]) t += map[this.s[this.i++]];
    return t;
  }

  /** One factor, or several for letters written together: "mc" is m times c. */
  private factors(withScripts = true): Factor[] {
    const c = this.s[this.i];
    if (c === undefined) throw new PlainMathError('the formula stops where something should follow');
    let out: Factor[];
    if (PAIRS[c]) {
      const g = this.group();
      const [l, r] = g.open === '{' ? ['\\{', '\\}'] : [g.open, g.close];
      out = [{ tex: `\\left${l} ${g.inner} \\right${r}`, inner: g.inner, kind: 'group' }];
    } else if (/[\d.]/.test(c)) {
      const m = /^(\d{1,3}(,\d{3})+(\.\d+)?|\d+(\.\d+)?|\.\d+)/.exec(this.s.slice(this.i));
      if (!m) throw new PlainMathError(`I cannot read "${c}"`);
      this.i += m[0].length;
      out = [{ tex: m[0].replace(/,/g, '{,}'), kind: 'plain' }];
    } else if (c === '√' || c === '∛') {
      this.i++;
      out = [{ tex: this.root(c === '∛'), kind: 'plain' }];
    } else if (HALVES[c]) {
      this.i++;
      out = [{ tex: HALVES[c], kind: 'plain' }];
    } else if (SYMBOLS[c]) {
      this.i++;
      out = [{ tex: SYMBOLS[c], kind: /[∫∑∏∂∇∀∃¬]/.test(c) ? 'prefix' : 'plain' }];
    } else if (GREEK_CHARS[c]) {
      this.i++;
      out = [{ tex: `\\${GREEK_CHARS[c]}`, kind: 'plain' }];
    } else if (/[A-Za-z]/.test(c)) {
      out = this.word();
    } else if (/\p{Sm}|\p{L}/u.test(c)) {
      // Any other maths sign or letter: MathJax and the speech rules know its Unicode name.
      this.i++;
      out = [{ tex: c, kind: 'plain' }];
    } else throw new PlainMathError(`I do not know the symbol ${c}`);
    return withScripts ? this.scripts(out) : out;
  }

  private root(cube: boolean): string {
    this.space();
    const c = this.s[this.i];
    const arg = c === '(' ? this.group().inner : this.join([this.factors()[0]]);
    return `\\sqrt${cube ? '[3]' : ''}{${arg}}`;
  }

  private word(): Factor[] {
    const w = /^[A-Za-z]+/.exec(this.s.slice(this.i))![0];
    this.i += w.length;
    const low = w.toLowerCase();
    const next = /^\s*\(/.test(this.s.slice(this.i));
    if ((low === 'sqrt' || low === 'cbrt') && next) return [{ tex: this.root(low === 'cbrt'), kind: 'plain' }];
    if (low === 'infinity' || low === 'inf') return [{ tex: '\\infty', kind: 'plain' }];
    if (GREEK.includes(w)) {
      const d = /^\d+/.exec(this.s.slice(this.i))?.[0] ?? '';
      this.i += d.length;
      if (d) this.indexed.add(w + d);
      return [{ tex: `\\${w}${d && `_{${d}}`}`, kind: 'plain' }];
    }
    const index = () => {
      const d = /^\d+(?![.\d])/.exec(this.s.slice(this.i))?.[0] ?? '';
      this.i += d.length;
      return d;
    };
    if (low === 'sum' || low === 'int' || low === 'prod') return [{ tex: `\\${low}`, kind: 'prefix' }];
    const fn = FUNCTIONS.find((f) => low === f || (low.startsWith(f) && low.length === f.length + 1));
    if (fn) {
      const rest = w.slice(fn.length);
      const base = fn === 'log' && !rest ? index() : '';
      if (!rest && this.s[this.i] === '(') {
        // "sin(x)^2" is the square of the sine, not the sine of x squared.
        const g = this.group();
        const arg: Factor = { tex: `\\left( ${g.inner} \\right)`, kind: 'plain' };
        let power = '';
        if (this.s[this.i] === '^') {
          this.i++;
          power = this.script(true);
        } else if (SUP[this.s[this.i]]) power = this.run(SUP);
        // A power of minus 1 on the name itself would mean the inverse function.
        if (power.startsWith('-')) return [{ tex: `\\left( \\${fn}${base && `_{${base}}`} ${arg.tex} \\right)^{${power}}`, kind: 'plain' }];
        return [{ tex: `\\${fn}${base && `_{${base}}`}${power && `^{${power}}`}`, kind: 'prefix' }, arg];
      }
      if (base) return [{ tex: `\\${fn}_{${base}}`, kind: 'prefix' }];
      return [{ tex: `\\${fn}`, kind: 'prefix' }, ...(rest ? [{ tex: rest, kind: 'plain' as const }] : [])];
    }
    // Up to three letters are variables side by side; longer ones are words ("speed", "mass").
    if (w.length > 3) return [{ tex: `\\text{${w}}`, kind: 'plain' }];
    const letters = [...w].map((l) => ({ tex: l, kind: 'plain' as const }));
    const d = index();
    if (d) {
      const l = letters[letters.length - 1];
      this.indexed.add(l.tex + d);
      l.tex += `_{${d}}`;
    }
    return letters;
  }

  /** Powers, indices, primes, factorials and units of angle after a factor. */
  private scripts(fs: Factor[]): Factor[] {
    const f = fs[fs.length - 1];
    let sup = '';
    let sub = '';
    for (;;) {
      const c = this.s[this.i];
      if (SUP[c]) sup += this.run(SUP);
      else if (SUB[c]) sub += this.run(SUB);
      else if (c === '^' || (c === '*' && this.s[this.i + 1] === '*')) {
        this.i += c === '^' ? 1 : 2;
        sup += this.script(true);
      } else if (c === '_') {
        this.i++;
        sub += this.script(false);
      } else if (c === "'" || c === '′') {
        this.i++;
        sup += '\\prime ';
      } else if (c === '°') {
        this.i++;
        sup += '\\circ';
      } else if (c === '!' && this.s[this.i + 1] !== '=') {
        this.i++;
        f.tex += '!';
        f.inner = undefined;
      } else if (c === '%') {
        this.i++;
        f.tex += '\\%';
      } else break;
    }
    if (sub) f.tex += `_{${sub}}`;
    if (sup) f.tex += `^{${sup}}`;
    if (sub || sup) f.inner = undefined;
    return fs;
  }

  private script(power: boolean): string {
    this.space();
    const start = this.i;
    const sign = power && /[-−+]/.test(this.s[this.i] ?? '') ? this.s[this.i++] : '';
    const s = sign === '−' ? '-' : sign;
    const c = this.s[this.i];
    if (c === undefined) throw new PlainMathError(power ? 'a power sign ^ has nothing after it' : 'an index sign _ has nothing after it');
    if (c === '(' || c === '{' || c === '[') return s + this.group().inner;
    const w = /^[A-Za-z]+/.exec(this.s.slice(this.i))?.[0];
    if (w && !power) {
      this.i += w.length;
      return GREEK.includes(w) ? `\\${w}` : w.length > 1 ? `\\text{${w}}` : w;
    }
    if (w && w.length > 1 && !GREEK.includes(w)) {
      // "e^ix": only the first letter is certain to be in the power.
      this.i++;
      this.notes.add(`I read only "${w[0]}" as the power in "^${this.s.slice(start, start + sign.length + w.length)}". If more belongs to it, add brackets.`);
      return s + w[0];
    }
    // "∫_0^1": the ^ belongs to the integral, not to the 0. Only a power of a power nests: 2^3^2.
    const base = this.join(this.factors(false));
    if (!power || this.s[this.i] !== '^') return s + base;
    this.i++;
    return `${s}${base}^{${this.script(true)}}`;
  }
}

/** True for text that is not already LaTeX, MathML or Markdown with dollar signs. */
export function isPlainMath(text: string): boolean {
  return !/\\|\$|<\/?[a-z]/i.test(text) && !/[{}]/.test(text.replace(/[\^_]\{[^{}]*\}/g, ''));
}

/** Convert plain text to LaTeX; several lines become the steps of one derivation. */
export function plainToLatex(text: string): PlainResult {
  const lines = text.split(/\r?\n/).map(tidy).filter(Boolean);
  const notes = new Set<string>();
  const indexed = new Set<string>();
  const tex = lines.map((l) => {
    const r = new Reader(l.replace(/(?<=[^.])\.$/, ''));
    const out = r.all();
    r.notes.forEach((n) => notes.add(n));
    r.indexed.forEach((n) => indexed.add(n));
    return out;
  });
  if (indexed.size > 0) notes.add(`I read ${[...indexed].slice(0, 3).join(', ')} as ${indexed.size > 1 ? 'letters with index numbers' : 'a letter with an index number'}. If a power was meant, type ^ before the number.`);
  return { latex: tex.length > 1 ? `\\begin{align*}${tex.join(' \\\\ ')}\\end{align*}` : (tex[0] ?? ''), notes: [...notes] };
}

const MAX_LENGTH = 1500;

/**
 * Whether copied text is worth explaining. Deliberately strict: people copy all sorts of things
 * while the panel is open, and addresses, code, dates and sentences must be left alone.
 */
export function looksLikeFormula(raw: string): boolean {
  const t = tidy(raw);
  if (!t || t.length > MAX_LENGTH) return false;
  if (/^<math[\s>][\s\S]*<\/math>$/i.test(t)) return true;
  const words = t.match(/[A-Za-z]{4,}/g) ?? [];
  const latex = /\\[a-zA-Z]{2,}|\\[([]|^\$[^$]+\$$/.test(t) && !/^[A-Za-z]:\\|^\\\\/.test(t);
  if (latex) return /^\$|\\(begin|frac|sqrt|int|sum|prod|left|[([])|[\^_=]|\\[a-zA-Z]+\{/.test(t) && !/(^|\s)([a-z]{3,}\s+){4,}/.test(t);
  if (t.split('\n').length > 6 || t.length > 200) return false;
  if (/:\/\/|www\.|[@#&?"`;~]|==|[{[]\s*["']|<\/?[a-z]+[^<]*>|\b(const|let|var|function|return|import|def|class)\b/i.test(t)) return false;
  // Short words of a sentence: "the answer is x = 5", "and/or".
  if (/\b(the|is|are|was|and|or|of|if|then|when|where|for|with|that|this|to|we|you|it)\b/i.test(t)) return false;
  const known = words.filter((w) => !GREEK.includes(w) && !FUNCTIONS.includes(w.toLowerCase()) && !/^(sqrt|cbrt|infinity)$/i.test(w));
  const tokens = t.match(/[A-Za-z]+|\d+(\.\d+)?|[^\sA-Za-z\d]/g) ?? [];
  if (known.length > 4 || known.length * 3 > tokens.length * 2) return false;
  const hasValue = /[\p{L}\d]/u.test(t);
  const strong = /[=<>≤≥≠≈∀∃∈⊕∪∩^√∛∫∑∏±²³⁴-⁹⁰¹ⁿ₀-₉]|\bsqrt\s*\(|_[A-Za-z\d]/.test(t);
  if (strong) return hasValue && tokens.length >= 2;
  // Without a clear sign, ask for an operator and a one-letter variable: "a/b", not "and/or" or a date.
  return known.length === 0 && /[+*/×÷·]/.test(t) && tokens.length >= 3 && /(^|[^A-Za-z])[A-Za-z]($|[^A-Za-z])/.test(t);
}
