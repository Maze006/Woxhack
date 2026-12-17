/**
 * SPICE netlist parser (pure). Turns netlist text into a list of two-terminal elements.
 *
 * Supported: R, C, L, V, I, D (with a model name), S/W switches, `.title`, `.model`, `.end`,
 * `*` comment lines, `;` and ` $ ` inline comments, `+` continuation lines. Other dot-commands
 * are skipped with a warning. Ground is node `0` or `gnd` (any case), stored as GROUND ('0').
 * Errors throw ParseError with the 1-based line number.
 */
import { ParseError } from '../../core/module';

export type ElementKind = 'R' | 'C' | 'L' | 'V' | 'I' | 'D' | 'S';

/** Canonical name of the ground node. */
export const GROUND = '0';

export interface Waveform {
  /** Upper-case function name: SIN, PULSE, PWL, EXP, SFFM, AM. */
  type: string;
  /** Arguments that parsed as numbers (in order); others are dropped. */
  args: number[];
}

export interface SourceSpec {
  /** DC value (volts or amps). */
  dc?: number;
  acMagnitude?: number;
  acPhase?: number;
  waveform?: Waveform;
}

export interface CircuitElement {
  /** As written, e.g. "R1". Unique (case-insensitively) within the netlist. */
  name: string;
  kind: ElementKind;
  /**
   * Terminal nodes [first, second]. For V and I the first is the positive terminal; for D the
   * first is the anode. Ground is GROUND.
   */
  nodes: [string, string];
  /** Ohms, farads or henries; DC volts/amps for sources (undefined if a source has no DC part). */
  value?: number;
  /** The value as written, e.g. "10k", "DC 5", "SIN(0 1 1k)". */
  valueText: string;
  source?: SourceSpec;
  /** Diode and switch model name. */
  model?: string;
  /** Switches: ON/CLOSED → closed, OFF/OPEN → open, otherwise undefined. */
  switchState?: 'open' | 'closed';
  /** Switches: control nodes (S) or controlling source name (W). */
  control?: string[];
  /** 1-based line where the element starts. */
  line: number;
}

export interface ModelDef {
  name: string;
  /** Upper case: "D", "SW", "NPN", ... */
  type: string;
  params: Record<string, string>;
  line: number;
}

export interface Netlist {
  title?: string;
  elements: CircuitElement[];
  models: ModelDef[];
  /** Every node, in order of first appearance; ground is GROUND. */
  nodes: string[];
  warnings: string[];
}

// ---------------------------------------------------------------------------
// Values
// ---------------------------------------------------------------------------

const SCALE_EXP: Record<string, number> = {
  f: -15,
  p: -12,
  n: -9,
  u: -6,
  'µ': -6,
  'μ': -6,
  m: -3,
  k: 3,
  g: 9,
  t: 12,
};

const VALUE_RE = /^([+-]?(?:\d+\.?\d*|\.\d+))(?:[eE]([+-]?\d+))?([A-Za-zµμΩω]*)$/;

export interface ParsedValue {
  value: number;
  /** Letters after the number, as written ("k", "meg", "nF", "ohm", "M"). */
  suffix: string;
}

/** Parse a SPICE number with its scale suffix and optional unit letters, or null. */
export function parseValueInfo(text: string): ParsedValue | null {
  const m = VALUE_RE.exec(text.trim());
  if (!m) return null;
  const mantissa = m[1];
  let exp = m[2] ? Number(m[2]) : 0;
  const suffix = m[3];
  const lower = suffix.toLowerCase();
  let factor = 1;
  if (lower.startsWith('meg')) exp += 6;
  else if (lower.startsWith('mil')) factor = 25.4e-6;
  else if (lower.length > 0 && lower[0] in SCALE_EXP) exp += SCALE_EXP[lower[0]];
  // Build the number as a string so 100n is exactly 1e-7, not 1.0000000000000001e-7.
  const value = Number(`${mantissa}e${exp}`) * factor;
  if (!Number.isFinite(value)) return null;
  return { value, suffix };
}

/**
 * Parse a SPICE value: "10k" → 10000, "1m" → 0.001, "1meg" → 1e6, "100nF" → 1e-7, "5V" → 5.
 * Scale suffixes are case-insensitive (so "1M" is milli, as in SPICE). Returns null if invalid.
 */
export function parseValue(text: string): number | null {
  return parseValueInfo(text)?.value ?? null;
}

// ---------------------------------------------------------------------------
// Netlist
// ---------------------------------------------------------------------------

const KIND_BY_LETTER: Record<string, ElementKind> = {
  R: 'R',
  C: 'C',
  L: 'L',
  V: 'V',
  I: 'I',
  D: 'D',
  S: 'S',
  W: 'S',
};

