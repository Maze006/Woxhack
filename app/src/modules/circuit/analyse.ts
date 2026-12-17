/**
 * Circuit analysis (pure): node graph, series/parallel reduction, equivalent resistance,
 * DC operating point for resistive circuits, loop count, warnings and the pattern library.
 * Everything here is rule-based and deterministic.
 */
import { GROUND, cleanText } from './spice';
import type { CircuitElement, Netlist } from './spice';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Series/parallel structure. `from`/`to` are the block's end nodes. */
export type SPTree =
  | { type: 'element'; name: string; from: string; to: string }
  | { type: 'series' | 'parallel'; parts: SPTree[]; from: string; to: string };

export interface NodeInfo {
  name: string;
  isGround: boolean;
  /** Names of elements with a terminal here (an element shorted onto this node appears once). */
  elements: string[];
  /** Number of element terminals at this node. */
  degree: number;
}

export interface Reduction {
  /** What is left after combining every series and parallel pair. */
  blocks: SPTree[];
  /** Elements removed because they lead to a dead end (no current can flow). */
  dangling: string[];
}

export interface StructureResult extends Reduction {
  /** Nodes that were never merged away: ground and every source terminal. */
  protectedNodes: string[];
  /** True when the passive network collapsed completely onto the protected nodes. */
  fullyReduced: boolean;
}

export type ReqResult =
  | { ok: true; ohms: number; tree: SPTree; from: string; to: string }
  | {
      ok: false;
      reason: 'multiple-sources' | 'not-resistive' | 'open' | 'bridge';
      /** Elements left after reduction (for 'bridge'). */
      remaining?: number;
      /** R_eq from solving the whole network, when that was possible. */
      solvedOhms?: number;
    };

export interface DcSolution {
  /** Volts at each node relative to ground (ground is 0). */
  voltages: Map<string, number>;
  /**
   * Current in amps through each element, flowing from its first node to its second inside the
   * element (SPICE convention, so a source that supplies power has a negative current).
   */
  currents: Map<string, number>;
}

export type PatternId =
  | 'voltage-divider'
  | 'rc-lowpass'
  | 'rc-highpass'
  | 'rl-lowpass'
  | 'rl-highpass'
  | 'rlc-series'
  | 'rlc-parallel'
  | 'half-wave-rectifier'
  | 'led-resistor';

export interface SourceDrive {
  /** Signed volts (or amps) at the source's hot terminal relative to its return. */
  value: number;
  /** What `value` is: a DC level, the peak of a sine or pulse, or an AC magnitude. */
  kind: 'dc' | 'peak' | 'ac';
}

export interface PatternMatch {
  id: PatternId;
  /** "RC low-pass filter". */
  name: string;
  source: string;
  /** Non-source elements, in order from the source's hot side. */
  elements: string[];
  /** Source terminal on the driven side, and the return side (usually ground). */
  hot: string;
  ret: string;
  /** For two-element chains: the node between the two parts. */
  mid?: string;
  /** Node where the output is taken (filters, divider, rectifier). */
  outputNode?: string;
  /** What each element does here, e.g. { R1: "series resistor" }. */
  roles: Record<string, string>;
  cutoffHz?: number;
  resonantHz?: number;
  qFactor?: number;
  bandwidthHz?: number;
  /** Divider ratio R2 / (R1 + R2). */
  ratio?: number;
  /** Divider output (same kind as the drive), or the rectifier's peak output. */
  outputVolts?: number;
  drive?: SourceDrive;
  /** LED pattern. */
  ledCurrent?: number;
  forwardVolts?: number;
  /** Diode patterns: whether the diode conducts for a positive drive. */
  forwardBiased?: boolean;
}

export interface CircuitWarning {
  text: string;
  elements?: string[];
  nodes?: string[];
}

export interface Analysis {
  netlist: Netlist;
  elements: Map<string, CircuitElement>;
  nodes: NodeInfo[];
  hasGround: boolean;
  sources: CircuitElement[];
  /** Connected parts, as lists of element names. The first is the main part. */
  parts: string[][];
  /** Independent loops: E − N + P. */
  loops: number;
  structure: StructureResult;
  req: ReqResult | null;
  /** DC operating point, for circuits made only of resistors and DC sources. */
  dc: DcSolution | null;
  pattern: PatternMatch | null;
  warnings: CircuitWarning[];
}

