/**
 * NavNode — the single shared format (plan.md §3.1).
 * Every module (equation, plot, state machine, circuit) converts its input into a tree of
 * NavNodes. The navigator, speech engine, neurodivergent mode and export only ever see this.
 *
 * Rules for every string in `speech`, `label` and `summary`:
 *  - plain text that sounds right when read aloud by a speech synthesiser: no markup,
 *    no LaTeX, no symbols a TTS voice mispronounces (write "kilo-ohms", not "kΩ").
 *  - `label` is short (≤ 6 words), and is also what is shown on screen in the tree.
 */

export type Verbosity = 'brief' | 'normal' | 'verbose';

export interface NodeSpeech {
  /** A few words: what this node is. "fraction", "state q1", "resistor R1". */
  brief: string;
  /** The default: what it is plus its essential content. */
  normal: string;
  /** Everything: full reading or full description. */
  verbose: string;
}

/** A jump along a graph edge (state-machine transition, circuit wire). */
export interface NavLink {
  /** Spoken and shown, e.g. "on input 1, go to q2". */
  label: string;
  /** id of the NavNode to jump to; it must exist in the same tree. */
  targetId: string;
}

/** What to play for a plot (plan.md §6.3). Produced by the plot module, played by it too. */
export interface SonifySeries {
  name: string;
  /** Sorted by x ascending. */
  points: Array<[number, number]>;
}
export interface SonifyMarker {
  x: number;
  y: number;
  kind: 'max' | 'min' | 'zero' | 'crossing' | 'gridline';
}
export interface SonifySpec {
  series: SonifySeries[];
  xRange: [number, number];
  yRange: [number, number];
  markers?: SonifyMarker[];
  /** Total playback length; default chosen by the player. */
  durationMs?: number;
}

export interface NavNode {
  /** Unique within its tree. */
  id: string;
  /** Machine-readable type: "equation", "fraction", "series", "state", "resistor", ... */
  kind: string;
  /** Short name shown in the tree and spoken first on focus. */
  label: string;
  speech: NodeSpeech;
  /** Plain-language meaning, used by "S" (summary) and by neurodivergent mode. */
  summary?: string;
  /** Nemeth Braille (equations only), Unicode braille characters. */
  braille?: string;
  children: NavNode[];
  links?: NavLink[];
  sonify?: SonifySpec;
  /** id of the visual element (in the module's View) to highlight when this node is focused. */
  highlight?: string;
  /** Free-form data for the module's own use (e.g. the LaTeX of a sub-expression). */
  meta?: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Helpers — use these instead of writing your own.
// ---------------------------------------------------------------------------

export interface NodeInit {
  id: string;
  kind: string;
  label: string;
  /** Either a full NodeSpeech, or one string used for all three levels. */
  speech: NodeSpeech | string;
  summary?: string;
  braille?: string;
  children?: NavNode[];
  links?: NavLink[];
  sonify?: SonifySpec;
  highlight?: string;
  meta?: Record<string, unknown>;
}

/** Build a NavNode with sensible defaults. */
export function node(init: NodeInit): NavNode {
  const speech: NodeSpeech =
    typeof init.speech === 'string'
      ? { brief: init.speech, normal: init.speech, verbose: init.speech }
      : init.speech;
  const n: NavNode = {
    id: init.id,
    kind: init.kind,
    label: init.label,
    speech,
    children: init.children ?? [],
  };
  if (init.summary !== undefined) n.summary = init.summary;
  if (init.braille !== undefined) n.braille = init.braille;
  if (init.links !== undefined && init.links.length > 0) n.links = init.links;
  if (init.sonify !== undefined) n.sonify = init.sonify;
  if (init.highlight !== undefined) n.highlight = init.highlight;
  if (init.meta !== undefined) n.meta = init.meta;
  return n;
}

/** Depth-first, pre-order walk. Return `false` from the visitor to skip a subtree. */
export function walk(
  root: NavNode,
  visit: (n: NavNode, parent: NavNode | null, depth: number) => void | boolean,
): void {
  const rec = (n: NavNode, parent: NavNode | null, depth: number) => {
    if (visit(n, parent, depth) === false) return;
    for (const c of n.children) rec(c, n, depth + 1);
  };
  rec(root, null, 0);
}

/** The page's own words that a meaning was taken from, if it was (see equation/context.ts). */
export function pageQuote(n: NavNode): string | undefined {
  return (n.meta?.fromPage as { quote?: string } | undefined)?.quote;
}

export function findById(root: NavNode, id: string): NavNode | null {
  let found: NavNode | null = null;
  walk(root, (n) => {
    if (found) return false;
    if (n.id === id) {
      found = n;
      return false;
    }
    return true;
  });
  return found;
}

/** Map from node id to parent id (root maps to null). */
export function parentMap(root: NavNode): Map<string, string | null> {
  const m = new Map<string, string | null>();
  walk(root, (n, p) => {
    m.set(n.id, p ? p.id : null);
  });
  return m;
}

/** Path of ids from root to the given id (inclusive), or [] if not found. */
export function pathTo(root: NavNode, id: string): string[] {
  const parents = parentMap(root);
  if (!parents.has(id)) return [];
  const path: string[] = [];
  let cur: string | null = id;
  while (cur !== null) {
    path.unshift(cur);
    cur = parents.get(cur) ?? null;
  }
  return path;
}

export interface TreeProblem {
  id: string;
  problem: string;
}

/**
 * Check the invariants every module tree must satisfy. Module tests must assert
 * `validateTree(tree)` returns []. Checks: unique ids, non-empty label and speech,
 * links point to existing nodes, no LaTeX/markup leaking into speech.
 */
export function validateTree(root: NavNode): TreeProblem[] {
  const problems: TreeProblem[] = [];
  const ids = new Set<string>();
  const allLinks: Array<{ from: string; to: string }> = [];
  walk(root, (n) => {
    if (!n.id) problems.push({ id: '(empty)', problem: 'node has empty id' });
    if (ids.has(n.id)) problems.push({ id: n.id, problem: 'duplicate id' });
    ids.add(n.id);
    if (!n.label.trim()) problems.push({ id: n.id, problem: 'empty label' });
    for (const level of ['brief', 'normal', 'verbose'] as const) {
      const s = n.speech[level];
      if (!s || !s.trim()) problems.push({ id: n.id, problem: `empty speech.${level}` });
      else if (/\\[a-zA-Z]+|[{}]|<\/?[a-z]/.test(s))
        problems.push({ id: n.id, problem: `speech.${level} contains LaTeX or markup: "${s}"` });
    }
    for (const l of n.links ?? []) allLinks.push({ from: n.id, to: l.targetId });
    return true;
  });
  for (const l of allLinks) {
    if (!ids.has(l.to)) problems.push({ id: l.from, problem: `link to missing node "${l.to}"` });
  }
  return problems;
}

/** Count nodes in a tree. */
export function countNodes(root: NavNode): number {
  let c = 0;
  walk(root, () => {
    c++;
  });
  return c;
}
