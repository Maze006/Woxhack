/**
 * Axis names and units from headers like "time (s)", "voltage [V]", "t / s", "speed, m/s",
 * and how to say a value with its unit: "0.475 seconds", "minus 3.2 volts", "5 milli-volts".
 */
import { fmtNumber, sayNumber as coreSayNumber } from '../../core/format';

/** sayNumber that also says negative exponents: "1.2 times 10 to the minus 5". */
export function sayNumber(n: number, sig = 3): string {
  return coreSayNumber(n, sig).replace(/to the -(\d)/, 'to the minus $1');
}

export interface UnitInfo {
  /** As written for display: "V", "°C", "m/s". */
  symbol: string;
  /** Spoken singular / plural: "volt" / "volts". */
  one: string;
  many: string;
  /** May take an SI prefix in speech for very large or small values ("5 milli-volts"). */
  si?: boolean;
}

type Def = Omit<UnitInfo, 'symbol'>;
const d = (one: string, many: string, si = false): Def => (si ? { one, many, si } : { one, many });

/** Case-sensitive symbols (mV ≠ MV). */
const SYMBOLS: Record<string, Def> = {
  s: d('second', 'seconds', true),
  sec: d('second', 'seconds', true),
  ms: d('millisecond', 'milliseconds'),
  us: d('microsecond', 'microseconds'),
  µs: d('microsecond', 'microseconds'),
  μs: d('microsecond', 'microseconds'),
  ns: d('nanosecond', 'nanoseconds'),
  min: d('minute', 'minutes'),
  h: d('hour', 'hours'),
  hr: d('hour', 'hours'),
  hrs: d('hour', 'hours'),
  yr: d('year', 'years'),
  V: d('volt', 'volts', true),
  mV: d('millivolt', 'millivolts'),
  kV: d('kilovolt', 'kilovolts'),
  µV: d('microvolt', 'microvolts'),
  A: d('amp', 'amps', true),
  mA: d('milliamp', 'milliamps'),
  µA: d('microamp', 'microamps'),
  Hz: d('hertz', 'hertz', true),
  kHz: d('kilohertz', 'kilohertz'),
  MHz: d('megahertz', 'megahertz'),
  W: d('watt', 'watts', true),
  kW: d('kilowatt', 'kilowatts'),
  mW: d('milliwatt', 'milliwatts'),
  kWh: d('kilowatt hour', 'kilowatt hours'),
  Ω: d('ohm', 'ohms', true),
  kΩ: d('kilo-ohm', 'kilo-ohms'),
  MΩ: d('mega-ohm', 'mega-ohms'),
  F: d('farad', 'farads', true),
  H: d('henry', 'henries', true),
  m: d('metre', 'metres', true),
  cm: d('centimetre', 'centimetres'),
  mm: d('millimetre', 'millimetres'),
  km: d('kilometre', 'kilometres'),
  µm: d('micrometre', 'micrometres'),
  nm: d('nanometre', 'nanometres'),
  g: d('gram', 'grams', true),
  kg: d('kilogram', 'kilograms'),
  mg: d('milligram', 'milligrams'),
  N: d('newton', 'newtons', true),
  kN: d('kilonewton', 'kilonewtons'),
  J: d('joule', 'joules', true),
  kJ: d('kilojoule', 'kilojoules'),
  Pa: d('pascal', 'pascals', true),
  kPa: d('kilopascal', 'kilopascals'),
  K: d('kelvin', 'kelvin'),
  '°C': d('degree Celsius', 'degrees Celsius'),
  ºC: d('degree Celsius', 'degrees Celsius'),
  degC: d('degree Celsius', 'degrees Celsius'),
  '°F': d('degree Fahrenheit', 'degrees Fahrenheit'),
  degF: d('degree Fahrenheit', 'degrees Fahrenheit'),
  '°': d('degree', 'degrees'),
  deg: d('degree', 'degrees'),
  rad: d('radian', 'radians'),
  '%': d('percent', 'percent'),
  dB: d('decibel', 'decibels'),
  mol: d('mole', 'moles'),
  M: d('molar', 'molar'),
  L: d('litre', 'litres'),
  mL: d('millilitre', 'millilitres'),
  ppm: d('part per million', 'parts per million'),
  mph: d('mile per hour', 'miles per hour'),
  rpm: d('revolution per minute', 'revolutions per minute'),
  lx: d('lux', 'lux'),
  $: d('dollar', 'dollars'),
  USD: d('dollar', 'dollars'),
  '€': d('euro', 'euros'),
  EUR: d('euro', 'euros'),
  '₹': d('rupee', 'rupees'),
  INR: d('rupee', 'rupees'),
  '£': d('pound', 'pounds'),
};