/** Assumed forward drop of an LED (stated whenever it is used). */
export const LED_FORWARD_VOLTS = 2;
/** Assumed forward drop of a silicon diode. */
export const DIODE_FORWARD_VOLTS = 0.7;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

export function isLed(el: CircuitElement): boolean {
  return el.kind === 'D' && !!el.model && el.model.toLowerCase().includes('led');
}

function isSource(el: CircuitElement): boolean {
  return el.kind === 'V' || el.kind === 'I';
}

function isSelfLoop(el: CircuitElement): boolean {
  return el.nodes[0] === el.nodes[1];
}

/** The node at the other end of `el` from `node`, or null if `el` does not touch `node`. */
function otherEnd(el: CircuitElement, node: string): string | null {
  if (el.nodes[0] === node) return el.nodes[1];
  if (el.nodes[1] === node) return el.nodes[0];
  return null;
}

/** Element names in a structure tree, left to right. */
export function leaves(t: SPTree): string[] {
  return t.type === 'element' ? [t.name] : t.parts.flatMap(leaves);
}

function reverse(t: SPTree): SPTree {
  if (t.type === 'element') return { ...t, from: t.to, to: t.from };
  const parts = t.type === 'series' ? [...t.parts].reverse().map(reverse) : t.parts.map(reverse);
  return { type: t.type, parts, from: t.to, to: t.from };
}

function orient(t: SPTree, from: string): SPTree {
  return t.from === from ? t : reverse(t);
}

function combine(type: 'series' | 'parallel', a: SPTree, b: SPTree, from: string, to: string): SPTree {
  const parts: SPTree[] = [];
  for (const p of [a, b]) {
    if (p.type === type) parts.push(...p.parts);
    else parts.push(p);
  }
  return { type, parts, from, to };
}

/** Value of a structure tree when every leaf is a resistor; null otherwise. */
export function treeOhms(t: SPTree, els: Map<string, CircuitElement>): number | null {
  if (t.type === 'element') {
    const el = els.get(t.name);
    return el && el.kind === 'R' && el.value !== undefined ? el.value : null;
  }
  const vals = t.parts.map((p) => treeOhms(p, els));
  if (vals.some((v) => v === null)) return null;
  const nums = vals as number[];
  if (t.type === 'series') return nums.reduce((s, v) => s + v, 0);
  if (nums.some((v) => v === 0)) return 0;
  return 1 / nums.reduce((s, v) => s + 1 / v, 0);
}

// ---------------------------------------------------------------------------
// Series/parallel reduction
// ---------------------------------------------------------------------------

/**
 * Repeatedly merge parallel edges (same node pair) and series edges (an unprotected node with
 * exactly two edges). With `prune`, an edge that ends at an unprotected node with no other
 * edge is removed as a dead end.
 */
export function reduce(
  elements: CircuitElement[],
  protectedNodes: Set<string>,
  prune: boolean,
): Reduction {
  let edges: SPTree[] = elements
    .filter((e) => !isSelfLoop(e))
    .map((e) => ({ type: 'element', name: e.name, from: e.nodes[0], to: e.nodes[1] }));
  const dangling: string[] = [];

  for (let guard = 0; guard < 10000; guard++) {
    // 1. Parallel: same unordered node pair.
    const groups = new Map<string, number[]>();
    edges.forEach((e, i) => {
      const key = [e.from, e.to].sort().join('\u0000');
      const g = groups.get(key);
      if (g) g.push(i);
      else groups.set(key, [i]);
    });
    let merged = false;
    for (const idx of groups.values()) {
      if (idx.length < 2) continue;
      const first = edges[idx[0]];
      let acc: SPTree = first;
      for (const j of idx.slice(1)) acc = combine('parallel', acc, orient(edges[j], first.from), first.from, first.to);
      const drop = new Set(idx.slice(1));
      edges = edges.map((e, i) => (i === idx[0] ? acc : e)).filter((_, i) => !drop.has(i));
      merged = true;
      break;
    }
    if (merged) continue;

    // Incidence.
    const incident = new Map<string, number[]>();
    edges.forEach((e, i) => {
      for (const n of [e.from, e.to]) {
        const list = incident.get(n);
        if (list) list.push(i);
        else incident.set(n, [i]);
      }
    });

    // 2. Series: an unprotected node with exactly two edges.
    let seriesDone = false;
    for (const [n, list] of incident) {
      if (protectedNodes.has(n) || list.length !== 2) continue;
      const [i1, i2] = list;
      const e1 = edges[i1];
      const e2 = edges[i2];
      const x = e1.from === n ? e1.to : e1.from;
      const y = e2.from === n ? e2.to : e2.from;
      const s = combine('series', orient(e1, x), orient(e2, n), x, y);
      edges = edges.map((e, i) => (i === i1 ? s : e)).filter((_, i) => i !== i2);
      seriesDone = true;
      break;
    }
    if (seriesDone) continue;

    // 3. Dead ends.
    if (prune) {
      let pruned = false;
      for (const [n, list] of incident) {
        if (protectedNodes.has(n) || list.length !== 1) continue;
        dangling.push(...leaves(edges[list[0]]));
        edges = edges.filter((_, i) => i !== list[0]);
        pruned = true;
        break;
      }
      if (pruned) continue;
    }
    break;
  }
  return { blocks: edges, dangling };
}

