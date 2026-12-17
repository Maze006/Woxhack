/// <reference types="chrome" />
/**
 * Background service worker (P8+):
 * - Keyboard commands and context menu ask the page's content script for an equation and open the side panel
 * - Captures the visible tab (works on browser PDFs, slides, videos, and scanned pages!) for built-in OCR
 * - Hands off typed content, equations, or OCR snips straight to an existing (or new) main STEMSense workspace tab
 */
import { encodeHandoffHash, HANDOFF_EXT_KEY, type WorkspaceHandoff } from '../ingest/handoff';
import {
  DEFAULT_WORKSPACE_ORIGIN,
  PUBLIC_WORKSPACE_ORIGIN,
  STATE_KEY,
  type CaptureTabReply,
  type EquationReply,
  type EquationRequest,
  type PanelState,
  type RuntimePanelMessage,
} from './messages';
import { isStemSenseSite } from './settings-sync';

const MENU_ID = 'stemsense-explore';
const MENU_OPEN_MAIN_ID = 'stemsense-open-workspace';

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: MENU_ID, title: 'Explore this equation with STEMSense', contexts: ['all'] });
  chrome.contextMenus.create({
    id: MENU_OPEN_MAIN_ID,
    title: 'Open STEMSense main workspace with OCR',
    contexts: ['all'],
  });
  void chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: true });
});

async function ask(tabId: number, req: EquationRequest): Promise<EquationReply | null> {
  try {
    return (await chrome.tabs.sendMessage(tabId, req)) as EquationReply;
  } catch {
    // Pages the extension cannot read directly (such as Chrome's built-in PDF viewer) have no content script.
    return null;
  }
}

async function store(tabId: number, reply: EquationReply | null, fallbackTitle = '') {
  const state: PanelState = reply
    ? { ...reply, tabId, at: Date.now() }
    : { index: -1, count: 0, equation: null, pageTitle: fallbackTitle, tabId, at: Date.now() };
  await chrome.storage.session.set({ [STATE_KEY]: state });
}

/** Open the panel first: it must happen inside the user's gesture, before any await. */
function openPanel(tabId: number, windowId: number) {
  if (chrome.sidePanel?.open) {
    chrome.sidePanel.open({ tabId }).catch(() => chrome.sidePanel.open({ windowId }).catch(() => undefined));
  }
}

async function run(tab: chrome.tabs.Tab | undefined, req: EquationRequest) {
  if (tab?.id === undefined) return;
  openPanel(tab.id, tab.windowId);
  await store(tab.id, await ask(tab.id, req), tab.title ?? '');
}

/** The site on this computer (it can read pictures) if it is running, else the public one. */
async function workspaceOrigin(): Promise<string> {
  try {
    await fetch(DEFAULT_WORKSPACE_ORIGIN, { signal: AbortSignal.timeout(800), cache: 'no-store' });
    return DEFAULT_WORKSPACE_ORIGIN;
  } catch {
    return PUBLIC_WORKSPACE_ORIGIN;
  }
}

async function openOrFocusWorkspace(handoff: WorkspaceHandoff): Promise<void> {
  await chrome.storage.local.set({ [HANDOFF_EXT_KEY]: handoff });
  const tabs = await chrome.tabs.query({});
  const existing = tabs.find((t) => !!t.url && isStemSenseSite(t.url));
  if (existing?.id !== undefined) {
    await chrome.tabs.update(existing.id, { active: true });
    if (existing.windowId !== undefined) {
      await chrome.windows.update(existing.windowId, { focused: true }).catch(() => undefined);
    }
    try {
      await chrome.tabs.sendMessage(existing.id, { type: 'stemsense:deliver-handoff', handoff });
    } catch {
      // Content script might not be attached yet (e.g. tab opened before extension reload); navigate hash instead.
      const base = existing.url!.split('#')[0];
      await chrome.tabs.update(existing.id, { url: `${base}${encodeHandoffHash(handoff)}` });
    }
    return;
  }
  await chrome.tabs.create({ url: `${await workspaceOrigin()}${encodeHandoffHash(handoff)}` });
}

async function captureActiveTab(): Promise<CaptureTabReply> {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) return { ok: false, error: 'No active browser tab found.' };
    if (tab.url && isStemSenseSite(tab.url)) {
      return {
        ok: false,
        error: 'Switch to the PDF or study tab you want to scan, then press Snip from this tab.',
      };
    }
    const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
    return { ok: true, dataUrl, pageTitle: tab.title || 'current tab' };
  } catch (e) {
    return {
      ok: false,
      error: `Could not capture this tab: ${(e as Error).message || 'permission denied'}. Make sure a regular web page or PDF tab is visible.`,
    };
  }
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === MENU_ID) {
    void run(tab, { type: 'stemsense:current' });
  } else if (info.menuItemId === MENU_OPEN_MAIN_ID) {
    const selectedText = info.selectionText?.trim();
    void openOrFocusWorkspace({
      openTool: selectedText ? 'paste' : 'ocr',
      text: selectedText || undefined,
      sourceTitle: tab?.title || undefined,
      at: Date.now(),
    });
  }
});

chrome.commands.onCommand.addListener((command, tab) => {
  const req: EquationRequest | null =
    command === 'explore-equation'
      ? { type: 'stemsense:current' }
      : command === 'next-equation'
        ? { type: 'stemsense:step', delta: 1 }
        : command === 'previous-equation'
          ? { type: 'stemsense:step', delta: -1 }
          : null;
  if (req) void run(tab, req);
});

chrome.runtime.onMessage.addListener((msg: RuntimePanelMessage, _s, sendResponse) => {
  if (msg?.type === 'stemsense:panel') {
    void ask(msg.tabId, msg.req).then(async (reply) => {
      await store(msg.tabId, reply);
      sendResponse(reply);
    });
    return true;
  }
  if (msg?.type === 'stemsense:open-workspace') {
    void openOrFocusWorkspace(msg.handoff).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg?.type === 'stemsense:capture-tab') {
    void captureActiveTab().then((res) => sendResponse(res));
    return true;
  }
  return false;
});
