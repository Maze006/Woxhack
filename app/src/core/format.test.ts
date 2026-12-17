import { describe, expect, it } from 'vitest';
import { fmtNumber, listJoin, plural, sayNumber, siValue, UNITS } from './format';

describe('format', () => {
  it('formats numbers to significant figures', () => {
    expect(fmtNumber(3.14159)).toBe('3.14');
    expect(fmtNumber(100)).toBe('100');
    expect(fmtNumber(0.000123456)).toBe('0.000123');
    expect(fmtNumber(0)).toBe('0');
    expect(fmtNumber(2_500_000)).toBe('2.5 times 10 to the 6');
  });
  it('speaks negatives', () => {
    expect(sayNumber(-2.5)).toBe('minus 2.5');
  });
  it('formats SI values', () => {
    expect(siValue(10000, UNITS.ohm)).toEqual({ text: '10 kΩ', speech: '10 kilo-ohms' });
    expect(siValue(1e-7, UNITS.farad)).toEqual({ text: '100 nF', speech: '100 nano-farads' });
    expect(siValue(5, UNITS.volt)).toEqual({ text: '5 V', speech: '5 volts' });
    expect(siValue(1, UNITS.volt)).toEqual({ text: '1 V', speech: '1 volt' });
  });
  it('joins lists and plurals', () => {
    expect(listJoin(['a', 'b', 'c'])).toBe('a, b and c');
    expect(plural(1, 'state')).toBe('1 state');
    expect(plural(3, 'state')).toBe('3 states');
  });
});
