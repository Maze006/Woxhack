/**
 * Builds the NavNode description tree for a circuit (rule-based, deterministic).
 *
 * root ─ Components (one per element; links = wires to its nodes)
 *      ─ Nodes      (one per node; links = the components attached)
 *      ─ Structure  (the series/parallel tree)
 *      ─ Analysis   (pattern, key numbers, R_eq, DC voltages, loops, warnings)
 */
import { node } from '../../core/navnode';
import type { NavLink, NavNode } from '../../core/navnode';
import type { ModuleResult } from '../../core/module';
import { fmtNumber, listJoin, ordinal, plural, sayNumber, siValue, UNITS } from '../../core/format';
import type { UnitDef } from '../../core/format';
import { analyse, capitalise, isLed, leaves, nodeWord, treeOhms } from './analyse';
import type { Analysis, CircuitWarning, PatternMatch, SPTree } from './analyse';
import { cleanText, GROUND, parseNetlist } from './spice';
import type { CircuitElement, ElementKind, Waveform } from './spice';
import { compNavId, compSvgId, nodeNavId, nodeSvgId, wireSvgId } from './ids';
import { buildGraph } from './graph';

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

const VALUE_UNIT: Partial<Record<ElementKind, UnitDef>> = {
  R: UNITS.ohm,
  C: UNITS.farad,
  L: UNITS.henry,
};

const TYPE_WORD: Record<ElementKind, string> = {
  R: 'resistor',
  C: 'capacitor',
  L: 'inductor',
  V: 'voltage source',
  I: 'current source',
  D: 'diode',
  S: 'switch',
};

const NAV_KIND: Record<ElementKind, string> = {
  R: 'resistor',
  C: 'capacitor',
  L: 'inductor',
  V: 'voltage-source',
  I: 'current-source',
  D: 'diode',
  S: 'switch',
};

const GENERIC_PURPOSE: Record<ElementKind, string> = {
  R: 'A resistor limits how much current flows.',
  C: 'A capacitor stores electric charge. It blocks steady DC but lets fast changes through.',
  L: 'An inductor stores energy in a magnetic field. It lets steady DC through but resists fast changes.',
  V: 'A voltage source pushes current around the circuit, like a battery.',
  I: 'A current source pushes a fixed amount of current, whatever is connected to it.',
  D: 'A diode lets current flow one way only, from its anode to its cathode.',
  S: 'A switch connects its two ends when closed and separates them when open.',
};

const LED_PURPOSE = 'A light-emitting diode, or LED, glows when current flows through it from anode to cathode.';

/** Element name, safe for speech. */
function nm(name: string): string {
  return cleanText(name) || 'unnamed part';
}

function typeWord(el: CircuitElement): string {
  return isLed(el) ? 'LED' : TYPE_WORD[el.kind];
}

function si(value: number, unit: UnitDef): string {
  return siValue(value, unit).speech;
}

/** Adjective form: "5 volt", "10 kilo-ohm". */
function siAdj(value: number, unit: UnitDef): string {
  const s = si(value, unit);
  return s.endsWith(unit.words[1]) ? s.slice(0, s.length - unit.words[1].length) + unit.words[0] : s;
}

function sourceUnit(el: CircuitElement): UnitDef {
  return el.kind === 'I' ? UNITS.amp : UNITS.volt;
}

const WAVE_NAME: Record<string, string> = {
  SIN: 'sine wave',
  PULSE: 'pulse',
  PWL: 'piecewise-linear',
  EXP: 'exponential',
  SFFM: 'frequency-modulated',
  AM: 'amplitude-modulated',
};

/** Details of a waveform, without its name: "10 volts peak at 50 hertz". */
function waveDetails(w: Waveform, u: UnitDef): string {
  const a = w.args;
  if (w.type === 'SIN' && a.length >= 2) {
    let s = `${si(a[1], u)} peak`;
    if (a.length >= 3 && a[2] > 0) s += ` at ${si(a[2], UNITS.hertz)}`;
    if (a[0] !== 0) s += `, offset ${si(a[0], u)}`;
    return s;
  }
  if (w.type === 'PULSE' && a.length >= 2) {
    let s = `from ${sayNumber(a[0])} to ${si(a[1], u)}`;
    if (a.length >= 7 && a[6] > 0) s += `, repeating every ${si(a[6], UNITS.second)}`;
    return s;
  }
  return '';
}

/** "5 volts DC", "sine wave, 10 volts peak at 50 hertz", "1 volt AC". */
function sourceSay(el: CircuitElement): string {
  const s = el.source ?? {};
  const u = sourceUnit(el);
  const parts: string[] = [];
  if (s.waveform) {
    const d = waveDetails(s.waveform, u);
    parts.push(`${WAVE_NAME[s.waveform.type] ?? 'waveform'}${s.waveform.type === 'SIN' || s.waveform.type === 'PULSE' ? '' : ' waveform'}${d ? `, ${d}` : ''}`);
  }
  if (s.dc !== undefined) parts.push(`${si(s.dc, u)} DC`);
  if (s.acMagnitude !== undefined) {
    parts.push(`${si(s.acMagnitude, u)} AC${s.acPhase ? ` at a phase of ${sayNumber(s.acPhase)} degrees` : ''}`);
  }
  return parts.join(', ');
}

/** "a 5 volt source", "a sine wave source of 10 volts peak at 50 hertz". */
function sourceAdj(el: CircuitElement): string {
  const s = el.source ?? {};
  const u = sourceUnit(el);
  const noun = el.kind === 'I' ? 'current source' : 'source';
  if (s.waveform) {
    const name = WAVE_NAME[s.waveform.type] ?? 'waveform';
    const d = waveDetails(s.waveform, u);
    return `${aOrAn(name)} ${name} ${noun}${d ? ` of ${d}` : ''}`;
  }
  if (s.dc !== undefined && s.acMagnitude === undefined) return `${aOrAn(sayNumber(s.dc))} ${siAdj(s.dc, u)} ${noun}`;
  if (s.dc === undefined) return `an AC ${noun} of ${si(s.acMagnitude ?? 1, u)}`;
  return `${aOrAn(sayNumber(s.dc))} ${siAdj(s.dc, u)} DC ${noun} with ${si(s.acMagnitude ?? 1, u)} AC`;
}

