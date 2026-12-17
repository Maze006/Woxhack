/**
 * What the user just copied, if it is a formula. Copying an equation on the page gives that
 * equation; copying text gives the text when it looks like maths. Everything else is ignored
 * and never leaves the page, because people copy private things too.
 */
import { looksLikeFormula } from '../modules/equation/plain';
import type { PageEquation } from './find-math';

export type Copied = { type: 'equation'; index: number } | { type: 'text'; text: string };

/** Words around the equation that may be caught by a loose mouse selection. */
const LOOSE = 30;

function copiedEquation(sel: Selection, list: PageEquation[]): number {
  const range = sel.getRangeAt(0);
  const first = list.findIndex((e) => range.intersectsNode(e.element));
  if (first < 0) return -1;
  let last = first;
  while (last + 1 < list.length && range.intersectsNode(list[last + 1].element)) last++;
  // A copied paragraph that happens to contain maths is not a request to explain it.
  const before = range.cloneRange();
  const after = range.cloneRange();
  let around = '';
  if (range.comparePoint(list[first].element, 0) >= 0) {
    before.setEndBefore(list[first].element);
    around += before.toString();
  }
  after.setStartAfter(list[last].element);
  around += after.toString();
  return around.replace(/\s+/g, ' ').trim().length <= LOOSE ? first : -1;
}

function copiedText(e: ClipboardEvent, sel: Selection | null): string {
  // Pages may put better text on the clipboard themselves, e.g. LaTeX instead of loose letters.
  const own = e.clipboardData?.getData('text/plain');
  if (own) return own;
  const field = e.target as HTMLInputElement | HTMLTextAreaElement | null;
  if (field?.tagName === 'TEXTAREA' || (field?.tagName === 'INPUT' && field.type !== 'password')) {
    return field.value.slice(field.selectionStart ?? 0, field.selectionEnd ?? 0);
  }
  return sel?.toString() ?? '';
}

export function readCopied(e: ClipboardEvent, list: PageEquation[], sel: Selection | null = window.getSelection()): Copied | null {
  if (sel && sel.rangeCount > 0 && !sel.isCollapsed) {
    const index = copiedEquation(sel, list);
    if (index >= 0) return { type: 'equation', index };
  }
  const text = copiedText(e, sel).trim();
  return looksLikeFormula(text) ? { type: 'text', text } : null;
}
