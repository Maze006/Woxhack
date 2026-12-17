import { describe, expect, it } from 'vitest';
import { analyse } from './analyse';
import { parseDot } from './parseDot';
import { parseJflap } from './parseJflap';
import { parseText } from './parseText';
import { ABC_EPSILON_JFF, DIV3_DOT, ENDS_01_TEXT } from './samples';

const fromText = (t: string) => parseText(t).automaton;

describe('analyse: samples', () => {
  it('div-by-3 is a complete, strongly connected DFA that accepts the empty string', () => {
    const an = analyse(parseDot(DIV3_DOT).automaton);
    expect(an.deterministic).toBe(true);
    expect(an.alphabet).toEqual(['0', '1']);
    expect(an.complete).toBe(true);
    expect(an.missing).toEqual([]);
    expect(an.unreachable).toEqual([]);
    expect(an.dead).toEqual([]);
    expect(an.sccs).toEqual([['q0', 'q1', 'q2']]);
    expect(an.selfLoops).toEqual([
      { state: 'q0', symbols: ['0'] },
      { state: 'q2', symbols: ['1'] },
    ]);
    expect(an.language.acceptsEmpty).toBe(true);
    expect(an.language.infinite).toBe(true);
    expect(an.language.universal).toBe(false);
  });

  it('the epsilon-NFA is nondeterministic because of its epsilon moves', () => {
    const an = analyse(parseJflap(ABC_EPSILON_JFF).automaton);
    expect(an.deterministic).toBe(false);
    expect(an.hasEpsilon).toBe(true);
    expect(an.alphabet).toEqual(['a', 'b', 'c']);
    expect(an.nondeterminism).toEqual([
      { kind: 'epsilon', from: 'q0', to: 'q1' },
      { kind: 'epsilon', from: 'q1', to: 'q2' },
    ]);
    expect(an.language.acceptsEmpty).toBe(true);
    expect(an.language.emptyWitness).toEqual(['q2']);
    expect(an.sccs).toEqual([['q0'], ['q1'], ['q2']]);
    expect(an.cycles).toEqual([]);
  });

  it('the ends-in-01 draft is missing exactly q2 on 1', () => {
    const an = analyse(fromText(ENDS_01_TEXT));
    expect(an.deterministic).toBe(true);
    expect(an.complete).toBe(false);
    expect(an.missing).toEqual([{ state: 'q2', symbol: '1' }]);
    expect(an.language.acceptsEmpty).toBe(false);
    expect(an.language.shortestAccepted).toEqual(['0', '1']);
  });
});

describe('analyse: purpose-built cases', () => {
  it('detects several targets for one symbol', () => {
    const an = analyse(fromText('start: p\naccept: r\np --a--> q\np --a--> r\nq --b--> r'));
    expect(an.deterministic).toBe(false);
    expect(an.hasEpsilon).toBe(false);
    expect(an.nondeterminism).toEqual([{ kind: 'multiple', from: 'p', symbol: 'a', targets: ['q', 'r'] }]);
  });

  it('lists missing transitions per state and symbol, using a declared alphabet', () => {
    const an = analyse(fromText('alphabet: 0, 1, 2\nstart: a\naccept: b\na --0,1,2--> b\nb --1--> a'));
    expect(an.missing).toEqual([
      { state: 'b', symbol: '0' },
      { state: 'b', symbol: '2' },
    ]);
  });

  it('finds unreachable, dead and trap states', () => {
    const an = analyse(
      fromText(`start: s
accept: f
s --0--> f
s --1--> d
d --0--> t
t --0,1--> t
f --0,1--> f
x --0--> f
d --1--> s`),
    );
    // d can get back to s and on to f, so it is not dead; t is a trap; x is unreachable.
    expect(an.unreachable).toEqual(['x']);
    expect(an.dead).toEqual(['t']);
    expect(an.trap).toEqual(['t']);
  });

  it('a dead state that is not a trap', () => {
    const an = analyse(fromText('start: s\naccept: f\ns --0--> f\ns --1--> d1\nd1 --1--> d2\nd2 --1--> d1'));
    expect(an.dead).toEqual(['d1', 'd2']);
    expect(an.trap).toEqual([]);
    expect(an.cycles).toEqual([['d1', 'd2']]);
  });

  it('computes strongly connected components with Tarjan', () => {
    const an = analyse(
      fromText(`start: a
accept: e
a --x--> b
b --x--> c
c --x--> a
c --y--> d
d --x--> e
e --x--> d
e --y--> f`),
    );
    expect(an.sccs).toEqual([['a', 'b', 'c'], ['d', 'e'], ['f']]);
    expect(an.cycles).toEqual([
      ['a', 'b', 'c'],
      ['d', 'e'],
    ]);
  });

  it('warns when there are no accepting states', () => {
    const an = analyse(fromText('start: a\na --0--> a'));
    expect(an.warnings[0]).toMatch(/no accepting states/);
    expect(an.language.emptyLanguage).toBe(true);
  });

  it('language facts are exact: finite, universal, empty string via epsilon', () => {
    const finite = analyse(fromText('start: a\naccept: c\na --0--> b\nb --1--> c'));
    expect(finite.language.infinite).toBe(false);
    expect(finite.language.shortestAccepted).toEqual(['0', '1']);

    const universal = analyse(fromText('start: a\naccept: a\na --0,1--> a'));
    expect(universal.language.universal).toBe(true);

    const universal2 = analyse(fromText('start: a\naccept: a, b\na --0--> b\nb --0--> a'));
    expect(universal2.language.universal).toBe(true);
    const gap = analyse(fromText('start: a\naccept: a\nalphabet: 0, 1\na --0--> a'));
    expect(gap.language.universal).toBe(false);

    const viaEps = analyse(fromText('start: a\naccept: c\na --ε--> b\nb --eps--> c\nc --1--> c'));
    expect(viaEps.language.acceptsEmpty).toBe(true);
    expect(viaEps.language.emptyWitness).toEqual(['c']);

    // An epsilon cycle alone does not make the language infinite.
    const epsCycle = analyse(fromText('start: a\naccept: b\na --ε--> b\nb --ε--> a\nb --1--> c\nc --0--> b'));
    expect(epsCycle.language.infinite).toBe(true);
    const onlyEpsCycle = analyse(fromText('start: a\naccept: b\na --ε--> b\nb --ε--> a\nb --1--> c'));
    expect(onlyEpsCycle.language.infinite).toBe(false);
  });

  it('the shortest accepted string is shortlex-first', () => {
    const an = analyse(fromText('start: s\naccept: f\ns --b--> m\ns --a--> n\nm --a--> f\nn --b--> f'));
    expect(an.language.shortestAccepted).toEqual(['a', 'b']);
  });
});
