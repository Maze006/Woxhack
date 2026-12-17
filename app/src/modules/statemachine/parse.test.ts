import { describe, expect, it } from 'vitest';
import { ParseError } from '../../core/module';
import { detect, parseAutomatonInput } from './parse';
import { parseDot } from './parseDot';
import { parseJflap } from './parseJflap';
import { parseText } from './parseText';
import { ABC_EPSILON_JFF, DIV3_DOT, ENDS_01_TEXT } from './samples';

function catchError(fn: () => unknown): ParseError {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(ParseError);
    return e as ParseError;
  }
  throw new Error('expected a ParseError');
}

describe('DOT parser', () => {
  it('reads the div-by-3 sample', () => {
    const { automaton: a } = parseDot(DIV3_DOT);
    expect(a.states).toEqual(['q0', 'q1', 'q2']);
    expect(a.start).toBe('q0');
    expect(a.accept).toEqual(['q0']);
    expect(a.transitions).toHaveLength(6);
    expect(a.transitions).toContainEqual({ from: 'q1', to: 'q2', symbol: '0' });
    expect(a.format).toBe('dot');
  });

  it('splits comma labels and recognises every epsilon spelling', () => {
    const { automaton: a } = parseDot(`digraph {
      s [shape=point]; s -> A;
      A -> B [label="0,1"];
      B -> C [label="ε"]; C -> D [label=eps]; D -> E [label="epsilon"]; E -> F [label="λ"];
      F [shape=doublecircle];
    }`);
    expect(a.transitions.filter((t) => t.from === 'A').map((t) => t.symbol)).toEqual(['0', '1']);
    expect(a.transitions.filter((t) => t.symbol === null)).toHaveLength(4);
  });

  it('finds the start state from style=invis, __start, qi and start=true', () => {
    expect(parseDot('digraph { x [style=invis]; x -> a; a -> a [label=1]; }').automaton.start).toBe('a');
    expect(parseDot('digraph { __start -> b; b -> b [label=1]; }').automaton.start).toBe('b');
    expect(parseDot('digraph { qi -> c; c -> c [label=1]; }').automaton.start).toBe('c');
    const viaAttr = parseDot('digraph { d [start=true]; d -> e [label=1]; }').automaton;
    expect(viaAttr.start).toBe('d');
    expect(viaAttr.states).toEqual(['d', 'e']);
  });

  it('keeps a real state called "start" when its edges carry symbols', () => {
    const { automaton: a } = parseDot('digraph { p [shape=point]; p -> start; start -> end [label=a]; }');
    expect(a.states).toEqual(['start', 'end']);
    expect(a.start).toBe('start');
  });

  // A node takes the defaults in force where it is first mentioned (Graphviz semantics).
  it('applies node defaults in order, inside subgraphs, and handles chains and {a b} targets', () => {
    const { automaton: a } = parseDot(`digraph {
      rankdir=LR;
      node [shape=doublecircle]; q2; q3;
      node [shape=circle];
      __start [shape=point]; __start -> q0; q1;
      subgraph cluster_x { node [shape=doublecircle]; q4; q0 -> q1 -> q2 [label=a]; }
      q5;
      q1 -> {q3 q4} [label=b];
    }`);
    expect(a.accept.sort()).toEqual(['q2', 'q3', 'q4']);
    expect(a.states).toContain('q5');
    expect(a.transitions).toContainEqual({ from: 'q0', to: 'q1', symbol: 'a' });
    expect(a.transitions).toContainEqual({ from: 'q1', to: 'q2', symbol: 'a' });
    expect(a.transitions).toContainEqual({ from: 'q1', to: 'q3', symbol: 'b' });
    expect(a.transitions).toContainEqual({ from: 'q1', to: 'q4', symbol: 'b' });
  });

  it('applies edge defaults', () => {
    const { automaton: a } = parseDot('digraph { i [shape=point]; i -> a; edge [label="x"]; a -> b; b -> a [label=y]; }');
    expect(a.transitions).toEqual([
      { from: 'a', to: 'b', symbol: 'x' },
      { from: 'b', to: 'a', symbol: 'y' },
    ]);
  });

  it('uses node labels as state names', () => {
    const { automaton: a } = parseDot('digraph { i [shape=point]; i -> n0; n0 [label="Even"]; n1 [label="Odd"]; n0 -> n1 [label=1]; }');
    expect(a.states).toEqual(['Even', 'Odd']);
    expect(a.start).toBe('Even');
  });

  it('reports syntax errors with a line number', () => {
    const e = catchError(() => parseDot('digraph {\n  a -> b [label=1];\n  b -> ;\n}'));
    expect(e.line).toBe(3);
    expect(e.message).toMatch(/line 3/);
  });

  it('rejects a missing start state, several start states, undirected graphs and unlabelled edges', () => {
    expect(catchError(() => parseDot('digraph { a -> b [label=1]; }')).message).toMatch(/No start state/);
    expect(catchError(() => parseDot('digraph { a [start=true]; b [start=true]; a -> b [label=1]; }')).message).toMatch(
      /2 start states/,
    );
    expect(catchError(() => parseDot('graph { a -- b; }')).message).toMatch(/undirected/);
    const e = catchError(() => parseDot('digraph {\n  i [shape=point]; i -> a;\n  a -> b;\n}'));
    expect(e.message).toMatch(/no input symbol/);
    expect(e.line).toBe(3);
  });
});