function aOrAn(next: string): string {
  return /^(8|11|18|a|e|i|o|u)/i.test(next) && !/^(one|uni|eu)/i.test(next) ? 'an' : 'a';
}

/** Value in words for any element: "10 kilo-ohms", "5 volts DC", "model 1N4148", "closed". */
function valueSay(el: CircuitElement): string {
  const unit = VALUE_UNIT[el.kind];
  if (unit && el.value !== undefined) return si(el.value, unit);
  if (el.kind === 'V' || el.kind === 'I') return sourceSay(el);
  if (el.kind === 'D') return `model ${nm(el.model ?? '')}`;
  if (el.kind === 'S') return el.switchState ?? 'state not given';
  return '';
}

/** Short phrase used in chains: "R1 10 kilo-ohms", "LED D1", "diode D1". */
function shortSay(el: CircuitElement): string {
  if (el.kind === 'D') return `${typeWord(el)} ${nm(el.name)}`;
  if (el.kind === 'S') return `switch ${nm(el.name)}, ${valueSay(el)}`;
  return `${nm(el.name)} ${valueSay(el)}`;
}

/** Where the terminals are: "between node in and node out", "anode at node a, cathode at ground". */
function terminalsSay(el: CircuitElement): string {
  const [a, b] = el.nodes;
  switch (el.kind) {
    case 'V':
      return `positive terminal at ${nodeWord(a)}, negative terminal at ${nodeWord(b)}`;
    case 'I':
      return `current flows through it from ${nodeWord(a)} to ${nodeWord(b)}`;
    case 'D':
      return `anode at ${nodeWord(a)}, cathode at ${nodeWord(b)}`;
    default:
      return a === b ? `with both ends on ${nodeWord(a)}` : `between ${nodeWord(a)} and ${nodeWord(b)}`;
  }
}

function linkWord(el: CircuitElement, terminal: 0 | 1): string {
  const n = nodeWord(el.nodes[terminal]);
  switch (el.kind) {
    case 'V':
      return `follow ${terminal === 0 ? 'positive' : 'negative'} terminal to ${n}`;
    case 'D':
      return `follow ${terminal === 0 ? 'anode' : 'cathode'} to ${n}`;
    default:
      return `follow wire to ${n}`;
  }
}

function countsSay(els: CircuitElement[]): string {
  const order: ElementKind[] = ['V', 'I', 'R', 'C', 'L', 'D', 'S'];
  const phrases: string[] = [];
  for (const k of order) {
    const group = els.filter((e) => e.kind === k);
    if (k === 'D') {
      const leds = group.filter(isLed).length;
      if (group.length - leds > 0) phrases.push(plural(group.length - leds, 'diode'));
      if (leds > 0) phrases.push(plural(leds, 'LED'));
    } else if (group.length > 0) {
      phrases.push(plural(group.length, TYPE_WORD[k], k === 'S' ? 'switches' : undefined));
    }
  }
  return listJoin(phrases);
}

const NUM_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const DEN_WORDS: Record<number, [string, string]> = {
  2: ['half', 'halves'],
  3: ['third', 'thirds'],
  4: ['quarter', 'quarters'],
  5: ['fifth', 'fifths'],
  6: ['sixth', 'sixths'],
  7: ['seventh', 'sevenths'],
  8: ['eighth', 'eighths'],
  9: ['ninth', 'ninths'],
  10: ['tenth', 'tenths'],
};

