/** Mapping between NavNodes and the SVG ids in the schematic. */
import { findById, walk } from '../../core/navnode';
import type { NavNode } from '../../core/navnode';

function extraIds(n: NavNode): string[] {
  return Array.isArray(n.meta?.highlightIds) ? (n.meta.highlightIds as string[]) : [];
}

/** SVG element ids to highlight when this NavNode id is focused. */
export function highlightIds(tree: NavNode, focusedId: string | null): string[] {
  const n = focusedId ? findById(tree, focusedId) : null;
  if (!n) return [];
  return [...new Set([...(n.highlight ? [n.highlight] : []), ...extraIds(n)])];
}

/** SVG id → NavNode id for clicks. A wire selects the component it belongs to. */
export function clickTargets(tree: NavNode): Map<string, string> {
  const map = new Map<string, string>();
  walk(tree, (n) => {
    if (!n.id.startsWith('comp-') && !n.id.startsWith('node-')) return;
    if (n.highlight) map.set(n.highlight, n.id);
    if (n.id.startsWith('comp-')) for (const w of extraIds(n)) map.set(w, n.id);
  });
  return map;
}
