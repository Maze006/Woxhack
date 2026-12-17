/**
 * Shared formatting for things that will be spoken. Use these so every module sounds the same.
 */

/** Round to `sig` significant figures and drop trailing zeros: 0.000123456 → "0.000123". */
export function fmtNumber(n: number, sig = 3): string {
  if (!Number.isFinite(n)) return Number.isNaN(n) ? 'not a number' : n > 0 ? 'infinity' : 'minus infinity';
  if (n === 0) return '0';
  const abs = Math.abs(n);
  if (abs >= 1e6 || abs < 1e-4) {
    const [m, e] = n.toExponential(sig - 1).split('e');
    return `${trimZeros(m)} times 10 to the ${Number(e)}`;
  }
  const digits = Math.max(0, sig - 1 - Math.floor(Math.log10(abs)));
  return trimZeros(n.toFixed(Math.min(digits, 10)));
}

/** Same as fmtNumber but readable aloud: "-2.5" → "minus 2.5". */
export function sayNumber(n: number, sig = 3): string {
  const s = fmtNumber(n, sig);
  return s.startsWith('-') ? `minus ${s.slice(1)}` : s;
}

function trimZeros(s: string): string {
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
}

const PREFIXES: Array<{ exp: number; symbol: string; word: string }> = [
  { exp: 12, symbol: 'T', word: 'tera' },
  { exp: 9, symbol: 'G', word: 'giga' },
  { exp: 6, symbol: 'M', word: 'mega' },
  { exp: 3, symbol: 'k', word: 'kilo' },
  { exp: 0, symbol: '', word: '' },
  { exp: -3, symbol: 'm', word: 'milli' },
  { exp: -6, symbol: 'µ', word: 'micro' },
  { exp: -9, symbol: 'n', word: 'nano' },
  { exp: -12, symbol: 'p', word: 'pico' },
  { exp: -15, symbol: 'f', word: 'femto' },
];

export interface UnitDef {
  /** Display symbol: "Ω", "F", "H", "V", "A", "Hz", "s". */
  symbol: string;
  /** Spoken singular / plural: ["ohm", "ohms"]. */
  words: [string, string];
}

export const UNITS = {
  ohm: { symbol: 'Ω', words: ['ohm', 'ohms'] },
  farad: { symbol: 'F', words: ['farad', 'farads'] },
  henry: { symbol: 'H', words: ['henry', 'henries'] },
  volt: { symbol: 'V', words: ['volt', 'volts'] },
  amp: { symbol: 'A', words: ['amp', 'amps'] },
  hertz: { symbol: 'Hz', words: ['hertz', 'hertz'] },
  second: { symbol: 's', words: ['second', 'seconds'] },
  watt: { symbol: 'W', words: ['watt', 'watts'] },
} satisfies Record<string, UnitDef>;

/**
 * Format a value with an SI prefix for display and for speech.
 * siValue(10000, UNITS.ohm) → { text: "10 kΩ", speech: "10 kilo-ohms" }
 * siValue(1e-7, UNITS.farad) → { text: "100 nF", speech: "100 nano-farads" }
 */
export function siValue(value: number, unit: UnitDef, sig = 3): { text: string; speech: string } {
  if (value === 0 || !Number.isFinite(value)) {
    return { text: `${fmtNumber(value, sig)} ${unit.symbol}`, speech: `${sayNumber(value, sig)} ${unit.words[1]}` };
  }
  const exp = Math.floor(Math.log10(Math.abs(value)) / 3) * 3;
  const p = PREFIXES.find((x) => x.exp === exp) ?? (exp > 12 ? PREFIXES[0] : PREFIXES[PREFIXES.length - 1]);
  const scaled = value / 10 ** p.exp;
  const num = fmtNumber(scaled, sig);
  const spokenNum = sayNumber(scaled, sig);
  const plural = Math.abs(scaled) === 1 ? unit.words[0] : unit.words[1];
  return {
    text: `${num} ${p.symbol}${unit.symbol}`,
    speech: p.word ? `${spokenNum} ${p.word}-${plural}` : `${spokenNum} ${plural}`,
  };
}

/** "1 state" / "3 states". */
export function plural(n: number, singular: string, pluralForm = `${singular}s`): string {
  return `${n} ${n === 1 ? singular : pluralForm}`;
}

/** Natural list: ["a"] → "a"; ["a","b"] → "a and b"; ["a","b","c"] → "a, b and c". */
export function listJoin(items: string[], conj = 'and'): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  return `${items.slice(0, -1).join(', ')} ${conj} ${items[items.length - 1]}`;
}

/** "1st", "2nd", "3rd", "4th" ... as words for speech: ordinal(2) → "second" (1–10), else "11th". */
export function ordinal(n: number): string {
  const words = ['zeroth', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
  if (n >= 0 && n < words.length) return words[n];
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
}