// ---------------------------------------------------------------------------
// DC operating point (modified nodal analysis) — resistors and DC sources only
// ---------------------------------------------------------------------------

/** Solve A x = b by Gaussian elimination with partial pivoting; null if singular. */
function solveLinear(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  let scale = 0;
  for (const row of A) for (const v of row) scale = Math.max(scale, Math.abs(v));
  const eps = (scale || 1) * 1e-12;
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    if (Math.abs(M[piv][col]) < eps) return null;
    [M[col], M[piv]] = [M[piv], M[col]];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r][col] / M[col][col];
      if (f === 0) continue;
      for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

/**
 * DC operating point by modified nodal analysis. Only for circuits whose parts are resistors and
 * sources with a plain DC value, with a ground node. Returns null otherwise, or if the circuit
 * has no unique solution (floating parts, loops of voltage sources).
 */
export function solveDc(netlist: Netlist): DcSolution | null {
  const els = netlist.elements;
  if (!netlist.nodes.includes(GROUND)) return null;
  for (const e of els) {
    if (e.kind === 'R') continue;
    if (isSource(e) && e.source && e.source.dc !== undefined && !e.source.waveform) continue;
    return null;
  }
  const nodeIndex = new Map<string, number>();
  for (const n of netlist.nodes) if (n !== GROUND) nodeIndex.set(n, nodeIndex.size);
  // Zero-ohm resistors become 0 V sources so the matrix stays finite.
  const vsrc = els.filter((e) => e.kind === 'V' || (e.kind === 'R' && e.value === 0));
  const N = nodeIndex.size;
  const size = N + vsrc.length;
  if (size === 0) return null;
  const A = Array.from({ length: size }, () => new Array<number>(size).fill(0));
  const z = new Array<number>(size).fill(0);
  const idx = (n: string) => (n === GROUND ? -1 : (nodeIndex.get(n) as number));

  for (const e of els) {
    const a = idx(e.nodes[0]);
    const b = idx(e.nodes[1]);
    if (e.kind === 'R' && e.value !== 0) {
      const g = 1 / (e.value as number);
      if (a >= 0) A[a][a] += g;
      if (b >= 0) A[b][b] += g;
      if (a >= 0 && b >= 0) {
        A[a][b] -= g;
        A[b][a] -= g;
      }
    } else if (e.kind === 'I') {
      const i = e.value as number;
      if (a >= 0) z[a] -= i;
      if (b >= 0) z[b] += i;
    }
  }
  vsrc.forEach((e, k) => {
    const row = N + k;
    const a = idx(e.nodes[0]);
    const b = idx(e.nodes[1]);
    if (a >= 0) {
      A[a][row] += 1;
      A[row][a] += 1;
    }
    if (b >= 0) {
      A[b][row] -= 1;
      A[row][b] -= 1;
    }
    z[row] = e.kind === 'V' ? (e.value as number) : 0;
  });

  const x = solveLinear(A, z);
  if (!x || x.some((v) => !Number.isFinite(v))) return null;
  const voltages = new Map<string, number>();
  for (const n of netlist.nodes) voltages.set(n, n === GROUND ? 0 : x[nodeIndex.get(n) as number]);
  const currents = new Map<string, number>();
  for (const e of els) {
    if (e.kind === 'I') currents.set(e.name, e.value as number);
    else if (e.kind === 'R' && e.value !== 0) {
      currents.set(e.name, ((voltages.get(e.nodes[0]) as number) - (voltages.get(e.nodes[1]) as number)) / (e.value as number));
    }
  }
  vsrc.forEach((e, k) => currents.set(e.name, x[N + k]));
  return { voltages, currents };
}

