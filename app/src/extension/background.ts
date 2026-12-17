/// <reference types="chrome" />
/**
 * Background service worker (P8): keyboard commands and the right-click menu ask the page's
 * content script for an equation, store it for the side panel, and open the side panel.
 */
import { STATE_KEY, type EquationReply, type EquationRequest, type PanelState } from './messages';

const MENU_ID = 'stemsense-explore';

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: MENU_ID, title: 'Explore this equation with STEMSense', contexts: ['all'] });
  void chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: true });
});

async function ask(tabId: number, req: EquationRequest): Promise<EquationReply | null> {
  try {
    return (await chrome.tabs.sendMessage(tabId, req)) as EquationReply;
  } catch {
    // Pages the extension cannot read (browser pages, the web store) have no content script.
    return null;
  }
}

async function store(tabId: number, reply: EquationReply | null) {
  const state: PanelState = reply
    ? { ...reply, tabId, at: Date.now() }
    : { index: -1, count: 0, equation: null, pageTitle: '', tabId, at: Date.now() };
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
  await store(tab.id, await ask(tab.id, req));
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === MENU_ID) void run(tab, { type: 'stemsense:current' });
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

// The side panel asks through here so that it always talks to the tab it is showing.
chrome.runtime.onMessage.addListener((msg: { type: string; tabId: number; req: EquationRequest }, _s, sendResponse) => {
  if (msg?.type !== 'stemsense:panel') return false;
  void ask(msg.tabId, msg.req).then(async (reply) => {
    await store(msg.tabId, reply);
    sendResponse(reply);
  });
  return true;
});
