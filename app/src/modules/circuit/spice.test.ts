import { describe, expect, it } from 'vitest';
import { ParseError } from '../../core/module';
import { parseNetlist, parseValue } from './spice';

function errorFor(text: string): ParseError {
  try {
    parseNetlist(text);
  } catch (e) {
    expect(e).toBeInstanceOf(ParseError);
    return e as ParseError;
  }
  throw new Error('expected a ParseError');
}

describe('parseValue', () => {
  it('reads scale suffixes, with m milli and meg mega', () => {
    expect(parseValue('1m')).toBe(1e-3);
    expect(parseValue('1M')).toBe(1e-3);
    expect(parseValue('1meg')).toBe(1e6);
    expect(parseValue('2.2MEG')).toBe(2.2e6);
    expect(parseValue('100n')).toBe(1e-7);
    expect(parseValue('10K')).toBe(10000);
    expect(parseValue('3f')).toBe(3e-15);
    expect(parseValue('4p')).toBe(4e-12);
    expect(parseValue('5u')).toBe(5e-6);
    expect(parseValue('5µ')).toBe(5e-6);
    expect(parseValue('6g')).toBe(6e9);
    expect(parseValue('7T')).toBe(7e12);
    expect(parseValue('1e3')).toBe(1000);
    expect(parseValue('-5')).toBe(-5);
  });
  it('allows trailing unit letters', () => {
    expect(parseValue('10kohm')).toBe(10000);
    expect(parseValue('100nF')).toBe(1e-7);
    expect(parseValue('5V')).toBe(5);
    expect(parseValue('10mH')).toBe(0.01);
    expect(parseValue('2megohm')).toBe(2e6);
  });
  it('rejects junk', () => {
    for (const s of ['', 'abc', '10k5', '1..2', 'k10']) expect(parseValue(s)).toBeNull();
  });
});

describe('parseNetlist', () => {
  it('handles title, comments, continuations, ground names and dot commands', () => {
    const n = parseNetlist(
      [
        'My circuit',
        '* a comment',
        'V1 in GND DC 5 ; source',
        'R1 in out',
        '+ 10k',
        'C1 OUT 0 100n $ comment',
        '.tran 1u 1m',
        '.model D1 D(IS=1e-14)',
        '.end',
        'R9 x y 1',
      ].join('\n'),
    );
    expect(n.title).toBe('My circuit');
    expect(n.elements.map((e) => e.name)).toEqual(['V1', 'R1', 'C1']);
    expect(n.elements[1]).toMatchObject({ value: 10000, line: 4, nodes: ['in', 'out'] });
    expect(n.elements[2].nodes).toEqual(['out', '0']);
    expect(n.elements[0].nodes).toEqual(['in', '0']);
    expect(n.nodes).toEqual(['in', '0', 'out']);
    expect(n.models[0]).toMatchObject({ name: 'D1', type: 'D' });
    expect(n.warnings.join(' ')).toContain('.tran on line 7');
    expect(n.warnings.join(' ')).toContain('after .end');
  });
  it('uses .title and keeps a first line that is a component', () => {
    expect(parseNetlist('.title Named\nR1 a 0 1k').title).toBe('Named');
    const n = parseNetlist('R1 a 0 1k\nR2 a 0 2k');
    expect(n.elements).toHaveLength(2);
    expect(n.title).toBeUndefined();
  });
  it('treats word titles that start with a component letter as titles', () => {
    for (const title of ['Series-parallel resistor network', 'Switch test circuit', 'Rc filter 5 V', 'Voltage divider']) {
      expect(parseNetlist(`${title}\nR1 a 0 1k`).title).toBe(title);
    }
  });
  it('reads sources, waveforms, diodes and switches', () => {
    const n = parseNetlist(
      't\nV1 a 0 SIN(0 10 50)\nV2 b 0 AC 1\nV3 c 0 9\nI1 d 0 DC 1m\nD1 a b 1N4148\nS1 b c ON',
    );
    const [v1, v2, v3, i1, d1, s1] = n.elements;
    expect(v1.source?.waveform).toEqual({ type: 'SIN', args: [0, 10, 50] });
    expect(v2.source?.acMagnitude).toBe(1);
    expect(v3.value).toBe(9);
    expect(i1.value).toBe(1e-3);
    expect(d1.model).toBe('1N4148');
    expect(s1.switchState).toBe('closed');
  });
  it('warns that M means milli', () => {
    expect(parseNetlist('t\nR1 a 0 1M').warnings.join(' ')).toContain('milli');
    expect(parseNetlist('t\nR1 a 0 1meg').warnings).toEqual([]);
  });
  it('reports errors with line numbers', () => {
    expect(errorFor('t\nR1 a 0 1k\nQ1 a b c').line).toBe(3);
    expect(errorFor('t\nR1 a 0 1k\n\nZZ9 a b 1').line).toBe(4);
    expect(errorFor('t\n* c\nR1 a 0').line).toBe(3);
    expect(errorFor('t\nR1 a').line).toBe(2);
    expect(errorFor('t\nR1 a 0 abc').line).toBe(2);
    expect(errorFor('t\nR1 a 0 1k\nr1 b 0 1k').line).toBe(3);
    expect(errorFor('t\nV1 a 0 DC').line).toBe(2);
    expect(errorFor('t\nV1 a 0').line).toBe(2);
    expect(errorFor('t\nD1 a 0').line).toBe(2);
    expect(errorFor('t\n.subckt x a b').line).toBe(2);
    expect(errorFor('t\nR1 a 0 1k\n+ x\nC1 a 0 zz').line).toBe(4);
    expect(errorFor('just a title').message).toContain('No components');
    expect(errorFor('').message).toContain('No components');
  });
});