const UNSUPPORTED: Record<string, string> = {
  Q: 'a bipolar transistor',
  M: 'a MOSFET transistor',
  J: 'a JFET transistor',
  Z: 'a MESFET transistor',
  X: 'a subcircuit',
  E: 'a voltage-controlled voltage source',
  F: 'a current-controlled current source',
  G: 'a voltage-controlled current source',
  H: 'a current-controlled voltage source',
  B: 'a behavioural source',
  K: 'a coupling between inductors',
  T: 'a transmission line',
  O: 'a lossy transmission line',
  U: 'a distributed RC line',
  Y: 'a transmission line',
  P: 'a coupled transmission line',
  A: 'a code model',
  N: 'a device model',
};

const SUPPORTED_TEXT =
  'Supported parts are resistors (R), capacitors (C), inductors (L), voltage sources (V), current sources (I), diodes (D) and switches (S).';

const EXAMPLE: Record<ElementKind, string> = {
  R: 'R1 in out 10k',
  C: 'C1 out 0 100n',
  L: 'L1 in out 10m',
  V: 'V1 in 0 DC 5',
  I: 'I1 in 0 DC 1m',
  D: 'D1 in out 1N4148',
  S: 'S1 in out ON',
};

const WAVEFORMS = new Set(['SIN', 'PULSE', 'PWL', 'EXP', 'SFFM', 'AM']);

/** Whether a line has the shape of a supported component (used for titles and detection). */
export function looksLikeElement(line: string): boolean {
  const t = line.split(/\s+/);
  if (t.length < 3 || !/^[rclvidsw][a-z0-9_]*$/i.test(t[0])) return false;
  const kind = t[0][0].toLowerCase();
  if (kind === 'r' || kind === 'c' || kind === 'l') {
    return t.length >= 4 && parseValue(t[3].replace(/^[a-z]+=/i, '')) !== null;
  }
  if (kind === 'v' || kind === 'i') {
    return t.length >= 4 && (/^(dc|ac|sin|pulse|pwl|exp|sffm|am)\b/i.test(t[3]) || parseValue(t[3]) !== null);
  }
  // Diodes and switches carry no number, so ask for a numbered name like D1.
  return /\d/.test(t[0]) && (kind === 'd' ? t.length === 4 : t.length <= 7);
}

/** Remove characters that would read as markup in speech. */
export function cleanText(s: string): string {
  return s.replace(/[{}\\<>]/g, ' ').replace(/\s+/g, ' ').trim();
}

interface LogicalLine {
  text: string;
  line: number;
  first: boolean;
}

function stripInlineComment(s: string): string {
  let out = s;
  const semi = out.indexOf(';');
  if (semi >= 0) out = out.slice(0, semi);
  const dollar = out.search(/\s\$(\s|$)/);
  if (dollar >= 0) out = out.slice(0, dollar);
  return out;
}

