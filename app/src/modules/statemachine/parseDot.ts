/**
 * Graphviz DOT → Automaton, using `dotparser` for the syntax.
 *
 * Conventions understood:
 *  - edge `label` (or `xlabel`) = input symbols, comma separated; ε / eps / epsilon / λ = ε-move
 *  - start state: the target of an edge from a marker node (shape=point, style=invis, an empty
 *    plaintext node, or a node named __start / start / qi with only unlabelled out-edges),
 *    or a node with start=true (also initial=true)
 *  - accepting state: shape=doublecircle (also peripheries=2+, accept=true, final=true)
 *  - `node [...]` / `edge [...]` defaults with subgraph scoping, edge chains, `a -> {b c}`
 */
import parseDotSource from 'dotparser';
import type { Attr, Graph, NodeId, Stmt } from 'dotparser';
import { ParseError } from '../../core/module';
import { dedupeTransitions, splitLabel } from './model';
import type { Automaton, ParseOutput, Transition } from './model';

type Attrs = Record<string, string>;

interface DotNode {
  id: string;
  attrs: Attrs;
}

interface DotEdge {
  from: string;
  to: string;
  attrs: Attrs;
}

function attrValue(a: Attr): string {
  return typeof a.eq === 'string' ? a.eq : String((a.eq as { value: unknown }).value);
}

function attrsOf(list: Attr[]): Attrs {
  const out: Attrs = {};
  for (const a of list) out[String(a.id).toLowerCase()] = attrValue(a);
  return out;
}

function nodeName(n: NodeId): string {
  return String(n.id);
}

interface PegError {
  name: string;
  message: string;
  found?: string | null;
  location?: { start: { line: number; column: number } };
}

function isPegError(e: unknown): e is PegError {
  return typeof e === 'object' && e !== null && (e as PegError).name === 'SyntaxError' && 'location' in e;
}

/** Collect nodes (with Graphviz default-attribute semantics) and edges from the AST. */
function collect(graph: Graph): { nodes: Map<string, DotNode>; edges: DotEdge[] } {
  const nodes = new Map<string, DotNode>();
  const edges: DotEdge[] = [];

  const ensure = (id: string, defaults: Attrs): DotNode => {
    let n = nodes.get(id);
    if (!n) {
      n = { id, attrs: { ...defaults } };
      nodes.set(id, n);
    }
    return n;
  };

  const walkStmts = (stmts: Stmt[], nodeDefaults: Attrs, edgeDefaults: Attrs): string[] => {
    let nd = { ...nodeDefaults };
    let ed = { ...edgeDefaults };
    const mentioned: string[] = [];
    for (const s of stmts) {
      switch (s.type) {
        case 'attr_stmt':
          if (s.target === 'node') nd = { ...nd, ...attrsOf(s.attr_list) };
          else if (s.target === 'edge') ed = { ...ed, ...attrsOf(s.attr_list) };
          break;
        case 'node_stmt': {
          const n = ensure(nodeName(s.node_id), nd);
          Object.assign(n.attrs, attrsOf(s.attr_list));
          mentioned.push(n.id);
          break;
        }
        case 'edge_stmt': {
          const groups = s.edge_list.map((item) =>
            item.type === 'subgraph' ? walkStmts(item.children, nd, ed) : [ensure(nodeName(item), nd).id],
          );
          const eattrs = { ...ed, ...attrsOf(s.attr_list) };
          for (let i = 0; i + 1 < groups.length; i++) {
            for (const from of groups[i]) for (const to of groups[i + 1]) edges.push({ from, to, attrs: eattrs });
          }
          mentioned.push(...groups.flat());
          break;
        }
        case 'subgraph':
          mentioned.push(...walkStmts(s.children, nd, ed));
          break;
      }
    }
    return mentioned;
  };

  walkStmts(graph.children, {}, {});
  return { nodes, edges };
}

const TRUE_VALUES = new Set(['true', 'yes', '1']);
const MARKER_NAME = /^(_*start\d*|qi|_*init\d*)$/i;

function isTrue(v: string | undefined): boolean {
  return v !== undefined && TRUE_VALUES.has(v.trim().toLowerCase());
}

function edgeLabel(e: DotEdge): string | undefined {
  return e.attrs.label ?? e.attrs.xlabel;
}

