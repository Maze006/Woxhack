import type { AppContext, ModuleAction } from '../../core/module';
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

async function writeClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through
  }
  return false;
}

export const brailleAction: ModuleAction = {
  key: 'c',
  label: 'Copy the Nemeth Braille of this part to the clipboard',
  async run(node, tree, ctx: AppContext) {
    const owner = nearest(node, tree, (n) => !!n.braille);
    if (!owner?.braille) {
      ctx.earcon('error');
      ctx.speak('No Braille is available for this part.');
      return;
    }
    const ok = await writeClipboard(owner.braille);
    if (ok) {
      ctx.earcon('success');
      ctx.speak(`Copied the Nemeth Braille for ${owner.label} to the clipboard.`);
    } else {
      ctx.earcon('error');
      ctx.speak('The clipboard is not available, so the Braille could not be copied.');
    }
  },
};