// ---------------------------------------------------------------------------
// Sources
// ---------------------------------------------------------------------------

/** The level a source drives at: DC value, sine/pulse peak, or AC magnitude. */
export function sourceDrive(el: CircuitElement): SourceDrive | null {
  const s = el.source;
  if (!s) return null;
  if (s.waveform?.type === 'SIN' && s.waveform.args.length >= 2) {
    return { value: s.waveform.args[1], kind: 'peak' };
  }
  if (s.waveform?.type === 'PULSE' && s.waveform.args.length >= 2) {
    return { value: s.waveform.args[1], kind: 'peak' };
  }
  if (s.dc !== undefined && !s.waveform) return { value: s.dc, kind: 'dc' };
  if (s.acMagnitude !== undefined) return { value: s.acMagnitude, kind: 'ac' };
  if (s.dc !== undefined) return { value: s.dc, kind: 'dc' };
  return null;
}

// ---------------------------------------------------------------------------
// Pattern library (matches on structure, never on element names)
// ---------------------------------------------------------------------------

function matchPattern(
  src: CircuitElement,
  passives: CircuitElement[],
  structure: StructureResult,
  els: Map<string, CircuitElement>,
): PatternMatch | null {
  // The hot side is the source terminal that is not ground (the positive one if neither is).
  const flipped = src.nodes[0] === GROUND && src.nodes[1] !== GROUND;
  const hot = flipped ? src.nodes[1] : src.nodes[0];
  const ret = flipped ? src.nodes[0] : src.nodes[1];
  const sign = flipped ? -1 : 1;
  const rawDrive = sourceDrive(src);
  const drive: SourceDrive | undefined = rawDrive ? { value: sign * rawDrive.value, kind: rawDrive.kind } : undefined;
  const base = { source: src.name, hot, ret };

  // Two parts in a chain: source → X → mid → Y → return.
  if (passives.length === 2 && src.kind === 'V') {
    for (const [X, Y] of [
      [passives[0], passives[1]],
      [passives[1], passives[0]],
    ]) {
      const mid = otherEnd(X, hot);
      if (mid === null || mid === hot || mid === ret || otherEnd(Y, mid) !== ret) continue;
      const pair = X.kind + Y.kind;
      const xv = X.value as number;
      const yv = Y.value as number;
      const chain = { ...base, elements: [X.name, Y.name], mid };
      switch (pair) {
        case 'RR': {
          const ratio = yv / (xv + yv);
          const m: PatternMatch = {
            ...chain,
            id: 'voltage-divider',
            name: 'Voltage divider',
            outputNode: mid,
            ratio,
            roles: { [X.name]: 'upper resistor of the divider', [Y.name]: 'lower resistor of the divider; the output is across it' },
          };
          if (drive) {
            m.drive = drive;
            m.outputVolts = drive.value * ratio;
          }
          return m;
        }
        case 'RC':
        case 'CR': {
          const r = pair === 'RC' ? xv : yv;
          const c = pair === 'RC' ? yv : xv;
          const low = pair === 'RC';
          return {
            ...chain,
            id: low ? 'rc-lowpass' : 'rc-highpass',
            name: low ? 'RC low-pass filter' : 'RC high-pass filter',
            outputNode: mid,
            cutoffHz: 1 / (2 * Math.PI * r * c),
            roles: low
              ? { [X.name]: 'series resistor of the low-pass filter', [Y.name]: 'capacitor to ground; the output is across it' }
              : { [X.name]: 'series capacitor of the high-pass filter; it blocks steady DC', [Y.name]: 'resistor to ground; the output is across it' },
            ...(drive ? { drive } : {}),
          };
        }
        case 'LR':
        case 'RL': {
          const l = pair === 'LR' ? xv : yv;
          const r = pair === 'LR' ? yv : xv;
          const low = pair === 'LR';
          return {
            ...chain,
            id: low ? 'rl-lowpass' : 'rl-highpass',
            name: low ? 'RL low-pass filter' : 'RL high-pass filter',
            outputNode: mid,
            cutoffHz: r / (2 * Math.PI * l),
            roles: low
              ? { [X.name]: 'series inductor of the low-pass filter; it resists fast changes', [Y.name]: 'resistor to ground; the output is across it' }
              : { [X.name]: 'series resistor of the high-pass filter', [Y.name]: 'inductor to ground; the output is across it' },
            ...(drive ? { drive } : {}),
          };
        }
        case 'DR':
        case 'RD': {
          const D = pair === 'DR' ? X : Y;
          const R = pair === 'DR' ? Y : X;
          const anodeTowardHot = pair === 'DR' ? D.nodes[0] === hot : D.nodes[0] === mid;
          // For a positive drive (hot above return), current flows hot → return.
          const positive = drive ? drive.value >= 0 : true;
          const forwardBiased = anodeTowardHot === positive;
          if (isLed(D)) {
            const m: PatternMatch = {
              ...chain,
              id: 'led-resistor',
              name: 'LED with current-limiting resistor',
              forwardVolts: LED_FORWARD_VOLTS,
              forwardBiased,
              roles: { [R.name]: 'current-limiting resistor', [D.name]: 'LED, lit by the current through it' },
            };
            if (drive) {
              m.drive = drive;
              m.ledCurrent = forwardBiased ? Math.max(0, (Math.abs(drive.value) - LED_FORWARD_VOLTS) / (R.value as number)) : 0;
            }
            return m;
          }
          if (pair !== 'DR') return null;
          const m: PatternMatch = {
            ...chain,
            id: 'half-wave-rectifier',
            name: 'Half-wave rectifier',
            outputNode: mid,
            forwardVolts: DIODE_FORWARD_VOLTS,
            // For a rectifier: true when it passes the halves where the hot node is positive.
            forwardBiased: anodeTowardHot,
            roles: { [D.name]: 'rectifier diode; it lets current through one way only', [R.name]: 'load resistor; the output is across it' },
          };
          if (drive) {
            m.drive = drive;
            m.outputVolts = Math.max(0, Math.abs(drive.value) - DIODE_FORWARD_VOLTS);
          }
          return m;
        }
        default:
          return null;
      }
    }
    return null;
  }

  // RLC: the whole passive network must collapse to one block across the source.
  if (!structure.fullyReduced || structure.blocks.length !== 1 || structure.dangling.length > 0) return null;
  const block = structure.blocks[0];
  const ends = new Set([block.from, block.to]);
  if (!ends.has(hot) || !ends.has(ret)) return null;
  const Ls = passives.filter((e) => e.kind === 'L');
  const Cs = passives.filter((e) => e.kind === 'C');
  const Rs = passives.filter((e) => e.kind === 'R');
  if (Ls.length !== 1 || Cs.length !== 1 || Rs.length < 1 || Ls.length + Cs.length + Rs.length !== passives.length) return null;
  const L = Ls[0].value as number;
  const C = Cs[0].value as number;
  const f0 = 1 / (2 * Math.PI * Math.sqrt(L * C));
  const isEl = (t: SPTree, kind: string) => t.type === 'element' && els.get(t.name)?.kind === kind;
  const kindsOf = (ts: SPTree[]) =>
    ts
      .map((t) => (t.type === 'element' ? (els.get(t.name)?.kind ?? '?') : '?'))
      .sort()
      .join('');

  if (src.kind === 'V' && Rs.length === 1 && block.type === 'series' && block.parts.length === 3 && kindsOf(block.parts) === 'CLR') {
    const R = Rs[0].value as number;
    return {
      ...base,
      id: 'rlc-series',
      name: 'Series RLC circuit',
      elements: leaves(block),
      resonantHz: f0,
      qFactor: Math.sqrt(L / C) / R,
      bandwidthHz: R / (2 * Math.PI * L),
      roles: {
        [Rs[0].name]: 'resistor; it sets how sharp the resonance is',
        [Ls[0].name]: 'inductor of the resonant pair',
        [Cs[0].name]: 'capacitor of the resonant pair',
      },
      ...(drive ? { drive } : {}),
    };
  }

  const parallelRLC = (t: SPTree) => t.type === 'parallel' && t.parts.length === 3 && kindsOf(t.parts) === 'CLR';
  const parallelLC = (t: SPTree) => t.type === 'parallel' && t.parts.length === 2 && kindsOf(t.parts) === 'CL';
  let shunt: SPTree | null = null;
  let feed: string | null = null;
  if (Rs.length === 1 && parallelRLC(block)) shunt = block;
  else if (block.type === 'series' && block.parts.length === 2) {
    const [p, q] = block.parts;
    const tank = isEl(p, 'R') ? q : isEl(q, 'R') ? p : null;
    const r = tank === q ? p : q;
    if (tank && ((Rs.length === 1 && parallelLC(tank)) || (Rs.length === 2 && parallelRLC(tank)))) {
      shunt = tank;
      feed = (r as { name: string }).name;
    }
  }
  if (!shunt) return null;
  const shuntR = shunt.type !== 'element' ? shunt.parts.find((t) => isEl(t, 'R')) : undefined;
  const roles: Record<string, string> = {
    [Ls[0].name]: 'inductor of the resonant tank',
    [Cs[0].name]: 'capacitor of the resonant tank',
  };
  if (feed) roles[feed] = 'series resistor feeding the tank';
  const m: PatternMatch = {
    ...base,
    id: 'rlc-parallel',
    name: 'Parallel RLC circuit',
    elements: leaves(block),
    resonantHz: f0,
    roles,
    ...(drive ? { drive } : {}),
  };
  if (shuntR && shuntR.type === 'element') {
    const R = els.get(shuntR.name)?.value as number;
    roles[shuntR.name] = 'resistor across the tank; it sets how sharp the resonance is';
    m.qFactor = R * Math.sqrt(C / L);
    m.bandwidthHz = 1 / (2 * Math.PI * R * C);
  }
  return m;
}

