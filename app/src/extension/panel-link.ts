/// <reference types="chrome" />
/**
 * While the side panel is open, plain "M" explores the equation at the cursor and copying a
 * formula explains it. The panel keeps a port open to the tab it is showing; when the panel
 * closes the port drops and the page is left alone again. (Chrome does not allow a single
 * letter in the manifest's commands, hence the key listener.)
 */
import type { Copied } from './copied';

/** From the page to the panel. `count` is the number of equations on the page. */
export type PageMessage = { type: 'explore' } | { type: 'copied'; copied: Copied; count: number; nearby?: string };

export const PANEL_PORT = 'stemsense:panel-open';

function isTyping(target: EventTarget | null | undefined): boolean {
  const el = target as HTMLElement | null | undefined;
  if (!el?.closest) return false;
  return el.isContentEditable || !!el.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="textbox"], [role="combobox"]');
}

/** M on its own, pressed once, outside anything the user types in. */
export function isQuickKey(e: KeyboardEvent): boolean {
  if (e.key.toLowerCase() !== 'm' || e.repeat || e.isComposing) return false;
  if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return false;
  // composedPath sees the real field inside web components; e.target would be their host.
  return !isTyping(e.composedPath()[0] ?? e.target);
}

/** Content script side: listen only while a panel is connected. */
export function startPanelLink(readCopy: (e: ClipboardEvent) => PageMessage | null): void {
  const panels = new Set<chrome.runtime.Port>();
  const send = (m: PageMessage) => panels.forEach((p) => p.postMessage(m));
  const onKey = (e: KeyboardEvent) => {
    if (!isQuickKey(e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    send({ type: 'explore' });
  };
  const onCopy = (e: ClipboardEvent) => {
    const m = readCopy(e);
    if (m) send(m);
  };
  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== PANEL_PORT) return;
    if (panels.size === 0) {
      window.addEventListener('keydown', onKey, true);
      // Not capturing: the page's own copy handlers go first, so we see what they put there.
      window.addEventListener('copy', onCopy);
    }
    panels.add(port);
    port.onDisconnect.addListener(() => {
      panels.delete(port);
      if (panels.size > 0) return;
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('copy', onCopy);
    });
  });
}

/** Side panel side: stay connected to the window's active tab, across tab switches and reloads. */
export function followActiveTab(onMessage: (m: PageMessage, tabId: number) => void): () => void {
  let port: chrome.runtime.Port | null = null;
  let current: number | undefined;
  let windowId: number | undefined;
  const attach = (tabId: number) => {
    port?.disconnect();
    current = tabId;
    port = chrome.tabs.connect(tabId, { name: PANEL_PORT });
    port.onMessage.addListener((m: PageMessage) => onMessage(m, tabId));
    // Pages without our content script refuse the connection; reading lastError keeps that quiet.
    port.onDisconnect.addListener(() => void chrome.runtime.lastError);
  };
  const onActivated = (info: { tabId: number; windowId: number }) => {
    if (info.windowId === windowId) attach(info.tabId);
  };
  const onUpdated = (tabId: number, info: { status?: string }) => {
    if (tabId === current && info.status === 'complete') attach(tabId);
  };
  void chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
    windowId = tab?.windowId;
    if (tab?.id !== undefined && current === undefined) attach(tab.id);
  });
  chrome.tabs.onActivated.addListener(onActivated);
  chrome.tabs.onUpdated.addListener(onUpdated);
  return () => {
    chrome.tabs.onActivated.removeListener(onActivated);
    chrome.tabs.onUpdated.removeListener(onUpdated);
    port?.disconnect();
  };
}
