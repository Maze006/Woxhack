/**
 * Meanings a page gives for its own letters: "where m is the mass of the object". Pure rules,
 * strict on purpose: a missed definition is a small loss, a wrong one misleads a student.
 * Every definition keeps the page's own words, so the reader can see where it came from.
 */
import type { NavNode } from '../../core/navnode';

export interface Definition {
  /** The symbol as it was asked for. */
  symbol: string;
  /** "the mass of the object" */
  meaning: string;
  /** The page's own words, at most about 160 characters. */
  quote: string;
}

const MAX_WORDS = 12;
const MAX_QUOTE = 160;

const GREEK: Record<string, string> = {
  alpha: 'αΑ', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'εϵ', zeta: 'ζ', eta: 'η', theta: 'θϑ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μµ', nu: 'ν', xi: 'ξ',
  pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', phi: 'φϕ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ∆', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'ΩΩ',
};
const SUBSCRIPTS: Record<string, string> = { '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9', ₙ: 'n', ᵢ: 'i', ⱼ: 'j', ₓ: 'x', ₖ: 'k', ₘ: 'm', ₑ: 'e', ₚ: 'p', ₜ: 't' };

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');

/** Styled maths letters, unicode subscripts and odd spaces → plain characters. */
function tidy(text: string): string {
  return text
    .replace(/[\u{1D400}-\u{1D7FF}ℎ]/gu, (c) => c.normalize('NFKC'))
    .replace(/[​-‍⁠-⁤﻿]/g, '')
    .replace(/[₀-₉ₙᵢⱼₓₖₘₑₚₜ]+/g, (s) => `_${[...s].map((c) => SUBSCRIPTS[c] ?? '').join('')}`)
    .replace(/[^\S\n]+/g, ' ');
}

/** Regex source for one part of a symbol: a letter, or a Greek letter by name or character. */
function partSource(p: string): string {
  const name = GREEK[p] ? p : Object.keys(GREEK).find((k) => GREEK[k].includes(p));
  return name ? `(?:\\\\?${name}|[${GREEK[name]}])` : esc(p);
}

function symbolSource(symbol: string): string {
  const [base, ...rest] = tidy(symbol).replace(/[{}\s]/g, '').split('_');
  const sub = rest.join('_');
  return sub ? `${partSource(base)}_?\\{?${partSource(sub)}\\}?` : partSource(base);
}

/** A symbol only counts as the subject when it starts a clause: not "vitamin A is the …". */
const BEFORE = String.raw`(?:^|[,;:.(—–]\s*|\b(?:and|or|[Ww]here|[Ww]ith|[Hh]ere|[Ll]et|that|while|whereas|if|symbol|letter|variable|quantity|constant|parameter)\s+)`;
const END = String.raw`(?![\p{L}\p{N}_^′'(])`;
const DETERMINER = /^(?:the|an?)\s/i;
/** First words that describe a value rather than name a thing: "x is positive". */
const NOT_A_THING = new Set(
  ('positive negative zero nonzero non-zero even odd real complex rational irrational prime finite infinite constant small large fixed known unknown given equal greater less more ' +
    'arbitrary independent dependent continuous differentiable always never often usually also then this that these those it they we you not between close only just very such both each ' +
    'sometimes typically about nearly exactly large high low true false from into when parallel perpendicular proportional symmetric invertible smooth convex').split(' '),
);
const NOUNS_THAT_LOOK_LIKE_VERBS = new Set(['speed', 'spring', 'ring', 'string', 'seed', 'heading', 'spacing', 'reading', 'bending', 'damping', 'table', 'variable', 'cable', 'family', 'assembly']);
const VAGUE = /^(?:the|an?)\s+(?:same|following|above|below|result|answer|case|reason|only|one|first|second|last|next|other|most|least)(?![\w-])/i;
const FUNCTION_NAMES = /^(?:sin|cos|tan|log|exp|sinh|cosh|tanh|sqrt|frac|mod|max|min|arg)/;

function looksLikeValue(word: string): boolean {
  const w = word.toLowerCase();
  if (NOT_A_THING.has(w)) return true;
  return /(?:ing|ed|able|ible|ly)$/.test(w) && !NOUNS_THAT_LOOK_LIKE_VERBS.has(w);
}