describe('JFLAP parser', () => {
  it('reads the epsilon-NFA sample (child elements, empty read = epsilon)', () => {
    const { automaton: a } = parseJflap(ABC_EPSILON_JFF);
    expect(a.states).toEqual(['q0', 'q1', 'q2']);
    expect(a.start).toBe('q0');
    expect(a.accept).toEqual(['q2']);
    expect(a.transitions).toContainEqual({ from: 'q0', to: 'q1', symbol: null });
    expect(a.transitions).toContainEqual({ from: 'q2', to: 'q2', symbol: 'c' });
    expect(a.format).toBe('jflap');
  });

  it('accepts from/to/read as attributes and names states without a name', () => {
    const { automaton: a } = parseJflap(`<structure><type>fa</type><automaton>
      <state id="7"><initial/><final/></state><state id="8" name="B"/>
      <transition from="7" to="8" read="x"/><transition from="8" to="7" read=""/>
    </automaton></structure>`);
    expect(a.states).toEqual(['q7', 'B']);
    expect(a.accept).toEqual(['q7']);
    expect(a.transitions).toEqual([
      { from: 'q7', to: 'B', symbol: 'x' },
      { from: 'B', to: 'q7', symbol: null },
    ]);
  });

  it('rejects malformed XML, other JFLAP types, no initial state and unknown state ids', () => {
    expect(catchError(() => parseJflap('<structure><type>fa</type><automaton><state id="0">')).message).toMatch(/not well-formed/);
    expect(catchError(() => parseJflap('<structure><type>pda</type></structure>')).message).toMatch(/pushdown automaton/);
    expect(catchError(() => parseJflap('<structure><type>fa</type><automaton><state id="0"/></automaton></structure>')).message).toMatch(
      /No initial state/,
    );
    expect(
      catchError(() =>
        parseJflap(
          '<structure><type>fa</type><automaton><state id="0"><initial/></state><transition><from>0</from><to>9</to><read>a</read></transition></automaton></structure>',
        ),
      ).message,
    ).toMatch(/state id 9/);
  });
});

describe('text parser', () => {
  it('reads the ends-in-01 sample with comments', () => {
    const { automaton: a } = parseText(ENDS_01_TEXT);
    expect(a.states).toEqual(['q0', 'q1', 'q2']);
    expect(a.start).toBe('q0');
    expect(a.accept).toEqual(['q2']);
    expect(a.transitions).toHaveLength(5);
  });

  it('reads the format from the spec, including comma lists, epsilon and trailing comments', () => {
    const { automaton: a } = parseText(`start: q0
accept: q0, q2
q0 --1--> q1   # one
q0 --0,1--> q2
q1 --ε--> q2
q2--a-->q2`);
    expect(a.accept).toEqual(['q0', 'q2']);
    expect(a.transitions).toEqual([
      { from: 'q0', to: 'q1', symbol: '1' },
      { from: 'q0', to: 'q2', symbol: '0' },
      { from: 'q0', to: 'q2', symbol: '1' },
      { from: 'q1', to: 'q2', symbol: null },
      { from: 'q2', to: 'q2', symbol: 'a' },
    ]);
  });

  it('supports states: and alphabet: declarations', () => {
    const { automaton: a } = parseText('states: q0, q1, q9\nalphabet: 0, 1, 2\nstart: q0\naccept: q1\nq0 --0--> q1');
    expect(a.states).toEqual(['q0', 'q1', 'q9']);
    expect(a.declaredAlphabet).toEqual(['0', '1', '2']);
  });

  it('reports bad lines with their line number', () => {
    const e = catchError(() => parseText('start: q0\naccept: q1\nq0 -> q1\n'));
    expect(e.line).toBe(3);
    expect(e.message).toMatch(/Line 3/);
    expect(catchError(() => parseText('accept: q1\nq0 --1--> q1')).message).toMatch(/No start state/);
    expect(catchError(() => parseText('start: q0\nstart: q1\nq0 --1--> q1')).line).toBe(2);
    expect(catchError(() => parseText('states: q0\nstart: q0\nq0 --1--> q7')).line).toBe(3);
  });
});

describe('detect and dispatch', () => {
  it('recognises the three formats', () => {
    expect(detect({ text: DIV3_DOT })).toBeGreaterThanOrEqual(0.9);
    expect(detect({ text: ABC_EPSILON_JFF })).toBeGreaterThanOrEqual(0.9);
    expect(detect({ text: ENDS_01_TEXT })).toBeGreaterThanOrEqual(0.9);
    expect(detect({ text: 'q0 --1--> q1\nq1 --0--> q0' })).toBeGreaterThanOrEqual(0.5);
    expect(detect({ text: 'anything', filename: 'm.fsm' })).toBe(1);
    expect(detect({ text: 'anything', filename: 'm.GV' })).toBe(1);
  });

  it('does not steal CSV, LaTeX, SPICE, MathML or Mermaid', () => {
    const others = [
      'x,y\n0,1\n1,2.5\n2,4',
      'time,temp_a,temp_b\n0,20,21\n1,22,20',
      '\\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}',
      'f(x) \\to \\infty \\text{ as } x \\to 0',
      '* RC low-pass\nV1 in 0 5\nR1 in out 10k\nC1 out 0 100n\n.end',
      '.title divider\nR1 1 2 1k\nR2 2 0 1k',
      '<math><mi>x</mi></math>',
      'graph LR\nA --> B\nB -->|yes| C',
      'Just some prose about state machines.',
    ];
    for (const text of others) expect(detect({ text }), text).toBeLessThan(0.3);
  });

  it('dispatches by extension and content', () => {
    expect(parseAutomatonInput({ text: DIV3_DOT }).automaton.format).toBe('dot');
    expect(parseAutomatonInput({ text: ABC_EPSILON_JFF }).automaton.format).toBe('jflap');
    expect(parseAutomatonInput({ text: ENDS_01_TEXT }).automaton.format).toBe('text');
    expect(() => parseAutomatonInput({ text: '   ' })).toThrow(ParseError);
    expect(catchError(() => parseAutomatonInput({ text: 'hello world' })).line).toBe(1);
  });
});