// ---------------------------------------------------------------------------
// Main entry
// ---------------------------------------------------------------------------

export function analyse(netlist: Netlist): Analysis {
  const elements = new Map(netlist.elements.map((e) => [e.name, e]));
  const sources = netlist.elements.filter(isSource);
  const passives = netlist.elements.filter((e) => !isSource(e));
  const hasGround = netlist.nodes.includes(GROUND);
  const warnings: CircuitWarning[] = [];

  // Nodes and degrees.
  const nodes: NodeInfo[] = netlist.nodes.map((name) => ({ name, isGround: name === GROUND, elements: [], degree: 0 }));
  const byName = new Map(nodes.map((n) => [n.name, n]));
  for (const e of netlist.elements) {
    for (const n of e.nodes) {
      const info = byName.get(n) as NodeInfo;
      info.degree++;
      if (!info.elements.includes(e.name)) info.elements.push(e.name);
    }
  }

  // Connected parts (union-find over nodes).
  const parent = new Map(netlist.nodes.map((n) => [n, n]));
  const find = (n: string): string => {
    let r = n;
    while (parent.get(r) !== r) r = parent.get(r) as string;
    parent.set(n, r);
    return r;
  };
  for (const e of netlist.elements) parent.set(find(e.nodes[0]), find(e.nodes[1]));
  const partMap = new Map<string, string[]>();
  for (const e of netlist.elements) {
    const root = find(e.nodes[0]);
    const list = partMap.get(root);
    if (list) list.push(e.name);
    else partMap.set(root, [e.name]);
  }
  const mainRoot = hasGround ? find(GROUND) : sources.length > 0 ? find(sources[0].nodes[0]) : find(netlist.elements[0].nodes[0]);
  const parts = [partMap.get(mainRoot) as string[], ...[...partMap.entries()].filter(([r]) => r !== mainRoot).map(([, l]) => l)];
  const loops = netlist.elements.length - netlist.nodes.length + parts.length;

  // Warnings.
  if (!hasGround) {
    warnings.push({ text: 'There is no ground node. Ground is written as node 0 or gnd; voltages are usually measured from it.' });
  }
  for (const e of netlist.elements) {
    if (isSelfLoop(e)) {
      warnings.push({
        text: `${cleanText(e.name)} has both ends on ${nodeWord(e.nodes[0])}, so it is shorted out and does nothing.`,
        elements: [e.name],
        nodes: [e.nodes[0]],
      });
    }
  }
  for (const n of nodes) {
    if (n.degree === 1) {
      const only = n.elements[0];
      const said = cleanText(only);
      warnings.push({
        text: `${capitalise(nodeWord(n.name))} is floating: only ${said} connects to it, so no current can flow through ${said}.`,
        elements: [only],
        nodes: [n.name],
      });
    }
  }
  for (const p of parts.slice(1)) {
    warnings.push({
      text: `${listAnd(p.map(cleanText))} ${p.length === 1 ? 'is' : 'are'} not connected to the rest of the circuit.`,
      elements: p,
    });
  }
  if (sources.length === 0) {
    warnings.push({ text: 'There is no voltage or current source, so nothing drives current through the circuit.' });
  }

  // Series/parallel structure of everything except the sources.
  const protectedNodes = new Set<string>();
  if (hasGround) protectedNodes.add(GROUND);
  for (const s of sources) for (const n of s.nodes) protectedNodes.add(n);
  const red = reduce(passives, protectedNodes, sources.length > 0);
  let fullyReduced: boolean;
  if (sources.length === 1) {
    const ends = new Set(sources[0].nodes);
    fullyReduced = red.blocks.length === 1 && ends.has(red.blocks[0].from) && ends.has(red.blocks[0].to);
  } else if (sources.length === 0) {
    fullyReduced = red.blocks.length === 1;
  } else {
    fullyReduced = red.blocks.every((b) => protectedNodes.has(b.from) && protectedNodes.has(b.to));
  }
  const structure: StructureResult = { ...red, protectedNodes: [...protectedNodes], fullyReduced };

  // DC operating point and equivalent resistance.
  const dc = solveDc(netlist);
  const req = equivalentResistance(netlist, sources, passives, dc);

  const pattern =
    sources.length === 1 && parts.length === 1 && !netlist.elements.some(isSelfLoop)
      ? matchPattern(sources[0], passives, structure, elements)
      : null;

  if (pattern?.id === 'led-resistor' && pattern.forwardBiased === false) {
    const led = pattern.elements.find((n) => elements.get(n)?.kind === 'D') as string;
    warnings.push({
      text: `The LED ${cleanText(led)} is connected backwards for this source, so it will not light.`,
      elements: [led],
    });
  }

  return { netlist, elements, nodes, hasGround, sources, parts, loops, structure, req, dc, pattern, warnings };
}

