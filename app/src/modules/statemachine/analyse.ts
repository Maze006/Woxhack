/**
 * Pure analysis of a finite automaton. Every fact here is computed exactly; nothing is guessed.
 */
import { alphabetOf, compareSymbols } from './model';
import type { Automaton, Sym } from './model';

export type NondeterminismReason =
  | { kind: 'epsilon'; from: string; to: string }
  | { kind: 'multiple'; from: string; symbol: string; targets: string[] };

export interface SelfLoop {
  state: string;
  symbols: Sym[];
}

export interface LanguageFacts {
  /** ε-closure of the start state contains an accepting state. */
  acceptsEmpty: boolean;
  /** Accepting states reached from the start by ε-moves alone (incl. the start itself). */
  emptyWitness: string[];
  /** No accepting state is reachable from the start: the machine accepts nothing. */
  emptyLanguage: boolean;
  /** Infinitely many accepted strings (a symbol-reading cycle lies on an accepting path). */
  infinite: boolean;
  /** Shortest accepted string (shortlex-first), or null if none / not computed. */
  shortestAccepted: string[] | null;
  /** Accepts every string over its alphabet; null when the check was too large to run. */
  universal: boolean | null;
}

export interface Analysis {
  states: string[];
  start: string;
  accept: string[];
  alphabet: string[];
  hasEpsilon: boolean;
  deterministic: boolean;
  nondeterminism: NondeterminismReason[];
  /** For a DFA: true when every state has a move on every symbol. For an NFA: always false-y in the UI. */
  complete: boolean;
  missing: Array<{ state: string; symbol: string }>;
  unreachable: string[];
  /** Non-accepting states from which no accepting state can be reached. */
  dead: string[];
  /** Dead states whose every move (at least one) loops back to themselves. */
  trap: string[];
  selfLoops: SelfLoop[];
  /** All strongly connected components, each sorted by state order, listed by first state. */
  sccs: string[][];
  /** SCCs with more than one state. */
  cycles: string[][];
  language: LanguageFacts;
  warnings: string[];
}

/** Subset exploration stops after this many state sets (keeps huge NFAs fast). */
const SUBSET_LIMIT = 5000;

export interface Graph {
  out: Map<string, Array<{ to: string; symbol: Sym }>>;
  inc: Map<string, Array<{ from: string; symbol: Sym }>>;
}

export function buildGraph(a: Automaton): Graph {
  const out = new Map<string, Array<{ to: string; symbol: Sym }>>();
  const inc = new Map<string, Array<{ from: string; symbol: Sym }>>();
  for (const s of a.states) {
    out.set(s, []);
    inc.set(s, []);
  }
  for (const t of a.transitions) {
    out.get(t.from)?.push({ to: t.to, symbol: t.symbol });
    inc.get(t.to)?.push({ from: t.from, symbol: t.symbol });
  }
  return { out, inc };
}

/** States reachable from `from` following edges (forward or backward) of any symbol, incl. ε. */
function reachableFrom(from: string[], next: (s: string) => string[]): Set<string> {
  const seen = new Set(from);
  const queue = [...from];
  while (queue.length) {
    const s = queue.shift() as string;
    for (const n of next(s)) {
      if (!seen.has(n)) {
        seen.add(n);
        queue.push(n);
      }
    }
  }
  return seen;
}

/** ε-closure of a set of states, returned in automaton state order. */
export function epsilonClosureOf(a: Automaton, g: Graph, states: Iterable<string>): string[] {
  const set = reachableFrom([...states], (s) => (g.out.get(s) ?? []).filter((e) => e.symbol === null).map((e) => e.to));
  return a.states.filter((s) => set.has(s));
}

/** Set of states after reading `symbol` from `states` (then ε-closed). */
export function stepSet(a: Automaton, g: Graph, states: string[], symbol: string): string[] {
  const next = new Set<string>();
  for (const s of states) for (const e of g.out.get(s) ?? []) if (e.symbol === symbol) next.add(e.to);
  return epsilonClosureOf(a, g, next);
}

/** Tarjan's algorithm (iterative). Returns SCCs, each sorted by state order, sorted by first state. */
export function stronglyConnected(a: Automaton, g: Graph): string[][] {
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const result: string[][] = [];
  let counter = 0;

  for (const root of a.states) {
    if (index.has(root)) continue;
    const work: Array<{ v: string; i: number }> = [{ v: root, i: 0 }];
    index.set(root, counter);
    low.set(root, counter);
    counter++;
    stack.push(root);
    onStack.add(root);
    while (work.length) {
      const frame = work[work.length - 1];
      const succ = g.out.get(frame.v) ?? [];
      if (frame.i < succ.length) {
        const w = succ[frame.i].to;
        frame.i++;
        if (!index.has(w)) {
          index.set(w, counter);
          low.set(w, counter);
          counter++;
          stack.push(w);
          onStack.add(w);
          work.push({ v: w, i: 0 });
        } else if (onStack.has(w)) {
          low.set(frame.v, Math.min(low.get(frame.v) as number, index.get(w) as number));
        }
      } else {
        work.pop();
        if (work.length) {
          const parent = work[work.length - 1].v;
          low.set(parent, Math.min(low.get(parent) as number, low.get(frame.v) as number));
        }
        if (low.get(frame.v) === index.get(frame.v)) {
          const comp: string[] = [];
          let w: string;
          do {
            w = stack.pop() as string;
            onStack.delete(w);
            comp.push(w);
          } while (w !== frame.v);
          result.push(comp);
        }
      }
    }
  }
  const pos = new Map(a.states.map((s, i) => [s, i]));
  const byPos = (x: string, y: string) => (pos.get(x) as number) - (pos.get(y) as number);
  for (const c of result) c.sort(byPos);
  result.sort((x, y) => byPos(x[0], y[0]));
  return result;
}