/** Parse netlist text. Throws ParseError (with line) for input that cannot be understood. */
export function parseNetlist(text: string): Netlist {
  const raw = text.replace(/^﻿/, '').split(/\r\n|\r|\n/);
  const warnings: string[] = [];
  const logical: LogicalLine[] = [];
  let title: string | undefined;
  let seenContent = false;

  for (let i = 0; i < raw.length; i++) {
    const lineNo = i + 1;
    const trimmed = raw[i].trim();
    if (!trimmed) continue;
    const isFirst = !seenContent;
    seenContent = true;
    if (trimmed.startsWith('*')) {
      // SPICE reads the first line as the title even if it starts with '*'.
      if (isFirst) {
        const t = cleanText(trimmed.replace(/^\*+/, ''));
        if (t) title = t;
      }
      continue;
    }
    const body = stripInlineComment(trimmed).trim();
    if (!body) continue;
    if (body.startsWith('+')) {
      const last = logical[logical.length - 1];
      const extra = body.slice(1).trim();
      if (!last) {
        warnings.push(`Line ${lineNo} continues a previous line, but there is none, so it was skipped.`);
      } else if (extra) {
        last.text += ` ${extra}`;
      }
      continue;
    }
    logical.push({ text: body, line: lineNo, first: isFirst });
  }

  const elements: CircuitElement[] = [];
  const models: ModelDef[] = [];
  const seenNames = new Map<string, number>();
  const skippedCommands: string[] = [];
  let ended = false;
  let afterEnd = false;

  for (const ll of logical) {
    if (ended) {
      afterEnd = true;
      break;
    }
    const { text: lineText, line } = ll;
    if (lineText.startsWith('.')) {
      const cmd = lineText.split(/\s+/)[0].toLowerCase();
      if (cmd === '.end') {
        ended = true;
      } else if (cmd === '.title') {
        const t = cleanText(lineText.slice(6));
        if (t) title = t;
      } else if (cmd === '.model') {
        models.push(parseModel(lineText, line));
      } else if (cmd === '.subckt') {
        throw new ParseError(
          `Line ${line}: subcircuits (.subckt) are not supported. Write the parts out directly instead.`,
          line,
        );
      } else {
        skippedCommands.push(`${cleanText(cmd)} on line ${line}`);
      }
      continue;
    }

    if (ll.first) {
      // SPICE convention: the first line is the title. But if it reads cleanly as a component
      // (a pasted snippet without a title), keep it as a component rather than lose it.
      // A title such as "Series resistor network" must not read as a switch, so also ask for a
      // numbered name or a ground node.
      const [name, a, b] = lineText.split(/\s+/);
      const grounded = [a, b].some((n) => n === '0' || n?.toLowerCase() === 'gnd');
      if (!looksLikeElement(lineText) || !(/\d/.test(name) || grounded)) {
        const t = cleanText(lineText);
        if (t) title = t;
        continue;
      }
      warnings.push(`Line 1 looks like a component (${cleanText(name)}), so it was read as one, not as the title.`);
    }

    const el = parseElement(lineText, line, warnings);
    const key = el.name.toLowerCase();
    const prev = seenNames.get(key);
    if (prev !== undefined) {
      throw new ParseError(
        `Line ${line}: the name ${cleanText(el.name)} is used twice (first on line ${prev}). Every component needs its own name.`,
        line,
      );
    }
    seenNames.set(key, line);
    elements.push(el);
  }

  if (skippedCommands.length > 0) {
    warnings.push(
      `Skipped ${skippedCommands.length === 1 ? 'a simulation command' : 'simulation commands'}: ${joinAnd(skippedCommands)}. This tool describes the circuit; it does not simulate it.`,
    );
  }
  if (afterEnd) warnings.push('Lines after .end were ignored.');

  if (elements.length === 0) {
    throw new ParseError(
      'No components found. Each component goes on its own line, for example: R1 in out 10k.',
    );
  }

  // Node names: ground is canonical; others merge case-insensitively, keeping the first spelling.
  const spelling = new Map<string, string>();
  const nodes: string[] = [];
  const canon = (n: string): string => {
    const lower = n.toLowerCase();
    if (lower === '0' || lower === 'gnd') return GROUND;
    const s = spelling.get(lower);
    if (s !== undefined) return s;
    spelling.set(lower, n);
    return n;
  };
  for (const el of elements) {
    el.nodes = [canon(el.nodes[0]), canon(el.nodes[1])];
    for (const n of el.nodes) if (!nodes.includes(n)) nodes.push(n);
  }

  // Diode models should be defined; a missing .model is only a warning.
  const modelNames = new Set(models.map((m) => m.name.toLowerCase()));
  for (const el of elements) {
    if (el.kind === 'D' && el.model && !modelNames.has(el.model.toLowerCase())) {
      warnings.push(
        `${cleanText(el.name)} uses the model ${cleanText(el.model)}, which has no .model line; it is treated as a standard diode.`,
      );
    }
  }

  const result: Netlist = { elements, models, nodes, warnings };
  if (title) result.title = title;
  return result;
}

