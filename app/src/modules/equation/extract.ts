/**
 * Input handling: find the equations in what the user gave us.
 * Pure string work (no MathJax/SRE), so it is cheap and easy to test.
 */
import { ParseError, type ModuleInput } from '../../core/module';
import { looksLikeFormula } from './plain';

export interface EquationSource {
  kind: 'latex' | 'mathml';
  /** LaTeX without delimiters, or a <math> element. */
  text: string;
  /** 1-based line where it starts in the input. */
  line: number;
}

export interface Extracted {
  /** 'single': the whole input is one equation. 'list': text with several equations. */
  mode: 'single' | 'list';
  items: EquationSource[];
}

const MULTILINE_ENVS = 'align\\*?|aligned|alignat\\*?|alignedat|gather\\*?|gathered|eqnarray\\*?|split|multline\\*?|flalign\\*?';
const DISPLAY_ENVS = `equation\\*?|displaymath|math|${MULTILINE_ENVS}`;

function lineAt(text: string, index: number): number {
  let n = 1;
  for (let i = 0; i < index && i < text.length; i++) if (text[i] === '\n') n++;
  return n;
}

/** Replace code blocks and inline code by spaces (keeping newlines) so `$` inside code is ignored. */
function blankCode(md: string): string {
  const blank = (s: string) => s.replace(/[^\n]/g, ' ');
  return md.replace(/```[\s\S]*?```/g, blank).replace(/~~~[\s\S]*?~~~/g, blank).replace(/`[^`\n]*`/g, blank);
}

/** All delimited equations in Markdown / LaTeX prose, in order. */
export function extractFromMarkdown(md: string): EquationSource[] {
  const text = blankCode(md);
  const found: Array<{ start: number; end: number; tex: string }> = [];
  const taken = (s: number, e: number) => found.some((f) => s < f.end && e > f.start);
  const add = (re: RegExp, group: number) => {
    re.lastIndex = 0;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      const s = m.index;
      const e = s + m[0].length;
      if (!taken(s, e) && m[group].trim()) found.push({ start: s, end: e, tex: m[group].trim() });
    }
  };
  add(new RegExp(`\\\\begin\\{(${DISPLAY_ENVS})\\}[\\s\\S]*?\\\\end\\{\\1\\}`, 'g'), 0);
  add(/\$\$([\s\S]+?)\$\$/g, 1);
  add(/\\\[([\s\S]+?)\\\]/g, 1);
  add(/\\\(([\s\S]+?)\\\)/g, 1);
  // Inline $…$: no space just inside the dollars, closing $ not followed by a digit (so "$5 and $10" is not math).
  add(/(?<![\\$])\$(?!\s)((?:\\\$|[^$\n]|\n(?!\s*\n))+?)(?<!\s)\$(?![\d$])/g, 1);
  found.sort((a, b) => a.start - b.start);
  // A lone symbol in prose ("where $c$ is …") is a mention, not an equation.
  const real = found.filter((f) => !/^\\?[A-Za-z]+(_\{?\w+\}?)?$/.test(f.tex));
  return (real.length > 0 ? real : found).map((f) => ({ kind: 'latex', text: f.tex, line: lineAt(text, f.start) }));
}

function notebookMarkdown(json: string): string {
  let nb: unknown;
  try {
    nb = JSON.parse(json);
  } catch {
    throw new ParseError('This notebook file is not valid JSON, so its cells could not be read.');
  }
  const cells = (nb as { cells?: Array<{ cell_type?: string; source?: string | string[] }> }).cells;
  if (!Array.isArray(cells)) throw new ParseError('This notebook has no cells.');
  return cells
    .filter((c) => c.cell_type === 'markdown')
    .map((c) => (Array.isArray(c.source) ? c.source.join('') : (c.source ?? '')))
    .join('\n\n');
}

function isNotebook(input: ModuleInput): boolean {
  if (input.filename?.toLowerCase().endsWith('.ipynb')) return true;
  const t = input.text.trimStart();
  return t.startsWith('{') && /"cells"\s*:/.test(t) && /"cell_type"/.test(t);
}

const WHOLE_DELIMS: Array<[RegExp, number]> = [
  [/^\$\$([\s\S]+)\$\$$/, 1],
  [/^\\\[([\s\S]+)\\\]$/, 1],
  [/^\\\(([\s\S]+)\\\)$/, 1],
  [/^\$([^$]+)\$$/, 1],
];

/** Split the input into equations. Throws ParseError when there is nothing to read. */
export function extractEquations(input: ModuleInput): Extracted {
  let text = input.text.replace(/^﻿/, '').trim();
  if (!text) throw new ParseError('The input is empty. Paste a LaTeX or MathML equation, or text with equations between dollar signs.');

  if (isNotebook(input)) {
    const md = notebookMarkdown(text);
    const items = extractFromMarkdown(md);
    if (items.length === 0) throw new ParseError('No equations were found in the notebook’s Markdown cells. Equations must be between dollar signs.');
    return { mode: items.length === 1 ? 'single' : 'list', items };
  }

  // MathML
  if (/<math[\s>]/i.test(text)) {
    const blocks = text.match(/<math[\s>][\s\S]*?<\/math>/gi) ?? [];
    if (blocks.length === 0) throw new ParseError('The MathML has a <math> start tag but no matching </math> end tag.');
    const items = blocks.map((b) => ({ kind: 'mathml' as const, text: b, line: lineAt(text, text.indexOf(b)) }));
    return { mode: items.length === 1 ? 'single' : 'list', items };
  }

  // Whole input is one delimited equation.
  for (const [re, g] of WHOLE_DELIMS) {
    const m = re.exec(text);
    if (m && !/\$/.test(m[g].replace(/\\\$/g, ''))) {
      text = m[g].trim();
      return { mode: 'single', items: [{ kind: 'latex', text, line: 1 }] };
    }
  }
  const env = new RegExp(`^\\\\begin\\{(${DISPLAY_ENVS})\\}[\\s\\S]*\\\\end\\{\\1\\}$`).exec(text);
  if (env) return { mode: 'single', items: [{ kind: 'latex', text, line: 1 }] };

  // Prose with delimited equations (Markdown, LaTeX documents).
  if (/\$|\\\[|\\\(|\\begin\{/.test(text)) {
    const items = extractFromMarkdown(text);
    if (items.length > 0) return { mode: items.length === 1 ? 'single' : 'list', items };
  }

  // Bare LaTeX.
  return { mode: 'single', items: [{ kind: 'latex', text, line: 1 }] };
}

// ---------------------------------------------------------------------------
// Multi-line environments
// ---------------------------------------------------------------------------

/** Split on top-level `sep` (not inside braces or nested environments). */
function splitTop(s: string, sep: '\\\\' | '&'): string[] {
  const out: string[] = [];
  let depth = 0;
  let envDepth = 0;
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    if (s.startsWith('\\begin{', i)) envDepth++;
    if (s.startsWith('\\end{', i)) envDepth--;
    const ch = s[i];
    if (ch === '\\' && sep === '&' && (s[i + 1] === '&' || s[i + 1] === '\\')) {
      cur += ch + s[i + 1];
      i++;
      continue;
    }
    if (ch === '\\' && sep === '\\\\' && s[i + 1] !== '\\') {
      cur += ch + (s[i + 1] ?? '');
      i++;
      continue;
    }
    if (ch === '{') depth++;
    if (ch === '}') depth--;
    if (depth === 0 && envDepth === 0 && s.startsWith(sep, i)) {
      out.push(cur);
      cur = '';
      i += sep.length - 1;
      if (sep === '\\\\') {
        const opt = /^\s*\[[^\]]*\]/.exec(s.slice(i + 1)); // \\[2pt]
        if (opt) i += opt[0].length;
      }
      continue;
    }
    cur += ch;
  }
  out.push(cur);
  return out;
}

/**
 * If the LaTeX is a multi-line environment (align, aligned, gather, eqnarray, split, …),
 * return its lines without alignment marks, labels or tags; otherwise null.
 */
export function splitMultiline(latex: string): string[] | null {
  let s = latex.trim();
  const eq = /^\\begin\{(equation\*?|displaymath)\}([\s\S]*)\\end\{\1\}$/.exec(s);
  if (eq) s = eq[2].trim();
  const m = new RegExp(`^\\\\begin\\{(${MULTILINE_ENVS})\\}(\\{\\d+\\})?([\\s\\S]*)\\\\end\\{\\1\\}$`).exec(s);
  if (!m) return null;
  const lines = splitTop(m[3], '\\\\')
    .map((l) =>
      splitTop(l, '&')
        .join('')
        .replace(/\\(label|tag\*?)\{[^}]*\}/g, '')
        .replace(/\\(nonumber|notag)\b/g, '')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter((l) => l.length > 0);
  return lines;
}

/** Strip a bare `equation` wrapper so MathJax sees just the formula. */
export function unwrapEquationEnv(latex: string): string {
  const eq = /^\s*\\begin\{(equation\*?|displaymath|math)\}([\s\S]*)\\end\{\1\}\s*$/.exec(latex);
  const body = eq ? eq[2] : latex;
  return body.replace(/\\(label|tag\*?)\{[^}]*\}/g, '').replace(/\\(nonumber|notag)\b/g, '').trim();
}

// ---------------------------------------------------------------------------
// Detection
// ---------------------------------------------------------------------------

/** How confident we are that this input is math (see StemModule.detect). Never throws. */
export function detectScore(input: ModuleInput): number {
  const text = (input.text ?? '').trim();
  if (!text) return 0;
  if (isNotebook(input)) return /\$/.test(text) ? 0.9 : 0.3;
  if (/<math[\s>]/i.test(text)) return 0.95;
  if (new RegExp(`\\\\begin\\{(${DISPLAY_ENVS})\\}`).test(text)) return 0.95;
  // Other modules' formats: DOT, SPICE, CSV, state tables.
  if (/^\s*(strict\s+)?(di)?graph\b/i.test(text) || /^\s*\.title\b/im.test(text) || /-->|->\s*\w+\s*\[/.test(text)) return 0.05;
  if (/\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)/.test(text)) return 0.85;
  if (/(?<![\\$])\$(?!\s)[^$\n]*?\\?[a-zA-Z^_=+][^$\n]*?(?<!\s)\$(?!\d)/.test(text)) return 0.8;
  if (/\\(frac|sqrt|int|sum|prod|lim|alpha|beta|gamma|theta|pi|sigma|mu|lambda|partial|nabla|cdot|times|pm|left|right|mathbf|vec|hat|sin|cos|tan|log|ln|infty|le|ge|neq|approx)\b/.test(text)) return 0.85;
  const lines = text.split('\n').length;
  if (lines <= 3 && /[=<>]/.test(text) && /[a-zA-Z]/.test(text) && !/,\s*\d/.test(text) && (/[\^_]/.test(text) || text.length < 60)) return 0.5;
  if (lines <= 3 && !/,\s*\d/.test(text) && looksLikeFormula(text)) return 0.45;
  return 0.05;
}
