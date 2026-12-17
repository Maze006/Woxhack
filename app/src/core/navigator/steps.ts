/**
 * Turns a NavNode tree into short walks of "parts" for the step-by-step screen. Pure, tested.
 * A walk shows one level at a time; "look inside" opens the walk of the current part.
 */
import { findById, pathTo, type NavNode } from '../navnode';

/**
 * Groups that only hold a list: their members are shown directly. A circuit's "Structure" and
 * "Analysis" are the same kind as its lists but repeat the components, so lists go by id there.
 */
const LIST_KINDS = new Set(['states', 'series-group']);
const LIST_IDS = new Set(['components', 'nodes']);
const isList = (n: NavNode) => (LIST_KINDS.has(n.kind) || LIST_IDS.has(n.id)) && n.children.length > 0;

/** Where the user is: which part of which container. The last frame is the current one. */
export interface Frame {
  containerId: string;
  index: number;
}

/** The parts to walk through in a container. The whole thing comes first at the top level. */
export function partsOf(tree: NavNode, containerId: string): NavNode[] {
  const container = findById(tree, containerId) ?? tree;
  const kids = container.children.flatMap((c) => (isList(c) ? c.children : [c]));
  return container.id === tree.id ? [tree, ...kids] : kids;
}

export function currentPart(tree: NavNode, frames: Frame[]): NavNode {
  const f = frames[frames.length - 1];
  return (f && partsOf(tree, f.containerId)[f.index]) ?? tree;
}

/** The frames that lead to any node, so links and clicks on the diagram can jump to it. */
export function framesTo(tree: NavNode, id: string): Frame[] {
  const target = findById(tree, id);
  const top = [{ containerId: tree.id, index: 0 }];
  if (!target || target.id === tree.id) return top;
  if (isList(target)) return framesTo(tree, target.children[0].id);
  const path = pathTo(tree, id).filter((p) => p === id || !isList(findById(tree, p) ?? tree));
  return path.slice(1).map((p, i) => ({
    containerId: path[i],
    index: Math.max(0, partsOf(tree, path[i]).findIndex((n) => n.id === p)),
  }));
}

const GREEK_NAME = /^(?:alpha|beta|gamma|delta|epsilon|zeta|eta|theta|iota|kappa|lamb?da|mu|nu|xi|pi|rho|sigma|tau|upsilon|phi|chi|psi|omega)\b/;
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** A reading this long, or one with a colon (a list of facts), is not an easy first sentence. */
const EASY_READING = 80;

/** At most two sentences in plain words: what the part is, if that is short, then what it means. */
export function shortText(n: NavNode, max = 2): string {
  const reading = n.speech.normal.trim();
  const summary = n.summary?.trim();
  const easy = reading.length <= EASY_READING && !reading.includes(':');
  const source = !summary ? reading : easy && !norm(summary).startsWith(norm(reading)) ? `${reading.replace(/[.\s]+$/, '')}. ${summary}` : summary;
  const sentences = source.split(/(?<=[.!?])\s+/);
  // The title is already on screen, so a first sentence that only repeats it is dropped.
  if (sentences.length > 1 && norm(sentences[0]) === norm(n.label)) sentences.shift();
  const text = sentences.slice(0, max).join(' ');
  // Only real words get a capital: "q1", "x" and "phi, …" are names, and their case has meaning.
  return /^[a-z]{2,}\b(?!,)/.test(text) && !GREEK_NAME.test(text) ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

/** Whether the full reading says anything the short text does not. */
export function hasMore(n: NavNode): boolean {
  return norm(n.speech.verbose) !== norm(shortText(n));
}