function equivalentResistance(
  netlist: Netlist,
  sources: CircuitElement[],
  passives: CircuitElement[],
  dc: DcSolution | null,
): ReqResult | null {
  const active = passives.filter((e) => !isSelfLoop(e));
  if (active.length === 0) return null;
  if (sources.length > 1) return { ok: false, reason: 'multiple-sources' };
  if (active.some((e) => e.kind !== 'R')) return { ok: false, reason: 'not-resistive' };
  const els = new Map(netlist.elements.map((e) => [e.name, e]));

  if (sources.length === 0) {
    const protectedNodes = new Set<string>(netlist.nodes.includes(GROUND) ? [GROUND] : []);
    const red = reduce(active, protectedNodes, false);
    if (red.blocks.length !== 1) return { ok: false, reason: 'bridge', remaining: red.blocks.length };
    const b = red.blocks[0];
    return { ok: true, ohms: treeOhms(b, els) as number, tree: b, from: b.from, to: b.to };
  }

  const src = sources[0];
  const port = new Set(src.nodes);
  const red = reduce(active, port, true);
  if (red.blocks.length === 0) return { ok: false, reason: 'open' };
  const b = red.blocks[0];
  if (red.blocks.length === 1 && port.has(b.from) && port.has(b.to) && b.from !== b.to) {
    return { ok: true, ohms: treeOhms(b, els) as number, tree: orient(b, src.nodes[0]), from: src.nodes[0], to: src.nodes[1] };
  }
  const result: ReqResult = { ok: false, reason: 'bridge', remaining: red.blocks.reduce((s, t) => s + leaves(t).length, 0) };
  if (dc) {
    const vAcross = (dc.voltages.get(src.nodes[0]) as number) - (dc.voltages.get(src.nodes[1]) as number);
    const i = dc.currents.get(src.name) as number;
    if (Math.abs(i) > 0) result.solvedOhms = Math.abs(vAcross / i);
  }
  return result;
}

// ---------------------------------------------------------------------------
// Words shared with describe.ts
// ---------------------------------------------------------------------------

/** "ground" or "node out". */
export function nodeWord(n: string): string {
  return n === GROUND ? 'ground' : `node ${cleanText(n)}`;
}

export function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function listAnd(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}