/** 2/3 → "two thirds", 0.5 → "one half", otherwise "41.7 percent". */
export function fractionWords(r: number): string {
  for (let d = 2; d <= 10; d++) {
    const n = Math.round(r * d);
    if (n > 0 && n < d && Math.abs(n / d - r) < 1e-9 && gcd(n, d) === 1) {
      return `${NUM_WORDS[n]} ${DEN_WORDS[d][n === 1 ? 0 : 1]}`;
    }
  }
  return `${fmtNumber(r * 100)} percent`;
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

function driveWord(p: PatternMatch): string {
  return p.drive?.kind === 'peak' ? ' peak' : p.drive?.kind === 'ac' ? ' AC' : '';
}

// ---------------------------------------------------------------------------
// Patterns: names, purposes, key facts
// ---------------------------------------------------------------------------

interface PatternText {
  /** One sentence: what it does. */
  purpose: string;
  /** Plain-language explanation (neurodivergent mode). */
  summary: string;
  /** Key result for the overview: "cutoff frequency 159 hertz". */
  key?: string;
}

function patternText(p: PatternMatch, a: Analysis): PatternText {
  const el = (n: string) => a.elements.get(n) as CircuitElement;
  const fc = p.cutoffHz !== undefined ? si(p.cutoffHz, UNITS.hertz) : '';
  const out = p.outputNode !== undefined ? nodeWord(p.outputNode) : '';
  switch (p.id) {
    case 'voltage-divider': {
      const [x, y] = p.elements.map(nm);
      const key = p.outputVolts !== undefined ? `output ${si(p.outputVolts, UNITS.volt)}${driveWord(p)} at ${out}` : `output at ${out}`;
      return {
        purpose: 'It makes a smaller voltage from a bigger one.',
        summary:
          `A voltage divider makes a smaller voltage from a bigger one. ${x} and ${y} share the source voltage in proportion to their sizes, ` +
          (p.outputVolts !== undefined
            ? `so ${out} sits at ${si(p.outputVolts, UNITS.volt)}${driveWord(p)}, ${fractionWords(p.ratio as number)} of the source.`
            : `so ${out} gets ${fractionWords(p.ratio as number)} of the source voltage.`),
        key,
      };
    }
    case 'rc-lowpass':
    case 'rl-lowpass':
      return {
        purpose: 'It lets slow signals through and weakens fast ones.',
        summary:
          `A low-pass filter lets slow signals through and weakens fast ones. Signals below about ${fc} pass almost unchanged; ` +
          `faster signals come out smaller the faster they are. The output is taken at ${out}.`,
        key: `cutoff frequency ${fc}`,
      };
    case 'rc-highpass':
    case 'rl-highpass':
      return {
        purpose: 'It blocks slow signals and steady DC, and lets fast ones through.',
        summary:
          `A high-pass filter blocks steady DC and slow signals, and lets fast ones through. Signals above about ${fc} pass almost unchanged; ` +
          `slower signals come out smaller the slower they are. The output is taken at ${out}.`,
        key: `cutoff frequency ${fc}`,
      };
    case 'rlc-series': {
      const f0 = si(p.resonantHz as number, UNITS.hertz);
      const r = p.elements.map(el).find((e) => e.kind === 'R') as CircuitElement;
      return {
        purpose: 'It resonates: at one frequency the inductor and capacitor cancel out and the most current flows.',
        summary:
          `A series RLC circuit picks out one frequency, like tuning a radio. At about ${f0} the inductor and the capacitor cancel each other out, ` +
          `so the most current flows. ${nm(r.name)} sets how sharp that peak is.`,
        key: `resonant frequency ${f0}`,
      };
    }
    case 'rlc-parallel': {
      const f0 = si(p.resonantHz as number, UNITS.hertz);
      return {
        purpose: 'It resonates: at one frequency the inductor and capacitor together let the least current through.',
        summary:
          `A parallel RLC circuit, also called a tank circuit, picks out one frequency. At about ${f0} the inductor and the capacitor pass energy ` +
          `back and forth between them, so the tank draws the least current from the source.`,
        key: `resonant frequency ${f0}`,
      };
    }
    case 'half-wave-rectifier': {
      const d = p.elements.map(el).find((e) => e.kind === 'D') as CircuitElement;
      const r = p.elements.map(el).find((e) => e.kind === 'R') as CircuitElement;
      const halves = p.forwardBiased ? 'positive' : 'negative';
      let summary =
        `A half-wave rectifier turns alternating current into pulsing direct current. The diode ${nm(d.name)} lets current through one way only, ` +
        `so the load ${nm(r.name)} sees only the ${halves} halves of the wave.`;
      if (p.outputVolts !== undefined) {
        summary += ` The output peaks at about ${si(p.outputVolts, UNITS.volt)}, assuming the usual ${siAdj(p.forwardVolts as number, UNITS.volt)} drop across the diode.`;
      }
      if (p.drive?.kind === 'dc') summary += ' With a steady DC source there is nothing to rectify: the diode simply conducts or blocks.';
      return {
        purpose: 'It turns alternating current into pulsing direct current.',
        summary,
        key: p.outputVolts !== undefined ? `output peaks about ${si(p.outputVolts, UNITS.volt)}` : undefined,
      };
    }
    case 'led-resistor': {
      const d = p.elements.map(el).find((e) => e.kind === 'D') as CircuitElement;
      const r = p.elements.map(el).find((e) => e.kind === 'R') as CircuitElement;
      const vf = siAdj(p.forwardVolts as number, UNITS.volt);
      let summary = `The resistor ${nm(r.name)} limits the current so the LED ${nm(d.name)} can light without burning out.`;
      let key: string | undefined;
      if (p.forwardBiased === false) {
        summary += ' But the LED is connected backwards for this source, so no current flows and it stays dark.';
        key = 'LED connected backwards';
      } else if (p.ledCurrent !== undefined && p.drive) {
        const i = p.ledCurrent;
        const src = si(Math.abs(p.drive.value), UNITS.volt);
        if (i <= 0) {
          summary += ` The ${src} source is not above the assumed ${vf} LED drop, so the LED will not light.`;
          key = 'source too low to light the LED';
        } else {
          summary += ` With ${src} from the source and an assumed ${vf} drop across the LED, about ${si(i, UNITS.amp)} flows`;
          if (i > 0.03) summary += ', which is more than most small LEDs can take (about 20 milliamps); a bigger resistor would be safer.';
          else if (i < 0.001) summary += ', so the LED will be very dim.';
          else summary += ', a typical current for a small indicator LED.';
          key = `LED current about ${si(i, UNITS.amp)}`;
        }
      }
      return { purpose: 'The resistor limits the current so the LED lights without burning out.', summary, key };
    }
  }
}

// ---------------------------------------------------------------------------
// Structure speech
// ---------------------------------------------------------------------------

/** "R2 and R3 in parallel, then in series with R1". */
export function sayTree(t: SPTree): string {
  if (t.type === 'element') return nm(t.name);
  const simple = t.parts.filter((p) => p.type === 'element').map((p) => nm((p as { name: string }).name));
  const complex = t.parts.filter((p) => p.type !== 'element');
  if (complex.length === 0) return `${listJoin(simple)} in ${t.type}`;
  if (complex.length === 1 && simple.length > 0) return `${sayTree(complex[0])}, then in ${t.type} with ${listJoin(simple)}`;
  return `${t.parts.length} parts in ${t.type}: ${t.parts.map((p, i) => `${ordinal(i + 1)}, ${sayTree(p)}`).join('; ')}`;
}

function blockLabel(t: SPTree): string {
  if (t.type === 'element') return nm(t.name);
  if (t.parts.length === 2 && t.parts.every((p) => p.type === 'element')) return `${sayTree(t)}`;
  return `${capitalise(t.type)} group of ${t.parts.length}`;
}

// ---------------------------------------------------------------------------
// Tree
// ---------------------------------------------------------------------------

function wiresOf(el: CircuitElement): string[] {
  return [wireSvgId(el.name, 0), wireSvgId(el.name, 1)];
}

function highlightAll(names: string[], a: Analysis): string[] {
  const ids: string[] = [];
  for (const n of names) {
    const el = a.elements.get(n);
    if (!el) continue;
    ids.push(compSvgId(n), ...wiresOf(el));
  }
  return ids;
}

function isResistive(a: Analysis): boolean {
  return a.netlist.elements.every((e) => e.kind === 'R' || e.kind === 'V' || e.kind === 'I');
}

function componentNode(el: CircuitElement, a: Analysis): NavNode {
  const name = nm(el.name);
  const tw = typeWord(el);
  const normal = `${tw} ${name}, ${valueSay(el)}, ${terminalsSay(el)}`;
  const extra: string[] = [];
  for (const t of [0, 1] as const) {
    const n = el.nodes[t];
    if (t === 1 && n === el.nodes[0]) break;
    const others = (a.nodes.find((x) => x.name === n)?.elements ?? []).filter((e) => e !== el.name).map(nm);
    extra.push(others.length ? `At ${nodeWord(n)} it meets ${listJoin(others)}.` : `Nothing else connects at ${nodeWord(n)}.`);
  }
  const role = a.pattern?.roles[el.name];
  if (role && a.pattern) extra.push(`In this ${a.pattern.name.toLowerCase()}, it is the ${role}.`);
  if (a.dc && isResistive(a)) {
    const i = a.dc.currents.get(el.name);
    if (i !== undefined) {
      if (el.kind === 'R') {
        const v = Math.abs(i * (el.value as number));
        extra.push(`It carries ${si(Math.abs(i), UNITS.amp)} and drops ${si(v, UNITS.volt)}.`);
      } else if (el.kind === 'V') {
        extra.push(i <= 0 ? `It supplies ${si(-i, UNITS.amp)}.` : `It absorbs ${si(i, UNITS.amp)}.`);
      }
    }
  }
  if (el.kind === 'S' && el.control?.length) extra.push(`It is controlled by ${listJoin(el.control.map(nm))}.`);
  extra.push(`Defined on line ${el.line}.`);

  const links: NavLink[] = [];
  for (const t of [0, 1] as const) {
    if (t === 1 && el.nodes[1] === el.nodes[0]) break;
    links.push({ label: linkWord(el, t), targetId: nodeNavId(el.nodes[t]) });
  }
  const purpose = isLed(el) ? LED_PURPOSE : GENERIC_PURPOSE[el.kind];
  return node({
    id: compNavId(el.name),
    kind: isLed(el) ? 'led' : NAV_KIND[el.kind],
    label: `${name} ${tw}`,
    speech: { brief: `${tw} ${name}`, normal, verbose: `${normal}. ${extra.join(' ')}` },
    summary: role ? `${capitalise(role)}. ${purpose}` : purpose,
    links,
    highlight: compSvgId(el.name),
    meta: { element: el.name, highlightIds: wiresOf(el) },
  });
}

function nodeNode(n: Analysis['nodes'][number], a: Analysis): NavNode {
  const word = nodeWord(n.name);
  const names = n.elements.map(nm);
  const v = a.dc && isResistive(a) && !n.isGround ? a.dc.voltages.get(n.name) : undefined;
  const normal = `${word}: connects ${listJoin(names)}${v !== undefined ? `, at ${si(v, UNITS.volt)}` : ''}`;
  const extra: string[] = [`${capitalise(plural(n.degree, 'connection'))}.`];
  if (a.pattern?.outputNode === n.name) extra.push(`This is the output of the ${a.pattern.name.toLowerCase()}.`);
  if (n.degree === 1) extra.push('Only one part connects here, so it is a dead end.');
  if (n.isGround) extra.push('Ground is the 0 volt reference that other voltages are measured from.');
  const wires: string[] = [];
  for (const e of n.elements) {
    const el = a.elements.get(e) as CircuitElement;
    if (el.nodes[0] === n.name) wires.push(wireSvgId(e, 0));
    if (el.nodes[1] === n.name) wires.push(wireSvgId(e, 1));
  }
  const summary = n.isGround
    ? `Ground is the reference point of the circuit, at 0 volts. ${listJoin(names)} ${names.length === 1 ? 'connects' : 'connect'} to it.`
    : `A node is a point where wires meet. ${listJoin(names)} ${names.length === 1 ? 'connects' : 'meet'} here.` +
      (a.pattern?.outputNode === n.name ? ' This is where the output is taken.' : '');
  return node({
    id: nodeNavId(n.name),
    kind: n.isGround ? 'ground' : 'node',
    label: n.isGround ? 'ground' : `node ${cleanText(n.name) || '?'}`,
    speech: { brief: word, normal, verbose: `${normal}. ${extra.join(' ')}` },
    summary,
    links: n.elements.map((e) => ({ label: `go to ${typeWord(a.elements.get(e) as CircuitElement)} ${nm(e)}`, targetId: compNavId(e) })),
    highlight: nodeSvgId(n.name),
    meta: { node: n.name, highlightIds: wires },
  });
}

function structureNode(t: SPTree, id: string, a: Analysis): NavNode {
  if (t.type === 'element') {
    const el = a.elements.get(t.name) as CircuitElement;
    const name = nm(el.name);
    return node({
      id,
      kind: 'structure-part',
      label: name,
      speech: {
        brief: `${typeWord(el)} ${name}`,
        normal: `${typeWord(el)} ${name}, ${valueSay(el)}`,
        verbose: `${typeWord(el)} ${name}, ${valueSay(el)}, from ${nodeWord(t.from)} to ${nodeWord(t.to)}`,
      },
      links: [{ label: `go to ${typeWord(el)} ${name}`, targetId: compNavId(el.name) }],
      highlight: compSvgId(el.name),
      meta: { highlightIds: wiresOf(el) },
    });
  }
  const ohms = treeOhms(t, a.elements);
  const valuePart = ohms !== null ? `, together ${si(ohms, UNITS.ohm)}` : '';
  const normal = `${sayTree(t)}${valuePart}, between ${nodeWord(t.from)} and ${nodeWord(t.to)}`;
  const rule =
    t.type === 'series'
      ? `In series the same current flows through each part${ohms !== null ? ', and the resistances add up' : ''}.`
      : `In parallel every part has the same voltage across it${ohms !== null ? ', and the combined resistance is less than the smallest one' : ''}.`;
  return node({
    id,
    kind: t.type,
    label: blockLabel(t),
    speech: {
      brief: `${t.type} group, ${plural(t.parts.length, 'part')}`,
      normal,
      verbose: `${normal}. ${rule}`,
    },
    summary:
      t.type === 'series'
        ? 'Series means one after another, like beads on a string: the same current goes through each part.'
        : 'Parallel means side by side between the same two nodes: each part gets the same voltage.',
    children: t.parts.map((p, i) => structureNode(p, `${id}-${i + 1}`, a)),
    meta: { highlightIds: highlightAll(leaves(t), a) },
  });
}

function structureCategory(a: Analysis): NavNode {
  const s = a.structure;
  const passives = a.netlist.elements.filter((e) => e.kind !== 'V' && e.kind !== 'I');
  let normal: string;
  let blocks = s.blocks;
  let children: NavNode[];
  if (passives.length === 0) {
    normal = 'There are no parts besides the sources.';
    children = [];
  } else if (s.fullyReduced && s.blocks.length === 1) {
    const b = s.blocks[0];
    const ohms = treeOhms(b, a.elements);
    const across =
      a.sources.length === 1 ? `connected across ${nm(a.sources[0].name)}` : `between ${nodeWord(b.from)} and ${nodeWord(b.to)}`;
    normal = `${sayTree(b)}, ${across}${ohms !== null && b.type !== 'element' ? `, together ${si(ohms, UNITS.ohm)}` : ''}`;
    // Flatten the single top block so its parts are the first level.
    blocks = b.type === 'element' ? [b] : b.parts;
    children = blocks.map((p, i) => structureNode(p, `structure-${i + 1}`, a));
  } else if (s.fullyReduced) {
    normal = `${plural(s.blocks.length, 'group')} between the source terminals: ${s.blocks
      .map((b, i) => `${ordinal(i + 1)}, ${sayTree(b)} between ${nodeWord(b.from)} and ${nodeWord(b.to)}`)
      .join('; ')}`;
    children = blocks.map((p, i) => structureNode(p, `structure-${i + 1}`, a));
  } else if (s.blocks.length === 0) {
    normal = 'No part carries current, so there is no series or parallel structure to describe';
    children = [];
  } else {
    const prot = new Set(s.protectedNodes);
    const joints = [...new Set(s.blocks.flatMap((b) => [b.from, b.to]))].filter((n) => !prot.has(n));
    normal =
      `Not fully series-parallel. After combining every series and parallel pair, ${plural(s.blocks.length, 'part')} remain` +
      (joints.length ? `, meeting at ${listJoin(joints.map(nodeWord))}, where three or more parts join` : '') +
      '. This is a bridge-like network, so it cannot be simplified step by step';
    children = blocks.map((p, i) => structureNode(p, `structure-${i + 1}`, a));
  }
  if (s.dangling.length) {
    normal += `. ${listJoin(s.dangling.map(nm))} ${s.dangling.length === 1 ? 'leads' : 'lead'} to a dead end and ${s.dangling.length === 1 ? 'carries' : 'carry'} no current`;
  }
  return node({
    id: 'structure',
    kind: 'category',
    label: 'Structure',
    speech: {
      brief: `Structure, ${s.fullyReduced ? 'series-parallel' : 'not series-parallel'}`,
      normal: `Structure: ${normal}.`,
      verbose:
        `Structure: ${normal}. Series means one after another with the same current; parallel means side by side between the same two nodes, with the same voltage.`,
    },
    summary:
      'This shows how the parts are grouped. Series means one after another, so the same current flows through each. Parallel means side by side, so each gets the same voltage.',
    children,
  });
}

function analysisCategory(a: Analysis, allWarnings: CircuitWarning[]): { node: NavNode; facts: string[] } {
  const kids: NavNode[] = [];
  const facts: string[] = [];
  const p = a.pattern;
  const nodeLinks = (names: string[]): NavLink[] =>
    names.map((n) => ({ label: `go to ${typeWord(a.elements.get(n) as CircuitElement)} ${nm(n)}`, targetId: compNavId(n) }));

  if (p) {
    const txt = patternText(p, a);
    const roles = Object.entries(p.roles).map(([n, r]) => `${nm(n)} is the ${r}`);
    kids.push(
      node({
        id: 'analysis-pattern',
        kind: 'pattern',
        label: p.name,
        speech: {
          brief: p.name,
          normal: `Recognised pattern: ${p.name}. ${txt.purpose}`,
          verbose: `Recognised pattern: ${p.name}. ${txt.purpose} ${roles.join('. ')}.`,
        },
        summary: txt.summary,
        links: nodeLinks([p.source, ...p.elements]),
        meta: { pattern: p.id, highlightIds: highlightAll([p.source, ...p.elements], a) },
      }),
    );
    facts.push(p.name);
    if (txt.key) facts.push(txt.key);

    if (p.cutoffHz !== undefined) {
      const fc = si(p.cutoffHz, UNITS.hertz);
      const isRC = p.id.startsWith('rc');
      const r = p.elements.map((n) => a.elements.get(n) as CircuitElement).find((e) => e.kind === 'R') as CircuitElement;
      const x = p.elements.map((n) => a.elements.get(n) as CircuitElement).find((e) => e.kind === (isRC ? 'C' : 'L')) as CircuitElement;
      const formula = isRC
        ? `f c equals 1 over 2 pi R C, with R ${si(r.value as number, UNITS.ohm)} and C ${si(x.value as number, UNITS.farad)}`
        : `f c equals R over 2 pi L, with R ${si(r.value as number, UNITS.ohm)} and L ${si(x.value as number, UNITS.henry)}`;
      kids.push(
        node({
          id: 'analysis-cutoff',
          kind: 'cutoff-frequency',
          label: 'Cutoff frequency',
          speech: {
            brief: `cutoff ${fc}`,
            normal: `Cutoff frequency: ${fc}`,
            verbose: `Cutoff frequency: ${fc}, from ${formula}. At this frequency the output is about 0.707 of the input, which is 3 decibels down.`,
          },
          summary: `The cutoff frequency, about ${fc}, is where the filter starts to cut signals down.`,
          meta: { value: p.cutoffHz, highlightIds: highlightAll(p.elements, a) },
        }),
      );
    }
    if (p.resonantHz !== undefined) {
      const f0 = si(p.resonantHz, UNITS.hertz);
      const extra: string[] = [];
      if (p.qFactor !== undefined) extra.push(`The quality factor Q is ${fmtNumber(p.qFactor)}`);
      if (p.bandwidthHz !== undefined) extra.push(`the bandwidth is ${si(p.bandwidthHz, UNITS.hertz)}`);
      kids.push(
        node({
          id: 'analysis-resonance',
          kind: 'resonant-frequency',
          label: 'Resonant frequency',
          speech: {
            brief: `resonance ${f0}`,
            normal: `Resonant frequency: ${f0}`,
            verbose: `Resonant frequency: ${f0}, from f 0 equals 1 over 2 pi times the square root of L C.${extra.length ? ` ${extra.join(', and ')}.` : ''}`,
          },
          summary: `The circuit responds most strongly at about ${f0}.`,
          meta: { value: p.resonantHz, highlightIds: highlightAll(p.elements, a) },
        }),
      );
    }
    if (p.id === 'voltage-divider') {
      const [x, y] = p.elements.map((n) => a.elements.get(n) as CircuitElement);
      const frac = fractionWords(p.ratio as number);
      const outV = p.outputVolts !== undefined ? `${si(p.outputVolts, UNITS.volt)}${driveWord(p)}` : `${frac} of the source`;
      kids.push(
        node({
          id: 'analysis-divider',
          kind: 'divider-output',
          label: 'Divider output',
          speech: {
            brief: `output ${outV}`,
            normal: `Divider output: ${outV} at ${nodeWord(p.outputNode as string)}, ${frac} of the source`,
            verbose:
              `Divider output: ${outV} at ${nodeWord(p.outputNode as string)}. V out equals V in times ${nm(y.name)} over ${nm(x.name)} plus ${nm(y.name)}, ` +
              `which is ${si(y.value as number, UNITS.ohm)} over ${si((x.value as number) + (y.value as number), UNITS.ohm)}, a ratio of ${fmtNumber(p.ratio as number)}. ` +
              'This holds while nothing else draws current from the output.',
          },
          summary: `The output is ${frac} of the source voltage.`,
          links: [{ label: `go to ${nodeWord(p.outputNode as string)}`, targetId: nodeNavId(p.outputNode as string) }],
          meta: { value: p.outputVolts, ratio: p.ratio, highlightIds: [nodeSvgId(p.outputNode as string)] },
        }),
      );
    }
    if (p.id === 'led-resistor' && p.ledCurrent !== undefined && p.drive) {
      const r = p.elements.map((n) => a.elements.get(n) as CircuitElement).find((e) => e.kind === 'R') as CircuitElement;
      const i = si(p.ledCurrent, UNITS.amp);
      kids.push(
        node({
          id: 'analysis-led-current',
          kind: 'led-current',
          label: 'LED current',
          speech: {
            brief: `LED current ${i}`,
            normal: `LED current: about ${i}, assuming a ${siAdj(p.forwardVolts as number, UNITS.volt)} forward drop across the LED`,
            verbose:
              `LED current: about ${i}. The source gives ${si(Math.abs(p.drive.value), UNITS.volt)}; minus an assumed ${siAdj(p.forwardVolts as number, UNITS.volt)} LED drop ` +
              `leaves ${si(Math.max(0, Math.abs(p.drive.value) - (p.forwardVolts as number)), UNITS.volt)} across ${nm(r.name)}, and dividing by ${si(r.value as number, UNITS.ohm)} gives the current.`,
          },
          summary: `About ${i} flows through the LED.`,
          meta: { value: p.ledCurrent, highlightIds: highlightAll(p.elements, a) },
        }),
      );
    }
    if (p.id === 'half-wave-rectifier' && p.outputVolts !== undefined) {
      const v = si(p.outputVolts, UNITS.volt);
      kids.push(
        node({
          id: 'analysis-rectifier',
          kind: 'rectifier-output',
          label: 'Rectifier output',
          speech: {
            brief: `output peak ${v}`,
            normal: `Rectifier output: peaks at about ${v} on the ${p.forwardBiased ? 'positive' : 'negative'} half-cycles, assuming a ${siAdj(p.forwardVolts as number, UNITS.volt)} diode drop`,
            verbose:
              `Rectifier output at ${nodeWord(p.outputNode as string)}: peaks at about ${v}, which is the source peak minus an assumed ${siAdj(p.forwardVolts as number, UNITS.volt)} diode drop. ` +
              `During the other half-cycles the diode blocks and the output is 0 volts.`,
          },
          summary: `The output is a series of bumps, each peaking at about ${v}.`,
          meta: { value: p.outputVolts, highlightIds: highlightAll(p.elements, a) },
        }),
      );
    }
  }

  // Equivalent resistance.
  const req = a.req;
  if (req && !(req.ok === false && req.reason === 'not-resistive')) {
    let normal: string;
    let verbose: string;
    let brief: string;
    const src = a.sources[0];
    if (req.ok) {
      const r = si(req.ohms, UNITS.ohm);
      brief = `R equivalent ${r}`;
      normal = `Equivalent resistance: ${r}`;
      if (src) {
        verbose = `Seen by ${nm(src.name)}, all the resistors together act like one ${siAdj(req.ohms, UNITS.ohm)} resistor`;
        const drive = src.kind === 'V' && src.source?.dc !== undefined && !src.source.waveform ? src.source.dc : undefined;
        if (drive !== undefined && req.ohms > 0) verbose += `, so ${nm(src.name)} supplies ${si(Math.abs(drive) / req.ohms, UNITS.amp)}`;
        if (req.ohms === 0) verbose += '. That is a short circuit across the source';
        verbose += `. Worked out step by step: ${sayTree(req.tree)}.`;
      } else {
        verbose = `Between ${nodeWord(req.from)} and ${nodeWord(req.to)}, the resistors act like one ${siAdj(req.ohms, UNITS.ohm)} resistor. Worked out step by step: ${sayTree(req.tree)}.`;
        normal += ` between ${nodeWord(req.from)} and ${nodeWord(req.to)}`;
      }
      facts.push(`equivalent resistance ${r}`);
    } else if (req.reason === 'bridge') {
      brief = 'not series-parallel reducible';
      normal = 'Equivalent resistance: the network is not series-parallel reducible, because it contains a bridge';
      if (req.solvedOhms !== undefined) normal += `. Solving the whole network gives ${si(req.solvedOhms, UNITS.ohm)}`;
      verbose = `${normal}. A bridge has a part connecting two middle points, so no part is simply in series or in parallel with another.`;
      facts.push('not series-parallel reducible');
    } else if (req.reason === 'open') {
      brief = 'no closed path';
      normal = 'Equivalent resistance: no closed path, so no current flows from the source';
      verbose = `${normal}.`;
      facts.push('no closed path for current');
    } else {
      brief = 'not given';
      normal = 'Equivalent resistance is not given because there is more than one source';
      verbose = `${normal}.`;
    }
    kids.push(
      node({
        id: 'analysis-req',
        kind: 'equivalent-resistance',
        label: 'Equivalent resistance',
        speech: { brief, normal, verbose },
        summary:
          req.ok && src
            ? `All the resistors together behave like a single ${siAdj(req.ohms, UNITS.ohm)} resistor connected to the source.`
            : 'Equivalent resistance is the single resistor that could replace the whole network.',
        meta: req.ok ? { value: req.ohms } : { reason: req.reason, ...(req.solvedOhms !== undefined ? { value: req.solvedOhms } : {}) },
      }),
    );
  }

  // DC voltages for resistive circuits.
  if (a.dc && isResistive(a)) {
    const dc = a.dc;
    const vs = a.nodes.filter((n) => !n.isGround).map((n) => `${nodeWord(n.name)} ${si(dc.voltages.get(n.name) as number, UNITS.volt)}`);
    const is = a.netlist.elements
      .filter((e) => e.kind === 'R')
      .map((e) => `${nm(e.name)} ${si(Math.abs(dc.currents.get(e.name) as number), UNITS.amp)}`);
    const idle = a.netlist.elements.filter(
      (e) => e.kind === 'R' && Math.abs(dc.currents.get(e.name) as number) < 1e-12 * Math.max(1, ...[...dc.currents.values()].map(Math.abs)),
    );
    let verbose = `DC voltages measured from ground: ${listJoin(vs)}. Currents: ${listJoin(is)}.`;
    if (idle.length && a.req && a.req.ok === false && a.req.reason === 'bridge') {
      verbose += ` No current flows through ${listJoin(idle.map((e) => nm(e.name)))}, so the bridge is balanced.`;
    } else if (idle.length) {
      verbose += ` No current flows through ${listJoin(idle.map((e) => nm(e.name)))}.`;
    }
    kids.push(
      node({
        id: 'analysis-dc',
        kind: 'dc-solution',
        label: 'DC voltages',
        speech: { brief: 'DC voltages', normal: `DC voltages: ${listJoin(vs)}`, verbose },
        summary: 'These are the steady voltages at each node, measured from ground, and the current through each resistor.',
      }),
    );
  }

  // Topology.
  const nonGround = a.nodes.filter((n) => !n.isGround).length;
  const nodesSay = a.hasGround ? `${plural(nonGround, 'node')} plus ground` : plural(nonGround, 'node');
  const loopsSay = plural(Math.max(0, a.loops), 'independent loop');
  const partsSay = a.parts.length === 1 ? 'all connected' : `in ${a.parts.length} separate parts`;
  kids.push(
    node({
      id: 'analysis-topology',
      kind: 'topology',
      label: 'Loops and connections',
      speech: {
        brief: loopsSay,
        normal: `${capitalise(loopsSay)}; ${plural(a.netlist.elements.length, 'component')} and ${nodesSay}, ${partsSay}`,
        verbose:
          `${capitalise(loopsSay)}, counted as components minus nodes plus connected parts: ${a.netlist.elements.length} minus ${a.nodes.length} plus ${a.parts.length}. ` +
          `There ${a.netlist.elements.length === 1 ? 'is' : 'are'} ${plural(a.netlist.elements.length, 'component')} and ${nodesSay}, ${partsSay}.`,
      },
      summary: 'A loop is a closed path that current can go around. More loops means more paths for the current.',
      meta: { loops: a.loops },
    }),
  );
  facts.push(loopsSay);

  // Warnings.
  if (allWarnings.length) {
    kids.push(
      node({
        id: 'analysis-warnings',
        kind: 'category',
        label: 'Warnings',
        speech: {
          brief: plural(allWarnings.length, 'warning'),
          normal: `Warnings: ${plural(allWarnings.length, 'warning')}`,
          verbose: `Warnings: ${allWarnings.map((w) => w.text).join(' ')}`,
        },
        summary: 'Things that may be mistakes in the netlist, or that limit what can be worked out.',
        children: allWarnings.map((w, i) =>
          node({
            id: `analysis-warning-${i + 1}`,
            kind: 'warning',
            label: `Warning ${i + 1}`,
            speech: { brief: `warning ${i + 1}`, normal: w.text, verbose: w.text },
            links: [
              ...(w.elements ?? []).filter((e) => a.elements.has(e)).map((e) => ({ label: `go to ${nm(e)}`, targetId: compNavId(e) })),
              ...(w.nodes ?? []).map((n) => ({ label: `go to ${nodeWord(n)}`, targetId: nodeNavId(n) })),
            ],
            meta: { highlightIds: [...highlightAll(w.elements ?? [], a), ...(w.nodes ?? []).map(nodeSvgId)] },
          }),
        ),
      }),
    );
    facts.push(plural(allWarnings.length, 'warning'));
  } else {
    facts.push('no warnings');
  }

  return {
    node: node({
      id: 'analysis',
      kind: 'category',
      label: 'Analysis',
      speech: {
        brief: 'Analysis',
        normal: `Analysis: ${listJoin(facts)}.`,
        verbose: `Analysis: ${listJoin(facts)}. Items: ${listJoin(kids.map((k) => k.label))}.`,
      },
      summary: 'What the circuit does and the key numbers worked out from it.',
      children: kids,
    }),
    facts,
  };
}

/** Root one-sentence overview. */
function overview(a: Analysis, key: string | undefined): string {
  const p = a.pattern;
  const title = a.netlist.title;
  const others = a.netlist.elements.filter((e) => e.kind !== 'V' && e.kind !== 'I');
  if (p && p.mid !== undefined) {
    const src = a.elements.get(p.source) as CircuitElement;
    const [x, y] = p.elements.map((n) => a.elements.get(n) as CircuitElement);
    const to = p.ret === GROUND ? 'ground' : nodeWord(p.ret);
    return `${p.name}: ${sourceAdj(src)}, ${shortSay(x)} in series, ${shortSay(y)} to ${to}${key ? `, ${key}` : ''}.`;
  }
  if (p) {
    const src = a.elements.get(p.source) as CircuitElement;
    const parts = listJoin(p.elements.map((n) => shortSay(a.elements.get(n) as CircuitElement)));
    const how = p.id === 'rlc-series' ? `${parts} in series` : `${sayTree(a.structure.blocks[0])}`;
    return `${p.name}: ${sourceAdj(src)} driving ${how}${key ? `, ${key}` : ''}.`;
  }
  const head = title ? capitalise(title) : 'Circuit';
  let body: string;
  if (a.sources.length > 0) {
    body = `${listJoin(a.sources.map(sourceAdj))} driving ${others.length ? countsSay(others) : 'nothing'}`;
  } else {
    body = `${countsSay(others)} with no source`;
  }
  const req = a.req;
  if (req?.ok) body += `, equivalent resistance ${si(req.ohms, UNITS.ohm)}`;
  else if (req && req.reason === 'bridge') body += ', not series-parallel reducible';
  return `${head}: ${body}.`;
}

function rootLabel(a: Analysis): string {
  if (a.pattern) return a.pattern.name;
  const t = a.netlist.title;
  if (!t) return 'Circuit';
  return t.split(' ').slice(0, 6).join(' ');
}

function rootSummary(a: Analysis): string {
  if (a.pattern) return patternText(a.pattern, a).summary;
  const src = a.sources[0];
  const req = a.req;
  const nR = a.netlist.elements.filter((e) => e.kind === 'R').length;
  if (src && a.sources.length === 1 && req?.ok) {
    const drive = src.kind === 'V' && src.source?.dc !== undefined && !src.source.waveform ? src.source.dc : undefined;
    let s = `A source pushes current through ${plural(nR, 'resistor')}. Together they act like one ${siAdj(req.ohms, UNITS.ohm)} resistor`;
    if (drive !== undefined && req.ohms > 0) s += `, so the ${siAdj(Math.abs(drive), UNITS.volt)} source supplies ${si(Math.abs(drive) / req.ohms, UNITS.amp)}`;
    return `${s}.`;
  }
  if (src && req && req.ok === false && req.reason === 'bridge') {
    let s = `A source drives ${plural(nR, 'resistor')} arranged as a bridge, which cannot be simplified step by step into series and parallel parts.`;
    if (req.solvedOhms !== undefined) s += ` Solving the whole network shows they act like one ${siAdj(req.solvedOhms, UNITS.ohm)} resistor.`;
    return s;
  }
  const others = a.netlist.elements.filter((e) => e.kind !== 'V' && e.kind !== 'I');
  return `This circuit has ${countsSay(a.netlist.elements)}. ${others.length ? 'Explore the components and nodes to follow how they are wired.' : ''}`.trim();
}

/** Analyse a parsed netlist and build the NavNode tree. */
export function buildTree(a: Analysis): { tree: NavNode; warnings: string[] } {
  const allWarnings: CircuitWarning[] = [...a.netlist.warnings.map((text) => ({ text })), ...a.warnings];
  const comps = a.netlist.elements.map((e) => componentNode(e, a));
  const nodeOrder = [...a.nodes.filter((n) => !n.isGround), ...a.nodes.filter((n) => n.isGround)];
  const nodeKids = nodeOrder.map((n) => nodeNode(n, a));
  const analysisCat = analysisCategory(a, allWarnings);
  const key = a.pattern ? patternText(a.pattern, a).key : undefined;
  const normal = overview(a, key);
  const label = rootLabel(a);
  const titleBit = a.netlist.title ? ` Title: ${a.netlist.title}.` : '';
  const counts = `It has ${plural(a.netlist.elements.length, 'component')}: ${countsSay(a.netlist.elements)}, connected at ${plural(a.nodes.filter((n) => !n.isGround).length, 'node')}${a.hasGround ? ' plus ground' : ''}, with ${plural(Math.max(0, a.loops), 'independent loop')}.`;
  const purpose = a.pattern ? ` ${patternText(a.pattern, a).purpose}` : '';
  const warn = allWarnings.length ? ` There ${allWarnings.length === 1 ? 'is' : 'are'} ${plural(allWarnings.length, 'warning')}; see Analysis.` : '';

  const tree = node({
    id: 'circuit',
    kind: 'circuit',
    label,
    speech: { brief: label, normal, verbose: `${normal}${titleBit} ${counts}${purpose}${warn}` },
    summary: rootSummary(a),
    children: [
      node({
        id: 'components',
        kind: 'category',
        label: 'Components',
        speech: {
          brief: `Components, ${a.netlist.elements.length}`,
          normal: `Components: ${listJoin(a.netlist.elements.map((e) => nm(e.name)))}`,
          verbose: `${capitalise(plural(a.netlist.elements.length, 'component'))}: ${listJoin(a.netlist.elements.map((e) => `${typeWord(e)} ${nm(e.name)}`))}. On a component, follow its wires to the nodes it connects.`,
        },
        summary: 'Every part of the circuit. From each one you can follow its wires to the nodes it connects to.',
        children: comps,
      }),
      node({
        id: 'nodes',
        kind: 'category',
        label: 'Nodes',
        speech: {
          brief: `Nodes, ${a.nodes.length}`,
          normal: `Nodes: ${listJoin(nodeOrder.map((n) => (n.isGround ? 'ground' : cleanText(n.name) || '?')))}`,
          verbose: `${capitalise(plural(a.nodes.length, 'node'))}${a.hasGround ? ', including ground' : ''}. A node is a point where wires meet; from each one you can go to the parts connected there.`,
        },
        summary: 'The connection points. From each one you can go to every part connected there.',
        children: nodeKids,
      }),
      structureCategory(a),
      analysisCat.node,
    ],
    meta: { graph: buildGraph(a), title: a.netlist.title },
  });
  return { tree, warnings: allWarnings.map((w) => w.text) };
}

/** Parse, analyse and describe netlist text. Throws ParseError for bad input. */
export function describeCircuit(text: string): ModuleResult {
  const netlist = parseNetlist(text);
  return buildTree(analyse(netlist));
}
