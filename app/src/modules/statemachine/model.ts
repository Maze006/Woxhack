/**
 * The finite-automaton model every parser produces and every other file consumes.
 * Plain JSON (no Sets or Maps) so it can live in `NavNode.meta` and survive structured cloning.
 */

/** `null` is an ε-move (epsilon, lambda): a move that reads no input. */
export type Sym = string | null;

export interface Transition {
  from: string;
  to: string;
  symbol: Sym;
}

export type SourceFormat = 'dot' | 'jflap' | 'text';

export interface Automaton {
  /** State names in order of first appearance in the input. */
  states: string[];
  start: string;
  accept: string[];
  /** One entry per (from, symbol, to); duplicates removed. */
  transitions: Transition[];
  /** Symbols declared by the input even if no transition uses them (text format `alphabet:`). */
  declaredAlphabet?: string[];
  format: SourceFormat;
}

/** Words and characters that mean "no input" (ε-move). Compared case-insensitively. */
const EPSILON_WORDS = new Set(['ε', 'ϵ', 'eps', 'epsilon', 'λ', 'lambda']);

export function isEpsilonToken(token: string): boolean {
  return EPSILON_WORDS.has(token.trim().toLowerCase());
}

/**
 * Split an edge label into symbols: "0,1" → ["0","1"], "ε" → [null], "a, eps" → ["a", null].
 * Empty pieces are dropped; an entirely empty label returns [].
 */
export function splitLabel(label: string): Sym[] {
  const out: Sym[] = [];
  for (const raw of label.split(',')) {
    const t = raw.trim();
    if (!t) continue;
    out.push(isEpsilonToken(t) ? null : t);
  }
  return out;
}

/** Sort key helper: natural order ("2" before "10"), ε first. */
export function compareSymbols(a: Sym, b: Sym): number {
  if (a === b) return 0;
  if (a === null) return -1;
  if (b === null) return 1;
  return a.localeCompare(b, 'en', { numeric: true });
}

/** All symbols used or declared, excluding ε, in natural order. */
export function alphabetOf(a: Automaton): string[] {
  const set = new Set<string>(a.declaredAlphabet ?? []);
  for (const t of a.transitions) if (t.symbol !== null) set.add(t.symbol);
  return [...set].sort((x, y) => compareSymbols(x, y));
}

/** One drawn arrow: every transition between the same ordered pair of states. */
export interface Edge {
  index: number;
  from: string;
  to: string;
  symbols: Sym[];
}

/** Group transitions by (from, to), in order of first appearance. Indices are stable ids. */
export function groupEdges(a: Automaton): Edge[] {
  const byKey = new Map<string, Edge>();
  const edges: Edge[] = [];
  for (const t of a.transitions) {
    const key = JSON.stringify([t.from, t.to]);
    let e = byKey.get(key);
    if (!e) {
      e = { index: edges.length, from: t.from, to: t.to, symbols: [] };
      byKey.set(key, e);
      edges.push(e);
    }
    if (!e.symbols.includes(t.symbol)) e.symbols.push(t.symbol);
  }
  for (const e of edges) e.symbols.sort(compareSymbols);
  return edges;
}

/** Remove duplicate transitions, keeping first-appearance order. */
export function dedupeTransitions(ts: Transition[]): Transition[] {
  const seen = new Set<string>();
  const out: Transition[] = [];
  for (const t of ts) {
    const key = JSON.stringify([t.from, t.symbol, t.to]);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out;
}

/** Ids of the SVG elements drawn by the View (and used as NavNode `highlight`s). */
export const svgIds = {
  state: (stateIndex: number) => `smv-node-${stateIndex}`,
  edge: (edgeIndex: number) => `smv-edge-${edgeIndex}`,
  startArrow: 'smv-start-edge',
};

/** What each parser returns. */
export interface ParseOutput {
  automaton: Automaton;
  warnings: string[];
}

/** Edge label as drawn: "0, 1", "ε". */
export function showSymbolList(syms: Sym[]): string {
  return syms.map((s) => (s === null ? 'ε' : s)).join(', ');
}
