/// <reference types="chrome" />
/**
 * Content script (P8+):
 * - Finds equations on any web page and outlines the equation being explored
 * - Forwards plain "M" and copied formulas while the side panel is open
 * - On STEMSense's own workspace page, syncs preferences bi-directionally AND delivers extension
 *   handoffs (typed equations, PDF/tab snips, OCR requests) straight into the live app
 */
import { HANDOFF_DOM_EVENT, HANDOFF_EXT_KEY, HANDOFF_STORAGE_KEY, type WorkspaceHandoff } from '../ingest/handoff';
import { readCopied } from './copied';
import { equationContaining, findEquations, type PageEquation } from './find-math';
import type { EquationReply, EquationRequest } from './messages';
import { nearbyText } from './nearby-text';
import { startPanelLink } from './panel-link';
import { isStemSenseSite, startSiteSync } from './settings-sync';

startSiteSync();
startPanelLink((e) => {
  const list = findEquations(document);
  const copied = readCopied(e, list);
  if (!copied) return null;
  const at = window.getSelection()?.anchorNode;
  const el = at instanceof Element ? at : at?.parentElement;
  return { type: 'copied', copied, count: list.length, nearby: copied.type === 'text' && el ? nearbyText(el) : undefined };
});

function deliverHandoffToPage(handoff: WorkspaceHandoff) {
  try {
    localStorage.setItem(HANDOFF_STORAGE_KEY, JSON.stringify(handoff));
    document.dispatchEvent(new Event(HANDOFF_DOM_EVENT));
  } catch {
    /* ignore storage block */
  }
}

function startHandoffBridge() {
  if (!isStemSenseSite(location.href)) return;
  const checkPending = async () => {
    const r = await chrome.storage.local.get(HANDOFF_EXT_KEY);
    const pending = r[HANDOFF_EXT_KEY] as WorkspaceHandoff | undefined;
    if (!pending) return;
    await chrome.storage.local.remove(HANDOFF_EXT_KEY);
    deliverHandoffToPage(pending);
  };
  void checkPending().catch(() => undefined);
  chrome.storage.onChanged?.addListener((changes, area) => {
    if (area === 'local' && changes[HANDOFF_EXT_KEY]?.newValue) {
      void checkPending().catch(() => undefined);
    }
  });
}

startHandoffBridge();

let lastContext: Node | null = null;
let current = -1;
let marked: { el: HTMLElement; outline: string; offset: string } | null = null;

document.addEventListener('contextmenu', (e) => (lastContext = e.target as Node), true);

function mark(eq: PageEquation | undefined) {
  if (marked) {
    marked.el.style.outline = marked.outline;
    marked.el.style.outlineOffset = marked.offset;
    marked = null;
  }
  const el = eq?.element as HTMLElement | undefined;
  if (!el?.style) return;
  marked = { el, outline: el.style.outline, offset: el.style.outlineOffset };
  el.style.outline = '3px solid #b3008f';
  el.style.outlineOffset = '2px';
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

function inView(el: Element): boolean {
  const r = el.getBoundingClientRect();
  return r.bottom > 0 && r.top < window.innerHeight;
}

function preview(eq: PageEquation): string {
  const leaves = Array.from(eq.element.querySelectorAll('mi, mn, mo, mtext'), (n) => n.textContent?.trim()).filter(Boolean);
  const s = eq.format === 'latex' ? eq.source : leaves.length > 0 ? leaves.join(' ') : (eq.element.textContent ?? '').trim();
  return s.length > 60 ? `${s.slice(0, 57)}…` : s;
}

function answer(req: EquationRequest): EquationReply {
  const list = findEquations(document);
  if (list.length === 0) {
    current = -1;
    return { index: -1, count: 0, equation: null, pageTitle: document.title };
  }
  if (req.type === 'stemsense:current') {
    const sel = window.getSelection();
    let i = equationContaining(list, lastContext);
    if (i < 0) i = equationContaining(list, document.activeElement);
    if (i < 0 && sel && sel.rangeCount > 0 && !sel.isCollapsed) i = equationContaining(list, sel.anchorNode);
    if (i < 0 && current >= 0 && current < list.length) i = current;
    if (i < 0) i = Math.max(0, list.findIndex((e) => inView(e.element)));
    current = i;
    lastContext = null;
  } else if (req.type === 'stemsense:step') {
    current = current < 0 ? (req.delta > 0 ? 0 : list.length - 1) : (current + req.delta + list.length) % list.length;
  } else if (req.type === 'stemsense:goto') {
    current = Math.min(list.length - 1, Math.max(0, req.index));
  } else if (current < 0 || current >= list.length) {
    current = 0;
  }
  const eq = list[current];
  if (req.type !== 'stemsense:list') mark(eq);
  return {
    index: current,
    count: list.length,
    equation: { source: eq.source, format: eq.format },
    list: list.map(preview),
    pageTitle: document.title,
    nearby: nearbyText(eq.element),
  };
}

chrome.runtime.onMessage.addListener(
  (msg: EquationRequest | { type: 'stemsense:deliver-handoff'; handoff: WorkspaceHandoff }, _sender, sendResponse) => {
    if (msg?.type === 'stemsense:deliver-handoff') {
      void chrome.storage.local.remove(HANDOFF_EXT_KEY).catch(() => undefined);
      deliverHandoffToPage(msg.handoff);
      sendResponse({ ok: true });
      return false;
    }
    if (typeof msg?.type === 'string' && msg.type.startsWith('stemsense:')) {
      sendResponse(answer(msg as EquationRequest));
    }
    return false;
  },
);
