/**
 * How state names and input symbols are spoken. Every spoken string in this module goes
 * through these helpers so speech never contains markup, braces or backslashes.
 */
import { listJoin } from '../../core/format';
import type { Sym } from './model';

const DIGIT_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

const CHAR_WORDS: Record<string, string> = {
  '{': 'open brace',
  '}': 'close brace',
  '<': 'less than',
  '>': 'greater than',
  '\\': 'backslash',
  '+': 'plus',
  '-': 'minus',
  '*': 'star',
  '/': 'slash',
  '.': 'dot',
  ',': 'comma',
  '#': 'hash',
  $: 'dollar',
  _: 'underscore',
  ' ': 'space',
  '(': 'open parenthesis',
  ')': 'close parenthesis',
  '[': 'open bracket',
  ']': 'close bracket',
  '=': 'equals',
  '!': 'exclamation mark',
  '?': 'question mark',
  '@': 'at sign',
  '&': 'ampersand',
  '%': 'percent',
  '^': 'caret',
  '~': 'tilde',
  '|': 'bar',
  ':': 'colon',
  ';': 'semicolon',
  '"': 'quote',
  "'": 'apostrophe',
  '`': 'backtick',
};

/** Shown on screen: ε for epsilon, the symbol itself otherwise. */
export function showSymbol(s: Sym): string {
  return s === null ? 'ε' : s;
}

/** Spoken: "epsilon", "zero", "ay", "capital B", "plus", or the word itself ("coin"). */
export function saySymbol(s: Sym): string {
  if (s === null) return 'epsilon';
  if (s.length === 1) return sayChar(s);
  // Multi-character symbol: speak a word as a word, but spell out any punctuation in it.
  if (/^[\p{L}\p{N}]+$/u.test(s)) return s;
  return [...s].map(sayChar).join(' ');
}

function sayChar(c: string): string {
  if (/^[0-9]$/.test(c)) return DIGIT_WORDS[Number(c)];
  if (CHAR_WORDS[c]) return CHAR_WORDS[c];
  if (c === 'a') return 'ay'; // a lone "a" is otherwise read as the article "uh"
  if (/^\p{Lu}$/u.test(c)) return `capital ${c}`;
  return c;
}

/** "zero", "zero or one", "zero, one or epsilon". */
export function saySymbols(syms: Sym[], conj = 'or'): string {
  return listJoin(syms.map(saySymbol), conj);
}

/** A state name made safe for speech: braces, angle brackets and backslashes are spoken or dropped. */
export function sayState(name: string): string {
  const s = name
    .replace(/\{/g, ' set ')
    .replace(/[}<>\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return s || 'unnamed state';
}

export function sayStates(names: string[], conj = 'and'): string {
  return listJoin(names.map(sayState), conj);
}

/** Speak an input string symbol by symbol: ["1","1","0"] → "one one zero". */
export function sayInput(tokens: string[]): string {
  return tokens.length === 0 ? 'the empty string' : tokens.map(saySymbol).join(' ');
}