/** Case-insensitive words. */
const WORDS: Record<string, Def> = {
  second: d('second', 'seconds', true),
  seconds: d('second', 'seconds', true),
  secs: d('second', 'seconds', true),
  minute: d('minute', 'minutes'),
  minutes: d('minute', 'minutes'),
  mins: d('minute', 'minutes'),
  hour: d('hour', 'hours'),
  hours: d('hour', 'hours'),
  day: d('day', 'days'),
  days: d('day', 'days'),
  week: d('week', 'weeks'),
  weeks: d('week', 'weeks'),
  month: d('month', 'months'),
  months: d('month', 'months'),
  year: d('year', 'years'),
  years: d('year', 'years'),
  volt: d('volt', 'volts', true),
  volts: d('volt', 'volts', true),
  amp: d('amp', 'amps', true),
  amps: d('amp', 'amps', true),
  ohm: d('ohm', 'ohms', true),
  ohms: d('ohm', 'ohms', true),
  metre: d('metre', 'metres', true),
  metres: d('metre', 'metres', true),
  meter: d('metre', 'metres', true),
  meters: d('metre', 'metres', true),
  celsius: d('degree Celsius', 'degrees Celsius'),
  fahrenheit: d('degree Fahrenheit', 'degrees Fahrenheit'),
  kelvin: d('kelvin', 'kelvin'),
  percent: d('percent', 'percent'),
  degrees: d('degree', 'degrees'),
  hertz: d('hertz', 'hertz', true),
};

