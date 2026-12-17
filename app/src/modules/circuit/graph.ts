/**
 * The schematic as a Graphviz graph object: one box per component, one small shape per circuit
 * node, one wire per terminal. SVG ids match the NavNodes' `highlight` values (see ids.ts).
 */
import type { Graph } from '@viz-js/viz';
import { siValue, UNITS } from '../../core/format';
import { isLed } from './analyse';
import type { Analysis } from './analyse';
import { compSvgId, nodeSvgId, wireSvgId } from './ids';
import { cleanText, GROUND } from './spice';
import type { CircuitElement } from './spice';

/** The label drawn inside a component's box: name, then value or model. */
export function componentLabel(el: CircuitElement): string {
  const name = cleanText(el.name);
  let value = '';
  if (el.kind === 'R' && el.value !== undefined) value = siValue(el.value, UNITS.ohm).text;
  else if (el.kind === 'C' && el.value !== undefined) value = siValue(el.value, UNITS.farad).text;
  else if (el.kind === 'L' && el.value !== undefined) value = siValue(el.value, UNITS.henry).text;
  else if (el.kind === 'V' || el.kind === 'I') {
    const unit = el.kind === 'V' ? UNITS.volt : UNITS.amp;
    value = el.value !== undefined && !el.source?.waveform ? siValue(el.value, unit).text : cleanText(el.valueText);
  } else if (el.kind === 'D') value = isLed(el) ? 'LED' : cleanText(el.model ?? '');
  else if (el.kind === 'S') value = el.switchState ?? 'switch';
  return `${name}\n${value}`;
}

const SHAPES: Record<CircuitElement['kind'], string> = {
  R: 'box',
  C: 'box',
  L: 'box',
  V: 'circle',
  I: 'doublecircle',
  D: 'cds',
  S: 'box',
};

/** Steps from ground (or the first node) to every node, so wires are drawn flowing downwards. */
function depths(a: Analysis): Map<string, number> {
  const depth = new Map<string, number>();
  const names = a.nodes.map((n) => n.name);
  const starts = names.includes(GROUND) ? [GROUND, ...names] : names;
  for (const start of starts) {
    if (depth.has(start)) continue;
    depth.set(start, 0);
    const queue = [start];
    for (let i = 0; i < queue.length; i++) {
      const n = queue[i];
      for (const el of a.netlist.elements) {
        for (const t of [0, 1] as const) {
          const other = el.nodes[t === 0 ? 1 : 0];
          if (el.nodes[t] !== n || depth.has(other)) continue;
          depth.set(other, (depth.get(n) as number) + 1);
          queue.push(other);
        }
      }
    }
  }
  return depth;
}

/**
 * Wire attributes. A voltage source's positive wire is marked "+"; an arrow on the second wire of
 * a diode or current source shows which way current flows.
 */
function wire(el: CircuitElement, terminal: 0 | 1, onTop: boolean) {
  const attributes: Record<string, string | number> = { id: wireSvgId(el.name, terminal) };
  if (el.kind === 'V' && terminal === 0) attributes.label = ' +';
  if (terminal === 1 && (el.kind === 'D' || el.kind === 'I')) {
    attributes.dir = onTop ? 'back' : 'forward';
    attributes.arrowsize = 0.7;
  }
  return attributes;
}

export function buildGraph(a: Analysis): Graph {
  const depth = depths(a);
  const nodeKey = (n: string) => `n:${n}`;
  const compKey = (name: string) => `c:${name}`;

  const nodes: NonNullable<Graph['nodes']> = a.netlist.elements.map((el) => ({
    name: compKey(el.name),
    attributes: { id: compSvgId(el.name), label: componentLabel(el), shape: SHAPES[el.kind], class: 'circuit-comp' },
  }));
  for (const n of a.nodes) {
    nodes.push({
      name: nodeKey(n.name),
      attributes: n.isGround
        ? { id: nodeSvgId(n.name), label: 'ground', shape: 'invtriangle', class: 'circuit-ground', fontsize: 10, margin: '0.02,0.01' }
        : { id: nodeSvgId(n.name), label: cleanText(n.name), shape: 'ellipse', class: 'circuit-joint', fontsize: 10, margin: '0.03,0.02', height: 0.3, width: 0.3 },
    });
  }

  const edges: NonNullable<Graph['edges']> = [];
  for (const el of a.netlist.elements) {
    const [p, q] = el.nodes;
    // The terminal farther from ground goes on top.
    const top: 0 | 1 = (depth.get(q) ?? 0) > (depth.get(p) ?? 0) ? 1 : 0;
    const bottom: 0 | 1 = top === 0 ? 1 : 0;
    edges.push({ tail: nodeKey(el.nodes[top]), head: compKey(el.name), attributes: wire(el, top, true) });
    edges.push({ tail: compKey(el.name), head: nodeKey(el.nodes[bottom]), attributes: wire(el, bottom, false) });
  }

  return {
    directed: false,
    graphAttributes: { rankdir: 'TB', bgcolor: 'transparent', nodesep: 0.45, ranksep: 0.3 },
    nodeAttributes: { fontname: 'Helvetica', fontsize: 12 },
    nodes,
    edges,
  };
}
