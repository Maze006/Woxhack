/**
 * Navigation state machine for a NavNode tree, independent of React and of the DOM so it can be
 * unit-tested. Each move returns an outcome describing the earcon and any extra message; the
 * Explorer component turns outcomes into sound, speech and DOM focus.
 */
import type { EarconName } from '../module';
import type { NavLink, NavNode } from '../navnode';

export interface NavOutcome {
  /** Whether focus moved. */
  moved: boolean;
  earcon?: EarconName;
  /** Message to speak instead of (when not moved) or before (when moved) the focused node. */
  message?: string;
}

export class NavController {
  tree: NavNode;
  focusedId: string;
  /** Ids of nodes whose children are shown. */
  expanded = new Set<string>();
  /** Stack of focus ids to return to with "back along jump". */
  jumpHistory: string[] = [];
  /** Index into the focused node's links while the link list is open, else null. */
  linkCursor: number | null = null;

  private byId = new Map<string, NavNode>();
  private parentOf = new Map<string, string | null>();

  constructor(tree: NavNode) {
    this.tree = tree;
    this.focusedId = tree.id;
    this.index();
  }

  private index() {
    this.byId.clear();
    this.parentOf.clear();
    const rec = (n: NavNode, parent: string | null) => {
      this.byId.set(n.id, n);
      this.parentOf.set(n.id, parent);
      for (const c of n.children) rec(c, n.id);
    };
    rec(this.tree, null);
  }

  get focused(): NavNode {
    return this.byId.get(this.focusedId) ?? this.tree;
  }

  get(id: string): NavNode | undefined {
    return this.byId.get(id);
  }

  has(id: string): boolean {
    return this.byId.has(id);
  }

  parent(id: string): NavNode | null {
    const p = this.parentOf.get(id);
    return p ? (this.byId.get(p) ?? null) : null;
  }

  depth(id: string): number {
    let d = 0;
    let p = this.parentOf.get(id) ?? null;
    while (p) {
      d++;
      p = this.parentOf.get(p) ?? null;
    }
    return d;
  }

  siblings(id: string): NavNode[] {
    const p = this.parent(id);
    return p ? p.children : [this.tree];
  }

  /** 0-based position among siblings. */
  position(id: string): { index: number; count: number } {
    const sibs = this.siblings(id);
    return { index: Math.max(0, sibs.findIndex((s) => s.id === id)), count: sibs.length };
  }

  /** Move focus to any node, expanding its ancestors so it is visible. */
  focusOn(id: string): boolean {
    if (!this.byId.has(id)) return false;
    let p = this.parentOf.get(id) ?? null;
    while (p) {
      this.expanded.add(p);
      p = this.parentOf.get(p) ?? null;
    }
    this.focusedId = id;
    this.linkCursor = null;
    return true;
  }

  next(): NavOutcome {
    const { index, count } = this.position(this.focusedId);
    if (index >= count - 1) return { moved: false, earcon: 'edge', message: 'End of this level' };
    this.focusOn(this.siblings(this.focusedId)[index + 1].id);
    return { moved: true };
  }

  prev(): NavOutcome {
    const { index } = this.position(this.focusedId);
    if (index <= 0) return { moved: false, earcon: 'edge', message: 'Start of this level' };
    this.focusOn(this.siblings(this.focusedId)[index - 1].id);
    return { moved: true };
  }

  first(): NavOutcome {
    const { index } = this.position(this.focusedId);
    if (index === 0) return { moved: false, earcon: 'edge', message: 'Already at the first item' };
    this.focusOn(this.siblings(this.focusedId)[0].id);
    return { moved: true };
  }

  last(): NavOutcome {
    const { index, count } = this.position(this.focusedId);
    if (index === count - 1) return { moved: false, earcon: 'edge', message: 'Already at the last item' };
    this.focusOn(this.siblings(this.focusedId)[count - 1].id);
    return { moved: true };
  }

  into(): NavOutcome {
    const n = this.focused;
    if (n.children.length === 0) return { moved: false, earcon: 'edge', message: 'No more detail inside this item' };
    this.expanded.add(n.id);
    this.focusOn(n.children[0].id);
    return { moved: true, earcon: 'enter' };
  }

  out(): NavOutcome {
    const p = this.parent(this.focusedId);
    if (!p) return { moved: false, earcon: 'edge', message: 'At the top' };
    this.focusOn(p.id);
    return { moved: true, earcon: 'exit' };
  }

  /** Toggle expansion without moving (mouse click on the disclosure triangle). */
  toggle(id: string): void {
    if (this.expanded.has(id)) {
      this.expanded.delete(id);
      // If focus was inside the collapsed subtree, pull it up so it stays visible.
      let p = this.parentOf.get(this.focusedId) ?? null;
      while (p) {
        if (p === id) {
          this.focusedId = id;
          break;
        }
        p = this.parentOf.get(p) ?? null;
      }
    } else this.expanded.add(id);
  }

  /** Links of the focused node whose target exists. */
  links(): NavLink[] {
    return (this.focused.links ?? []).filter((l) => this.byId.has(l.targetId));
  }

  openLinks(): NavOutcome {
    const ls = this.links();
    if (ls.length === 0) return { moved: false, earcon: 'edge', message: 'No links from this item' };
    this.linkCursor = 0;
    return { moved: false };
  }

  cycleLink(dir: 1 | -1): NavLink | null {
    const ls = this.links();
    if (this.linkCursor === null || ls.length === 0) return null;
    this.linkCursor = (this.linkCursor + dir + ls.length) % ls.length;
    return ls[this.linkCursor];
  }

  closeLinks(): void {
    this.linkCursor = null;
  }

  followLink(): NavOutcome {
    const ls = this.links();
    if (this.linkCursor === null || !ls[this.linkCursor]) return { moved: false, earcon: 'error', message: 'No link selected' };
    return this.jumpTo(ls[this.linkCursor].targetId);
  }

  /** Jump to a node, remembering where we came from for back(). */
  jumpTo(id: string): NavOutcome {
    if (!this.byId.has(id)) return { moved: false, earcon: 'error', message: 'That item does not exist' };
    if (id === this.focusedId) {
      this.linkCursor = null;
      return { moved: false, message: 'Already here' };
    }
    this.jumpHistory.push(this.focusedId);
    if (this.jumpHistory.length > 100) this.jumpHistory.shift();
    this.focusOn(id);
    return { moved: true, earcon: 'jump' };
  }

  back(): NavOutcome {
    while (this.jumpHistory.length > 0) {
      const id = this.jumpHistory.pop()!;
      if (this.byId.has(id)) {
        this.focusOn(id);
        return { moved: true, earcon: 'jump', message: 'Back' };
      }
    }
    return { moved: false, earcon: 'edge', message: 'No jump to go back from' };
  }
}