/** Cut a candidate at the end of its clause and check that it names a thing. */
function cleanMeaning(raw: string, need: 'determiner' | 'noun'): string | null {
  let s = raw.replace(/\([^()]*\)/g, ' ');
  s = s.split(/[,;.:()[\]=<>≤≥≈—–\n]/)[0];
  // "… the mass and a is the acceleration": the next definition starts at "and a".
  s = s.split(/\s(?:and|or)\s+(?=\S{1,6}\s+(?:is|the|an?|denotes|represents|stands|being|means)\s)/)[0];
  const clause = s.split(/\s(?:where|which|that|so|when|whenever|if|but|while|whereas|because|since|measured|given|expressed|defined|is|are|was|has|have)\s/i)[0];
  // "sample size and the mean is …": what stands between "and" and the verb is a new subject.
  s = /^\s(?:is|are|was|has|have)\s/i.test(s.slice(clause.length)) ? clause.replace(/\s(?:and|or)\s(?!.*\s(?:and|or)\s).*$/, '') : clause;
  s = s.replace(/\s+/g, ' ').replace(/\s+(?:and|or|of|in|with|for|to|the|a|an)$/i, '').trim();
  const words = s.split(' ').filter(Boolean);
  if (words.length === 0 || words.length > MAX_WORDS) return null;
  if (/[\d+*/\\^_{}|%$]/.test(s) || VAGUE.test(s)) return null;
  if (DETERMINER.test(s)) return words.length >= 2 && words[words.length - 1].length >= 2 ? s : null;
  if (need === 'determiner') return null;
  const first = words[0];
  if (!/^\p{L}{4,}(?:[-'’]\p{L}+)*$/u.test(first) || !/[aeiouy]/i.test(first)) return null;
  return looksLikeValue(first) || FUNCTION_NAMES.test(first) ? null : s;
}

/** "the mass m": up to four plain words between "the" and the symbol. */
function namedBefore(words: string): string | null {
  const w = words.trim().split(/\s+/);
  if (w.length === 0 || w.length > 4 || !w.every((x) => /^\p{L}{2,}(?:-\p{L}+)*$/u.test(x))) return null;
  if (/\b(?:is|are|that|which|and|or|when|if|for|in|with|by|to|from|at|on|as|gives?|equals?|times|divided|squared|between|where|than|then|the)\b/i.test(words)) return null;
  const noun = w[w.length - 1].toLowerCase();
  if (/^(?:values?|variables?|equations?|numbers?|symbols?|letters?|points?|functions?|cases?|expressions?|quantity|quantities|terms?|parameters?|constants?|formulas?|axis|unknowns?|of|inputs?|outputs?|coefficients?)$/.test(noun)) return null;
  return looksLikeValue(noun) ? null : `the ${w.join(' ')}`;
}

function quoteOf(sentence: string, clause: string): string {
  const s = sentence.trim();
  if (s.length <= MAX_QUOTE) return s;
  const c = clause.trim().replace(/^[,;:.(—–]\s*/, '');
  return c.length <= MAX_QUOTE ? c : `${c.slice(0, MAX_QUOTE - 1).trimEnd()}…`;
}

const core = (m: string) => m.toLowerCase().replace(/^(?:the|an?)\s+/, '');

/** What the text says each symbol means. A symbol given two different meanings is left out. */
export function findDefinitions(text: string, symbols: string[]): Definition[] {
  const sentences = tidy(text).split(/\n+|(?<=[.!?])\s+(?=[\p{Lu}\d(])/u);
  const out: Definition[] = [];
  for (const symbol of new Set(symbols)) {
    if (!symbol.trim()) continue;
    const sym = symbolSource(symbol);
    const hits: Definition[] = [];
    const add = (meaning: string | null, sentence: string, clause: string) => {
      if (meaning) hits.push({ symbol, meaning, quote: quoteOf(sentence, clause) });
    };
    const verb = new RegExp(`${BEFORE}(${sym})${END}\\s*(is|being|denotes|represents|stands for|refers to|means|=|:)\\s*([^\\n]+)`, 'gu');
    const bare = new RegExp(`(?:\\b(?:[Ww]here|[Ww]ith|and|[Hh]ere)\\s+|[,;]\\s*(?:and\\s+)?)(${sym})${END}\\s+(the\\s[^\\n]+)`, 'gu');
    const before = new RegExp(`\\b[Tt]he\\s+([\\p{L}\\s-]{2,60}?)\\s+\\(?(${sym})${END}(?=\\)|[,;.:]|\\s*$|\\s+(?:is|and|of|in|at|on|as|acting|can|will|must)\\b)`, 'gu');
    for (const s of sentences) {
      for (const m of s.matchAll(verb)) {
        const inList = /\b(?:where|here|with)\b/i.test(s.slice(0, m.index + m[0].indexOf(m[1])));
        const need = m[2] === 'is' && !inList ? 'determiner' : 'noun';
        const meaning = cleanMeaning(m[3], need);
        add(meaning, s, `${m[1]} ${m[2]} ${meaning ?? ''}`);
      }
      for (const m of s.matchAll(bare)) {
        // "where F the force" drops the verb; "and a the …" needs the sentence to be such a list.
        if (!/\b(?:where|with|here)\b/i.test(s.slice(0, m.index + m[0].indexOf(m[1])))) continue;
        const meaning = cleanMeaning(m[2], 'determiner');
        add(meaning, s, `${m[1]} ${meaning ?? ''}`);
      }
      for (const m of s.matchAll(before)) {
        // The lazy match starts at the first "the": use only the words after the last one.
        add(namedBefore(m[1].split(/\bthe\b/i).pop() ?? ''), s, m[0]);
      }
    }
    if (hits.length === 0) continue;
    const a = core(hits[0].meaning);
    const agree = hits.every((h) => core(h.meaning).includes(a) || a.includes(core(h.meaning)));
    // Of agreeing meanings the fullest one says most.
    if (agree) out.push(hits.reduce((x, y) => (y.meaning.length > x.meaning.length ? y : x)));
  }
  return out;
}

// ---------------------------------------------------------------------------

const NO_MEANING = /No meaning is recorded for this variable\./;

/** The meaning a glossary entry already shows, or null. */
function knownMeaning(v: NavNode): string | null {
  return v.speech.normal.startsWith(`${v.label}: `) && !NO_MEANING.test(v.speech.verbose) ? v.speech.normal.slice(v.label.length + 2) : null;
}

/** Fill in variables that have no meaning yet from the text around the equation. */
export function addDefinitions(tree: NavNode, text: string): { tree: NavNode; found: Definition[] } {
  const found: Definition[] = [];
  const isOpen = (v: NavNode) => typeof v.meta?.variableKey === 'string' && knownMeaning(v) === null;

  const visit = (n: NavNode): { node: NavNode; texts: Array<[string, string]> } => {
    if (n.kind === 'glossary') {
      const defs = findDefinitions(text, n.children.filter(isOpen).map((v) => String(v.meta?.variableKey)));
      if (defs.length === 0) return { node: n, texts: [] };
      found.push(...defs.filter((d) => !found.some((f) => f.symbol === d.symbol)));
      const children = n.children.map((v) => {
        const d = isOpen(v) ? defs.find((x) => x.symbol === v.meta?.variableKey) : undefined;
        if (!d) return v;
        return {
          ...v,
          speech: {
            brief: v.speech.brief,
            normal: `${v.label}: ${d.meaning}`,
            verbose: v.speech.verbose.replace(NO_MEANING, () => `Meaning: ${d.meaning}. This comes from the page.`),
          },
          summary: `${v.label} is ${d.meaning}. The page says this.`,
          meta: { ...v.meta, fromPage: { quote: d.quote } },
        };
      });
      const old = String(n.meta?.glossary ?? n.speech.verbose);
      const now = `Variables: ${children.map((v) => (knownMeaning(v) ? `${v.label}, ${knownMeaning(v)}` : v.label)).join('; ')}.`;
      return { node: { ...n, children, speech: { ...n.speech, verbose: now }, summary: now, meta: { ...n.meta, glossary: now } }, texts: [[old, now]] };
    }
    const kids = n.children.map(visit);
    const texts = kids.flatMap((k) => k.texts);
    if (texts.length === 0) return { node: n, texts };
    const out: NavNode = { ...n, children: kids.map((k) => k.node) };
    if (typeof n.meta?.glossary === 'string') {
      // Replace by function: "$" in page text must not act as a replacement pattern.
      out.meta = { ...n.meta, glossary: texts.reduce((g, [a, b]) => g.replace(a, () => b), n.meta.glossary) };
    }
    return { node: out, texts };
  };

  const result = visit(tree).node;
  return { tree: found.length > 0 ? result : tree, found };
}
