/**
 * Pure DFA / NFA simulation with ε-closure and state sets. Every step carries the moves taken
 * (for highlighting) and a spoken sentence.
 */
import { buildGraph, epsilonClosureOf } from './analyse';
import type { Graph } from './analyse';
import { alphabetOf, isEpsilonToken } from './model';
import type { Automaton, Sym } from './model';
import { saySymbol, sayState, sayStates } from './speech';

export interface Move {
  from: string;
  to: string;
  symbol: Sym;
}

export interface SimStep {
  /** 0-based position in the input. */
  index: number;
  symbol: string;
  /** Active states before reading (already ε-closed). */
  before: string[];
  /** Active states after reading and following ε-moves; [] when stuck. */
  after: string[];
  /** Symbol moves taken, then the ε-moves followed. */
  moves: Move[];
  /** Spoken: "read one: from q0 to q1". */
  text: string;
}

export interface SimResult {
  input: string[];
  /** ε-closure of the start state. */
  initial: string[];
  initialMoves: Move[];
  /** Spoken: "start at q0". */
  startText: string;
  steps: SimStep[];
  accepted: boolean;
  /** States active at the end ([] when stuck). */
  final: string[];
  stuck: { index: number; symbol: string; from: string[]; unknownSymbol: boolean } | null;
  /** Spoken: "accepted: ended in q0, which is accepting" / "rejected: stuck: no transition from q2 on one". */
  reason: string;
}

/**
 * Split typed input into symbols. Spaces or commas separate symbols when present; otherwise
 * single-character alphabets split per character, and longer symbols match longest first.
 * ε words are dropped (they read nothing).
 */
export function tokenizeInput(text: string, alphabet: string[]): string[] {
  const t = text.trim();
  if (!t) return [];
  let tokens: string[];
  if (/[\s,]/.test(t)) {
    tokens = t.split(/[\s,]+/).filter(Boolean);
  } else if (alphabet.every((s) => [...s].length === 1)) {
    tokens = [...t];
  } else {
    const byLength = [...alphabet].sort((x, y) => y.length - x.length);
    tokens = [];
    let i = 0;
    while (i < t.length) {
      const sym = byLength.find((s) => s.length > 0 && t.startsWith(s, i));
      const piece = sym ?? String.fromCodePoint(t.codePointAt(i) as number);
      tokens.push(piece);
      i += piece.length;
    }
  }
  return tokens.filter((x) => !isEpsilonToken(x));
}

/** ε-moves followed inside a closure (for highlighting). */
function epsilonMoves(g: Graph, closure: string[]): Move[] {
  const inSet = new Set(closure);
  const moves: Move[] = [];
  for (const s of closure) {
    for (const e of g.out.get(s) ?? []) if (e.symbol === null && inSet.has(e.to) && e.to !== s) moves.push({ from: s, to: e.to, symbol: null });
  }
  return moves;
}

function sayStateSet(states: string[]): string {
  return states.length === 1 ? sayState(states[0]) : `states ${sayStates(states)}`;
}

function startSentence(a: Automaton, initial: string[]): string {
  if (initial.length === 1) return `start at ${sayState(a.start)}`;
  const others = initial.filter((s) => s !== a.start);
  return `start at ${sayState(a.start)}, and by epsilon moves also at ${sayStates(others)}`;
}

export function simulate(a: Automaton, input: string[]): SimResult {
  const g = buildGraph(a);
  const alphabet = new Set(alphabetOf(a));
  const acceptSet = new Set(a.accept);

  const initial = epsilonClosureOf(a, g, [a.start]);
  const initialMoves = epsilonMoves(g, initial);
  const steps: SimStep[] = [];
  let current = initial;
  let stuck: SimResult['stuck'] = null;

  for (let i = 0; i < input.length; i++) {
    const symbol = input[i];
    const symbolMoves: Move[] = [];
    const reached = new Set<string>();
    for (const s of current) {
      for (const e of g.out.get(s) ?? []) {
        if (e.symbol === symbol) {
          symbolMoves.push({ from: s, to: e.to, symbol });
          reached.add(e.to);
        }
      }
    }
    const after = epsilonClosureOf(a, g, reached);
    const moves = [...symbolMoves, ...epsilonMoves(g, after)];
    const said = saySymbol(symbol);
    let text: string;
    if (after.length === 0) {
      text = `read ${said}: stuck, no transition from ${sayStates(current, 'or')} on ${said}`;
    } else {
      text = `read ${said}: from ${sayStateSet(current)} to ${sayStateSet(after)}`;
    }
    steps.push({ index: i, symbol, before: current, after, moves, text });
    if (after.length === 0) {
      stuck = { index: i, symbol, from: current, unknownSymbol: !alphabet.has(symbol) };
      current = [];
      break;
    }
    current = after;
  }

  const acceptingNow = current.filter((s) => acceptSet.has(s));
  const accepted = !stuck && acceptingNow.length > 0;
  let reason: string;
  if (stuck) {
    const said = saySymbol(stuck.symbol);
    reason = `rejected: stuck: no transition from ${sayStates(stuck.from, 'or')} on ${said}`;
    if (stuck.unknownSymbol) reason += `; ${said} is not in the alphabet`;
  } else if (current.length === 1) {
    reason = accepted
      ? `accepted: ended in ${sayState(current[0])}, which is accepting`
      : `rejected: ended in ${sayState(current[0])}, which is not accepting`;
  } else if (accepted) {
    const verb = acceptingNow.length === 1 ? 'is' : 'are';
    reason = `accepted: ended in ${sayStates(current)}, and ${sayStates(acceptingNow)} ${verb} accepting`;
  } else {
    reason = `rejected: ended in ${sayStates(current)}, none of which is accepting`;
  }

  return {
    input,
    initial,
    initialMoves,
    startText: startSentence(a, initial),
    steps,
    accepted,
    final: current,
    stuck,
    reason,
  };
}
