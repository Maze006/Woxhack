import { describe, expect, it } from 'vitest';
import { parseDot } from './parseDot';
import { parseJflap } from './parseJflap';
import { parseText } from './parseText';
import { ABC_EPSILON_JFF, DIV3_DOT, ENDS_01_TEXT } from './samples';
import { simulate, tokenizeInput } from './simulate';

const div3 = parseDot(DIV3_DOT).automaton;
const abc = parseJflap(ABC_EPSILON_JFF).automaton;
const run = (a: typeof div3, s: string) => simulate(a, tokenizeInput(s, ['0', '1', 'a', 'b', 'c']));

describe('div-by-3 DFA', () => {
  it.each(['0', '11', '110', '1001'])('accepts %s', (s) => {
    expect(run(div3, s).accepted).toBe(true);
  });

  it.each(['1', '10', '100'])('rejects %s', (s) => {
    expect(run(div3, s).accepted).toBe(false);
  });

  it('agrees with n mod 3 for every number up to 200', () => {
    for (let n = 0; n <= 200; n++) {
      expect(run(div3, n.toString(2)).accepted, String(n)).toBe(n % 3 === 0);
    }
  });

  it('records each step and speaks it', () => {
    const r = run(div3, '110');
    expect(r.initial).toEqual(['q0']);
    expect(r.startText).toBe('start at q0');
    expect(r.steps.map((s) => [s.symbol, s.before, s.after])).toEqual([
      ['1', ['q0'], ['q1']],
      ['1', ['q1'], ['q0']],
      ['0', ['q0'], ['q0']],
    ]);
    expect(r.steps[0].text).toBe('read one: from q0 to q1');
    expect(r.steps[0].moves).toEqual([{ from: 'q0', to: 'q1', symbol: '1' }]);
    expect(r.reason).toBe('accepted: ended in q0, which is accepting');
    expect(run(div3, '10').reason).toBe('rejected: ended in q2, which is not accepting');
  });
});

describe('NFA with epsilon moves', () => {
  it('starts in the epsilon-closure of the start state', () => {
    const r = simulate(abc, []);
    expect(r.initial).toEqual(['q0', 'q1', 'q2']);
    expect(r.initialMoves).toEqual([
      { from: 'q0', to: 'q1', symbol: null },
      { from: 'q1', to: 'q2', symbol: null },
    ]);
    expect(r.accepted).toBe(true);
    expect(r.startText).toBe('start at q0, and by epsilon moves also at q1 and q2');
  });

  it('follows state sets through epsilon-closures', () => {
    const r = simulate(abc, ['a', 'b', 'b', 'c']);
    expect(r.steps.map((s) => s.after)).toEqual([
      ['q0', 'q1', 'q2'],
      ['q1', 'q2'],
      ['q1', 'q2'],
      ['q2'],
    ]);
    expect(r.accepted).toBe(true);
    expect(r.steps[1].text).toBe('read b: from states q0, q1 and q2 to states q1 and q2');
    expect(r.reason).toBe('accepted: ended in q2, which is accepting');
  });

  it('gets stuck when no state in the set can move', () => {
    const r = simulate(abc, ['b', 'a', 'c']);
    expect(r.accepted).toBe(false);
    expect(r.steps).toHaveLength(2);
    expect(r.stuck).toEqual({ index: 1, symbol: 'a', from: ['q1', 'q2'], unknownSymbol: false });
    expect(r.reason).toBe('rejected: stuck: no transition from q1 or q2 on ay');
  });

  it('accepts a*b*c* and rejects anything out of order', () => {
    for (const s of ['', 'a', 'aaa', 'bc', 'abc', 'aabbcc', 'c']) expect(simulate(abc, [...s]).accepted, s).toBe(true);
    for (const s of ['ba', 'cb', 'abca', 'aca']) expect(simulate(abc, [...s]).accepted, s).toBe(false);
  });

  it('reports a set of final states with the accepting one named', () => {
    const nfa = parseText('start: s\naccept: f\ns --1--> s\ns --1--> f').automaton;
    expect(simulate(nfa, ['1']).reason).toBe('accepted: ended in s and f, and f is accepting');
    const nfa2 = parseText('start: s\naccept: f\ns --1--> a\ns --1--> b\nb --1--> f').automaton;
    expect(simulate(nfa2, ['1']).reason).toBe('rejected: ended in a and b, none of which is accepting');
  });
});

describe('incomplete DFA and tokenising', () => {
  it('explains a stuck DFA', () => {
    const a = parseText(ENDS_01_TEXT).automaton;
    const r = simulate(a, tokenizeInput('01101', ['0', '1']));
    expect(r.accepted).toBe(false);
    expect(r.reason).toBe('rejected: stuck: no transition from q2 on one');
    expect(r.steps[2].text).toBe('read one: stuck, no transition from q2 on one');
    expect(simulate(a, ['0', '1']).accepted).toBe(true);
  });

  it('flags a symbol outside the alphabet', () => {
    const r = simulate(div3, ['1', '2']);
    expect(r.reason).toBe('rejected: stuck: no transition from q1 on two; two is not in the alphabet');
  });

  it('tokenises with or without separators, and longest-first for long symbols', () => {
    expect(tokenizeInput('1101', ['0', '1'])).toEqual(['1', '1', '0', '1']);
    expect(tokenizeInput(' 1 1, 0 ', ['0', '1'])).toEqual(['1', '1', '0']);
    expect(tokenizeInput('coincoinpush', ['coin', 'push'])).toEqual(['coin', 'coin', 'push']);
    expect(tokenizeInput('ε', ['0'])).toEqual([]);
    expect(tokenizeInput('', ['0'])).toEqual([]);
  });
});