function languageFacts(a: Automaton, g: Graph, alphabet: string[], reach: Set<string>, coreach: Set<string>): LanguageFacts {
  const accept = new Set(a.accept);
  const startClosure = epsilonClosureOf(a, g, [a.start]);
  const emptyWitness = startClosure.filter((s) => accept.has(s));
  const acceptsEmpty = emptyWitness.length > 0;
  const emptyLanguage = ![...reach].some((s) => accept.has(s));

  // Infinite: among useful states (reachable and co-reachable), a cycle that reads a symbol.
  const useful = new Set([...reach].filter((s) => coreach.has(s)));
  let infinite = false;
  if (useful.size > 0) {
    const sub: Automaton = {
      ...a,
      states: a.states.filter((s) => useful.has(s)),
      transitions: a.transitions.filter((t) => useful.has(t.from) && useful.has(t.to)),
    };
    const sg = buildGraph(sub);
    const compOf = new Map<string, number>();
    stronglyConnected(sub, sg).forEach((c, i) => c.forEach((s) => compOf.set(s, i)));
    infinite = sub.transitions.some((t) => t.symbol !== null && compOf.get(t.from) === compOf.get(t.to));
  }

  // Subset exploration (breadth-first, symbols in order) gives the shortlex-shortest accepted
  // string, and decides universality exactly.
  let shortestAccepted: string[] | null = null;
  let universal: boolean | null = null;
  if (!emptyLanguage) {
    const key = (set: string[]) => set.join('\u0000');
    const seen = new Set<string>([key(startClosure)]);
    const queue: Array<{ set: string[]; word: string[] }> = [{ set: startClosure, word: [] }];
    let everyAccepts = alphabet.length > 0;
    let aborted = false;
    while (queue.length) {
      const { set, word } = queue.shift() as { set: string[]; word: string[] };
      const accepting = set.some((s) => accept.has(s));
      if (accepting && shortestAccepted === null) shortestAccepted = word;
      if (!accepting) everyAccepts = false;
      for (const sym of alphabet) {
        const next = stepSet(a, g, set, sym);
        if (next.length === 0) {
          everyAccepts = false;
          continue;
        }
        const k = key(next);
        if (seen.has(k)) continue;
        if (seen.size >= SUBSET_LIMIT) {
          aborted = true;
          break;
        }
        seen.add(k);
        queue.push({ set: next, word: [...word, sym] });
      }
      if (aborted) break;
    }
    universal = aborted ? null : everyAccepts;
  } else {
    universal = false;
  }

  return { acceptsEmpty, emptyWitness, emptyLanguage, infinite, shortestAccepted, universal };
}

export function analyse(a: Automaton): Analysis {
  const g = buildGraph(a);
  const alphabet = alphabetOf(a);
  const acceptSet = new Set(a.accept);
  const warnings: string[] = [];

  // Determinism.
  const nondeterminism: NondeterminismReason[] = [];
  for (const s of a.states) {
    const outs = g.out.get(s) ?? [];
    for (const e of outs) if (e.symbol === null) nondeterminism.push({ kind: 'epsilon', from: s, to: e.to });
    const bySym = new Map<string, string[]>();
    for (const e of outs) {
      if (e.symbol === null) continue;
      const list = bySym.get(e.symbol) ?? [];
      if (!list.includes(e.to)) list.push(e.to);
      bySym.set(e.symbol, list);
    }
    for (const sym of [...bySym.keys()].sort(compareSymbols)) {
      const targets = bySym.get(sym) as string[];
      if (targets.length > 1) {
        nondeterminism.push({ kind: 'multiple', from: s, symbol: sym, targets: a.states.filter((x) => targets.includes(x)) });
      }
    }
  }
  const hasEpsilon = a.transitions.some((t) => t.symbol === null);
  const deterministic = nondeterminism.length === 0;

  // Completeness: every (state, symbol) has a move.
  const missing: Array<{ state: string; symbol: string }> = [];
  for (const s of a.states) {
    const syms = new Set((g.out.get(s) ?? []).map((e) => e.symbol));
    for (const sym of alphabet) if (!syms.has(sym)) missing.push({ state: s, symbol: sym });
  }
  const complete = missing.length === 0;

  // Reachability.
  const reach = reachableFrom([a.start], (s) => (g.out.get(s) ?? []).map((e) => e.to));
  const unreachable = a.states.filter((s) => !reach.has(s));
  const coreach = reachableFrom(a.accept, (s) => (g.inc.get(s) ?? []).map((e) => e.from));
  const dead = a.states.filter((s) => !acceptSet.has(s) && !coreach.has(s));
  const trap = dead.filter((s) => {
    const outs = g.out.get(s) ?? [];
    return outs.length > 0 && outs.every((e) => e.to === s);
  });

  // Self-loops.
  const selfLoops: SelfLoop[] = [];
  for (const s of a.states) {
    const syms = (g.out.get(s) ?? []).filter((e) => e.to === s).map((e) => e.symbol);
    if (syms.length) selfLoops.push({ state: s, symbols: [...new Set(syms)].sort(compareSymbols) });
  }

  const sccs = stronglyConnected(a, g);
  const cycles = sccs.filter((c) => c.length > 1);

  const language = languageFacts(a, g, alphabet, reach, coreach);

  if (a.accept.length === 0) warnings.push('There are no accepting states, so this machine rejects every input.');

  return {
    states: a.states,
    start: a.start,
    accept: a.accept,
    alphabet,
    hasEpsilon,
    deterministic,
    nondeterminism,
    complete,
    missing,
    unreachable,
    dead,
    trap,
    selfLoops,
    sccs,
    cycles,
    language,
    warnings,
  };
}
