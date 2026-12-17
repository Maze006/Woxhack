/**
 * Ids shared by the description tree (NavNode ids, `highlight`) and the rendered schematic
 * (SVG element ids). Every id is made of [A-Za-z0-9_-] only.
 */

/** Make any name safe for use inside an id. */
export function safeId(name: string): string {
  return name.replace(/[^A-Za-z0-9_-]/g, (c) => `_${(c.codePointAt(0) ?? 0).toString(16)}`);
}

/** NavNode id of a component. */
export function compNavId(name: string): string {
  return `comp-${safeId(name)}`;
}

/** NavNode id of a circuit node (ground is "node-0"). */
export function nodeNavId(node: string): string {
  return `node-${safeId(node)}`;
}

/** SVG id of a component's symbol. */
export function compSvgId(name: string): string {
  return `circuit-comp-${safeId(name)}`;
}

/** SVG id of a circuit node's dot. */
export function nodeSvgId(node: string): string {
  return `circuit-node-${safeId(node)}`;
}

/** SVG id of the wire from a component's terminal (0 = first node, 1 = second). */
export function wireSvgId(name: string, terminal: 0 | 1): string {
  return `circuit-wire-${safeId(name)}-${terminal + 1}`;
}