/** Best-effort 1-based line of an edge `from -> to` in the source. */
function findEdgeLine(text: string, from: string, to: string): number | undefined {
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(^|[^\\w])"?${esc(from)}"?\\s*->\\s*(\\{[^}]*)?"?${esc(to)}"?([^\\w]|$)`);
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) if (re.test(lines[i])) return i + 1;
  return undefined;
}

export function parseDot(text: string): ParseOutput {
  let graphs: Graph[];
  try {
    graphs = parseDotSource(text);
  } catch (e) {
    if (isPegError(e) && e.location) {
      const { line, column } = e.location.start;
      const what =
        e.found === null || e.found === undefined ? 'the text ended too early' : `did not expect "${e.found}"`;
      throw new ParseError(`DOT syntax error on line ${line}, column ${column}: ${what}.`, line);
    }
    throw new ParseError('Could not read this DOT graph.');
  }
  if (graphs.length === 0) throw new ParseError('No graph found in the DOT text.');
  const warnings: string[] = [];
  if (graphs.length > 1) warnings.push(`The file has ${graphs.length} graphs; only the first one is used.`);
  const graph = graphs[0];
  if (graph.type !== 'digraph') {
    throw new ParseError('This DOT graph is undirected. A state machine needs arrows: use "digraph" and "->".', 1);
  }

  const { nodes, edges } = collect(graph);

  // Which nodes only mark the start arrow (not real states)?
  const incoming = new Map<string, number>();
  for (const e of edges) incoming.set(e.to, (incoming.get(e.to) ?? 0) + 1);
  const isMarker = (n: DotNode): boolean => {
    const shape = (n.attrs.shape ?? '').toLowerCase();
    const style = (n.attrs.style ?? '').toLowerCase();
    if (shape === 'point' || style.split(/[\s,]+/).includes('invis')) return true;
    if ((shape === 'none' || shape === 'plaintext' || shape === 'plain') && (n.attrs.label ?? '').trim() === '') return true;
    if (MARKER_NAME.test(n.id) && !incoming.get(n.id)) {
      const outs = edges.filter((e) => e.from === n.id);
      return outs.length > 0 && outs.every((e) => (edgeLabel(e) ?? '').trim() === '');
    }
    return false;
  };
  const markers = new Set([...nodes.values()].filter(isMarker).map((n) => n.id));

  const stateIds = [...nodes.keys()].filter((id) => !markers.has(id));
  if (stateIds.length === 0) throw new ParseError('The DOT graph has no states.');

  // Display names: the node label when it is a real label, otherwise the node id.
  const rawNames = new Map<string, string>();
  for (const id of stateIds) {
    const label = nodes.get(id)?.attrs.label?.trim();
    rawNames.set(id, label && label !== '\\N' ? label : id);
  }
  const counts = new Map<string, number>();
  for (const v of rawNames.values()) counts.set(v, (counts.get(v) ?? 0) + 1);
  const nameOf = (id: string): string => {
    const n = rawNames.get(id) ?? id;
    return (counts.get(n) ?? 0) > 1 ? id : n;
  };

  // Start state(s).
  const starts = new Set<string>();
  for (const e of edges) {
    if (!markers.has(e.from)) continue;
    if (markers.has(e.to)) continue;
    starts.add(e.to);
  }
  for (const id of stateIds) {
    const a = nodes.get(id)?.attrs ?? {};
    if (isTrue(a.start) || isTrue(a.initial)) starts.add(id);
  }
  if (starts.size === 0) {
    throw new ParseError(
      'No start state found. Draw an arrow to the start state from a point-shaped node (for example __start [shape=point]; __start -> q0), or give the start state the attribute start=true.',
    );
  }
  if (starts.size > 1) {
    const names = [...starts].map(nameOf);
    throw new ParseError(`Found ${starts.size} start states (${names.join(', ')}); a machine must have exactly one.`);
  }
  const startId = [...starts][0];

  // Accepting states.
  const accept = stateIds.filter((id) => {
    const a = nodes.get(id)?.attrs ?? {};
    const shape = (a.shape ?? '').toLowerCase();
    const peripheries = Number(a.peripheries ?? '1');
    return (
      shape === 'doublecircle' ||
      shape === 'doubleoctagon' ||
      peripheries >= 2 ||
      isTrue(a.accept) ||
      isTrue(a.accepting) ||
      isTrue(a.final)
    );
  });

  // Transitions.
  const transitions: Transition[] = [];
  for (const e of edges) {
    if (markers.has(e.from)) continue;
    if (markers.has(e.to)) {
      warnings.push(`The arrow from ${nameOf(e.from)} to the invisible node ${e.to} was ignored.`);
      continue;
    }
    const label = edgeLabel(e);
    const syms = label === undefined ? [] : splitLabel(label);
    if (syms.length === 0) {
      throw new ParseError(
        `The arrow from ${nameOf(e.from)} to ${nameOf(e.to)} has no input symbol. Give it a label such as label="0" (or "ε" for an epsilon move).`,
        findEdgeLine(text, e.from, e.to),
      );
    }
    for (const symbol of syms) transitions.push({ from: nameOf(e.from), to: nameOf(e.to), symbol });
  }

  const automaton: Automaton = {
    states: stateIds.map(nameOf),
    start: nameOf(startId),
    accept: accept.map(nameOf),
    transitions: dedupeTransitions(transitions),
    format: 'dot',
  };
  return { automaton, warnings };
}
