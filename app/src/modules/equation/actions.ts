import type { ModuleAction } from '../../core/module';
import { findById, pathTo, type NavNode } from '../../core/navnode';

/** Deepest node on the path root → node (inclusive) that satisfies `pick`. */
function nearest(node: NavNode, tree: NavNode, pick: (n: NavNode) => boolean): NavNode | null {
  const path = pathTo(tree, node.id);
  for (let i = path.length - 1; i >= 0; i--) {
    const n = findById(tree, path[i]);
    if (n && pick(n)) return n;
  }
  return null;
}

export const glossaryAction: ModuleAction = {
  key: 'g',
  label: 'Speak the variables of this equation and what they mean',
  run(node, tree, ctx) {
    const owner = nearest(node, tree, (n) => typeof n.meta?.glossary === 'string');
    ctx.speak(owner ? String(owner.meta?.glossary) : 'No variable list is available here.');
  },
};