function joinAnd(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

function parseModel(text: string, line: number): ModelDef {
  const m = /^\.model\s+(\S+)\s+([A-Za-z]+)\s*(?:\((.*)\)\s*$|(.*)$)/i.exec(text);
  if (!m) {
    throw new ParseError(
      `Line ${line}: a .model line needs a name and a type, for example .model LED1 D(IS=1e-20 N=1.8).`,
      line,
    );
  }
  const params: Record<string, string> = {};
  for (const part of (m[3] ?? m[4] ?? '').split(/[\s,]+/)) {
    const eq = part.indexOf('=');
    if (eq > 0) params[part.slice(0, eq).toLowerCase()] = part.slice(eq + 1);
  }
  return { name: m[1], type: m[2].toUpperCase(), params, line };
}

function parseElement(text: string, line: number, warnings: string[]): CircuitElement {
  const tokens = text.split(/\s+/);
  const name = tokens[0];
  const letter = name[0].toUpperCase();
  const kind = KIND_BY_LETTER[letter];
  if (!kind) {
    const what = UNSUPPORTED[letter];
    if (what) {
      throw new ParseError(
        `Line ${line}: ${cleanText(name)} is ${what}, which is not supported. ${SUPPORTED_TEXT}`,
        line,
      );
    }
    throw new ParseError(
      `Line ${line}: unknown element letter "${cleanText(name[0])}" at the start of ${cleanText(name)}. ${SUPPORTED_TEXT}`,
      line,
    );
  }
  const label = cleanText(name);
  if (tokens.length < 3) {
    const needs = kind === 'S' ? 'two nodes' : kind === 'D' ? 'two nodes and a model name' : 'two nodes and a value';
    throw new ParseError(`Line ${line}: ${label} needs ${needs}, for example ${EXAMPLE[kind]}.`, line);
  }
  const nodes: [string, string] = [tokens[1], tokens[2]];
  const rest = tokens.slice(3);

  switch (kind) {
    case 'R':
    case 'C':
    case 'L': {
      if (rest.length === 0) {
        throw new ParseError(
          `Line ${line}: ${label} has no value. Put it after the two nodes, for example ${EXAMPLE[kind]}.`,
          line,
        );
      }
      const valueToken = rest[0].replace(/^[A-Za-z]+=/, '');
      const info = parseValueInfo(valueToken);
      if (!info) {
        throw new ParseError(
          `Line ${line}: "${cleanText(rest[0])}" is not a valid value for ${label}. Use a number with an optional suffix, such as 10k, 100n or 1meg.`,
          line,
        );
      }
      if (/^M(?![eE][gG]|[iI][lL])/.test(info.suffix)) {
        warnings.push(
          `Line ${line}: ${label} is ${cleanText(rest[0])}. In SPICE, M means milli (one thousandth), not mega; write meg for mega.`,
        );
      }
      if (info.value < 0) warnings.push(`Line ${line}: ${label} has a negative value.`);
      return { name, kind, nodes, value: info.value, valueText: valueToken, line };
    }
    case 'V':
    case 'I': {
      const restText = rest.join(' ');
      const source = parseSource(restText, label, kind, line);
      const el: CircuitElement = { name, kind, nodes, valueText: restText, source, line };
      if (source.dc !== undefined) el.value = source.dc;
      return el;
    }
    case 'D': {
      if (rest.length === 0) {
        throw new ParseError(
          `Line ${line}: diode ${label} needs a model name after its two nodes, for example ${EXAMPLE.D}.`,
          line,
        );
      }
      return { name, kind, nodes, model: rest[0], valueText: rest[0], line };
    }
    case 'S': {
      const el: CircuitElement = { name, kind, nodes, valueText: rest.join(' '), line };
      const others: string[] = [];
      for (const t of rest) {
        const u = t.toUpperCase();
        if (u === 'ON' || u === 'CLOSED' || u === 'CLOSE') el.switchState = 'closed';
        else if (u === 'OFF' || u === 'OPEN') el.switchState = 'open';
        else others.push(t);
      }
      if (others.length > 0) {
        el.model = others[others.length - 1];
        if (others.length > 1) el.control = others.slice(0, -1);
      }
      return el;
    }
  }
}

function parseSource(text: string, label: string, kind: 'V' | 'I', line: number): SourceSpec {
  const spec: SourceSpec = {};
  const normalised = text.replace(/\s*\(\s*/g, '(').replace(/\s*\)/g, ')');
  const tokens = normalised.match(/[A-Za-z]+\([^)]*\)|\S+/g) ?? [];
  const bad = (what: string) =>
    new ParseError(
      `Line ${line}: could not understand "${cleanText(what)}" in source ${label}. Write a value such as ${kind === 'V' ? 'DC 5, AC 1 or SIN(0 1 1k)' : 'DC 1m'}.`,
      line,
    );
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const fn = /^([A-Za-z]+)\(([^)]*)\)$/.exec(tok);
    if (fn) {
      const type = fn[1].toUpperCase();
      if (!WAVEFORMS.has(type)) throw bad(tok);
      const args = fn[2]
        .split(/[\s,]+/)
        .filter((s) => s.length > 0)
        .map((s) => parseValue(s))
        .filter((v): v is number => v !== null);
      spec.waveform = { type, args };
      continue;
    }
    const upper = tok.toUpperCase();
    if (upper === 'DC') {
      const v = i + 1 < tokens.length ? parseValue(tokens[i + 1]) : null;
      if (v === null) throw bad(tokens.slice(i, i + 2).join(' '));
      spec.dc = v;
      i++;
      continue;
    }
    if (upper === 'AC') {
      const mag = i + 1 < tokens.length ? parseValue(tokens[i + 1]) : null;
      spec.acMagnitude = mag ?? 1;
      if (mag !== null) {
        i++;
        const phase = i + 1 < tokens.length ? parseValue(tokens[i + 1]) : null;
        if (phase !== null) {
          spec.acPhase = phase;
          i++;
        }
      }
      continue;
    }
    const v = parseValue(tok);
    if (v !== null && spec.dc === undefined) {
      spec.dc = v;
      continue;
    }
    throw bad(tok);
  }
  if (spec.dc === undefined && spec.acMagnitude === undefined && spec.waveform === undefined) {
    throw new ParseError(
      `Line ${line}: source ${label} has no value. Put it after the two nodes, for example ${EXAMPLE[kind]}.`,
      line,
    );
  }
  return spec;
}
