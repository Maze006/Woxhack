/**
 * The simple text format:
 *
 *   # comment
 *   start: q0
 *   accept: q0, q2
 *   states: q0, q1, q2        (optional; declares states, including ones with no transitions)
 *   alphabet: 0, 1            (optional; declares symbols, used by the completeness check)
 *   q0 --1--> q1
 *   q0 --0,1--> q2
 *   q1 --ε--> q2              (ε, eps, epsilon or λ: an epsilon move)
 *
 * A `#` starts a comment at the beginning of a line or after a space.
 */
import { ParseError } from '../../core/module';
import { dedupeTransitions, isEpsilonToken, splitLabel } from './model';
import type { Automaton, ParseOutput, Transition } from './model';

/** `q0 --1--> q1` (spaces optional). Exported so detect() uses the very same rule. */
export const ARROW_LINE = /^(\S+?)\s*--\s*(.+?)\s*-->\s*(\S+)$/;
export const DIRECTIVE_LINE = /^(start|initial|accept|accepting|final|states|alphabet|symbols)\s*:\s*(.*)$/i;

/** Remove a trailing comment: `#` at the start or preceded by whitespace. */
export function stripComment(line: string): string {
  const m = /(^|\s)#/.exec(line);
  return (m ? line.slice(0, m.index) : line).trim();
}

function splitList(s: string): string[] {
  return s
    .split(/[,\s]+/)
    .map((x) => x.trim())
    .filter(Boolean);
}

export function parseText(text: string): ParseOutput {
  const lines = text.split(/\r?\n/);
  let start: { name: string; line: number } | null = null;
  const accept: Array<{ name: string; line: number }> = [];
  let declaredStates: { names: string[]; line: number } | null = null;
  let declaredAlphabet: string[] | undefined;
  const order: string[] = [];
  const seen = new Set<string>();
  const addState = (s: string) => {
    if (!seen.has(s)) {
      seen.add(s);
      order.push(s);
    }
  };
  const transitions: Array<Transition & { line: number }> = [];

  lines.forEach((raw, i) => {
    const lineNo = i + 1;
    const line = stripComment(raw);
    if (!line) return;

    const d = DIRECTIVE_LINE.exec(line);
    if (d) {
      const key = d[1].toLowerCase();
      const items = splitList(d[2]);
      if (key === 'start' || key === 'initial') {
        if (items.length !== 1) {
          throw new ParseError(`Line ${lineNo}: give exactly one start state, for example "start: q0".`, lineNo);
        }
        if (start) throw new ParseError(`Line ${lineNo}: the start state is given twice.`, lineNo);
        start = { name: items[0], line: lineNo };
      } else if (key === 'states') {
        declaredStates = { names: items, line: lineNo };
        items.forEach(addState);
      } else if (key === 'alphabet' || key === 'symbols') {
        if (items.some(isEpsilonToken)) {
          throw new ParseError(`Line ${lineNo}: epsilon is not an input symbol, so leave it out of the alphabet.`, lineNo);
        }
        declaredAlphabet = [...new Set([...(declaredAlphabet ?? []), ...items])];
      } else {
        for (const name of items) accept.push({ name, line: lineNo });
      }
      return;
    }

    const m = ARROW_LINE.exec(line);
    if (m) {
      const [, from, label, to] = m;
      const syms = splitLabel(label);
      if (syms.length === 0) {
        throw new ParseError(`Line ${lineNo}: the arrow from ${from} to ${to} has no input symbol.`, lineNo);
      }
      addState(from);
      addState(to);
      for (const symbol of syms) transitions.push({ from, to, symbol, line: lineNo });
      return;
    }

    const shown = line.length > 40 ? `${line.slice(0, 40)}…` : line;
    throw new ParseError(
      `Line ${lineNo}: could not understand "${shown}". Write transitions like q0 --1--> q1, and the start and accepting states like start: q0 and accept: q2.`,
      lineNo,
    );
  });

  const st = start as { name: string; line: number } | null;
  if (!st) throw new ParseError('No start state. Add a line such as "start: q0".');

  const ds = declaredStates as { names: string[]; line: number } | null;
  if (ds) {
    const known = new Set(ds.names);
    const check = (name: string, line: number) => {
      if (!known.has(name)) {
        throw new ParseError(`Line ${line}: ${name} is not in the states list on line ${ds.line}.`, line);
      }
    };
    check(st.name, st.line);
    for (const a of accept) check(a.name, a.line);
    for (const t of transitions) {
      check(t.from, t.line);
      check(t.to, t.line);
    }
  }
  addState(st.name);
  for (const a of accept) addState(a.name);

  // Start state first in the listing reads naturally; otherwise keep the order of appearance.
  const states = [st.name, ...order.filter((s) => s !== st.name)];

  const automaton: Automaton = {
    states,
    start: st.name,
    accept: [...new Set(accept.map((a) => a.name))],
    transitions: dedupeTransitions(transitions.map(({ from, to, symbol }) => ({ from, to, symbol }))),
    format: 'text',
  };
  if (declaredAlphabet) automaton.declaredAlphabet = declaredAlphabet;
  return { automaton, warnings: [] };
}