/** Make any text safe to speak and to pass validateTree: no braces, backslashes or tags. */
export function speakable(s: string): string {
  return s
    .replace(/\\/g, ' ')
    .replace(/[{]/g, '(')
    .replace(/[}]/g, ')')
    .replace(/</g, ' less than ')
    .replace(/>/g, ' greater than ')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function lookup(raw: string, nameHint: string): Def | null {
  const s = raw.trim();
  if (!s) return null;
  const temp = /temp/i.test(nameHint);
  if (temp && (s === 'C' || s === 'deg C' || s === 'degrees C')) return SYMBOLS['°C'];
  if (temp && (s === 'F' || s === 'deg F' || s === 'degrees F')) return SYMBOLS['°F'];
  if (SYMBOLS[s]) return SYMBOLS[s];
  const w = WORDS[s.toLowerCase()];
  if (w) return w;
  // Powers: m^2, m², s^-1
  const pow = /^(.+?)(?:\^?([23])|([²³]))$/.exec(s);
  if (pow) {
    const base = lookup(pow[1], '');
    const p = pow[2] ?? (pow[3] === '²' ? '2' : '3');
    if (base) {
      const word = p === '2' ? 'squared' : 'cubed';
      return { one: `${base.one} ${word}`, many: `${base.many} ${word}` };
    }
  }
  // Rates: m/s, km/h, m/s^2
  const slash = s.indexOf('/');
  if (slash > 0) {
    const num = lookup(s.slice(0, slash), nameHint);
    const den = lookup(s.slice(slash + 1), '');
    if (num && den) return { one: `${num.one} per ${den.one}`, many: `${num.many} per ${den.one}` };
  }
  return null;
}

/** Resolve a unit string; unknown units are spoken as cleaned-up text. */
export function resolveUnit(raw: string, nameHint = ''): UnitInfo | undefined {
  const s = raw.trim();
  if (!s) return undefined;
  const def = lookup(s, nameHint);
  if (def) return { symbol: s, ...def };
  const spoken = speakable(
    s
      .replace(/\//g, ' per ')
      .replace(/\^2|²/g, ' squared')
      .replace(/\^3|³/g, ' cubed')
      .replace(/%/g, ' percent')
      .replace(/[°º]/g, ' degrees ')
      .replace(/[µμ]/g, 'micro')
      .replace(/[^A-Za-z0-9 .\-']/g, ' '),
  );
  if (!spoken) return undefined;
  return { symbol: s, one: spoken, many: spoken };
}

export function isKnownUnit(raw: string, nameHint = ''): boolean {
  return lookup(raw, nameHint) !== null;
}

/**
 * Split a column header or axis title into a name and a unit.
 * "time (s)" → time, seconds; "voltage [V]" → voltage, volts; "t / s"; "speed, m/s"; "time_s".
 */
export function parseHeader(raw: string): { name: string; unit?: UnitInfo } {
  const s = raw.replace(/\s+/g, ' ').trim();
  const bracket = /^(.*?)\s*[([]\s*([^)\]]+?)\s*[)\]]\s*$/.exec(s);
  if (bracket && bracket[1]) {
    const unit = resolveUnit(bracket[2], bracket[1]);
    return unit ? { name: cleanName(bracket[1]), unit } : { name: cleanName(s) };
  }
  for (const re of [/^(.+?)\s+\/\s+(\S+)$/, /^(.+?),\s*(\S+)$/, /^(.+?)\s+in\s+(\S+)$/i, /^(.+?)_([A-Za-z°%µΩ/]+)$/]) {
    const m = re.exec(s);
    if (m && isKnownUnit(m[2], m[1])) return { name: cleanName(m[1]), unit: resolveUnit(m[2], m[1]) };
  }
  return { name: cleanName(s) };
}

/** Common quantity words: "Voltage" in a header is said and shown as "voltage". */
const COMMON = new Set(
  ('time voltage current temperature distance speed velocity acceleration force energy power frequency amplitude ' +
    'pressure volume mass length height width area month year day date week hour position displacement resistance ' +
    'value values count number price cost revenue sales score rate angle concentration population density intensity ' +
    'charge momentum wavelength period depth altitude weight signal response gain phase output input error ' +
    'probability percentage growth profit total average capacitor resistor inductor').split(' '),
);

function cleanName(s: string): string {
  const clean = speakable(s) || 'value';
  const first = /^([A-Z][a-z]+)(?=$|[\s,])/.exec(clean)?.[1];
  return first && COMMON.has(first.toLowerCase()) ? clean.charAt(0).toLowerCase() + clean.slice(1) : clean;
}

// ---------------------------------------------------------------------------
// Saying values
// ---------------------------------------------------------------------------

const SI_PREFIXES = [
  { exp: 9, word: 'giga' },
  { exp: 6, word: 'mega' },
  { exp: 3, word: 'kilo' },
  { exp: 0, word: '' },
  { exp: -3, word: 'milli' },
  { exp: -6, word: 'micro' },
  { exp: -9, word: 'nano' },
];

/** SI prefix to use for numbers of this size, or null to say them plainly. */
function prefixFor(absMax: number, unit?: UnitInfo): { exp: number; word: string } | null {
  if (!unit?.si || !(absMax > 0) || !Number.isFinite(absMax)) return null;
  if (absMax >= 0.01 && absMax < 10000) return null;
  const exp = Math.max(-9, Math.min(9, Math.floor(Math.log10(absMax) / 3) * 3));
  return SI_PREFIXES.find((p) => p.exp === exp) ?? null;
}

function unitWord(n: string, unit: UnitInfo, prefix: string): string {
  const word = n === '1' || n === 'minus 1' ? unit.one : unit.many;
  return prefix ? `${prefix}-${word}` : word;
}

/** "0.475 seconds", "minus 3.2 volts", "5 milli-volts", "16.8 degrees Celsius". */
export function sayQuantity(v: number, unit?: UnitInfo, sig = 3): string {
  if (!unit) return sayNumber(v, sig);
  const p = prefixFor(Math.abs(v), unit);
  const n = sayNumber(p ? v / 10 ** p.exp : v, sig);
  return `${n} ${unitWord(n, unit, p?.word ?? '')}`;
}

/** "0 to 10 seconds" (one prefix for both ends); joiner "and" gives "0 and 10 seconds". */
export function sayQuantityRange(a: number, b: number, unit?: UnitInfo, sig = 3, joiner = 'to'): string {
  if (!unit) return `${sayNumber(a, sig)} ${joiner} ${sayNumber(b, sig)}`;
  const p = prefixFor(Math.max(Math.abs(a), Math.abs(b)), unit);
  const s = p ? 10 ** p.exp : 1;
  const nb = sayNumber(b / s, sig);
  return `${sayNumber(a / s, sig)} ${joiner} ${nb} ${unitWord(nb === '1' ? '2' : nb, unit, p?.word ?? '')}`;
}

/** Display text for labels: "0.475 s". */
export function fmtQuantity(v: number, unit?: UnitInfo, sig = 3): string {
  const n = fmtNumber(v, sig).replace(/ times 10 to the (-?\d+)$/, 'e$1');
  return unit ? `${n} ${unit.symbol}` : n;
}

/** Spoken unit for "per" phrases: "volts per second". */
export function unitPlural(unit?: UnitInfo): string {
  return unit ? unit.many : '';
}
