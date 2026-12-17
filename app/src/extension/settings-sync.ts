/// <reference types="chrome" />
/**
 * One choice for both shells. The web app keeps its settings in the page's localStorage; on
 * STEMSense's own pages the content script copies them to extension storage, where the side
 * panel reads them. No React or core imports here: this is bundled into the content script.
 */
import type { SettingsStorage } from '../core/settings';

/** Same key as SETTINGS_KEY in core/settings (checked by a test). */
export const SYNC_KEY = 'stemsense.settings.v1';
const SAVED_EVENT = 'stemsense:settings-saved';
/** The last text copied from the site, so reloading it doesn't undo changes made in the panel. */
const COPIED_KEY = 'stemsense.settings.copied';

/** Only STEMSense's own pages may change the extension's settings. */
export function isStemSenseSite(url: string): boolean {
  const u = new URL(url);
  if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') return u.port === '5173' || u.port === '4173';
  return u.protocol === 'https:' && u.hostname === 'maze006.github.io' && /^\/Woxhack(\/|$)/i.test(u.pathname);
}

/** Copy the site's saved settings to the extension if they are new. Returns whether it did. */
export async function copySiteSettings(storage: Storage = localStorage): Promise<boolean> {
  const text = storage.getItem(SYNC_KEY);
  if (!text) return false;
  const copied = await chrome.storage.local.get(COPIED_KEY);
  if (copied[COPIED_KEY] === text) return false;
  let settings: unknown;
  try {
    settings = JSON.parse(text);
  } catch {
    return false;
  }
  if (!settings || typeof settings !== 'object') return false;
  await chrome.storage.sync.set({ [SYNC_KEY]: settings });
  await chrome.storage.local.set({ [COPIED_KEY]: text });
  return true;
}

export function startSiteSync(): void {
  if (!isStemSenseSite(location.href)) return;
  const copy = () => void copySiteSettings().catch(() => undefined);
  copy();
  document.addEventListener(SAVED_EVENT, copy);
}

/** Side panel settings live in extension storage. Unknown or damaged values are dropped on load. */
export const chromeBackend: SettingsStorage = {
  async load() {
    const r = await chrome.storage.sync.get(SYNC_KEY);
    return (r[SYNC_KEY] as Awaited<ReturnType<SettingsStorage['load']>>) ?? null;
  },
  async save(s) {
    await chrome.storage.sync.set({ [SYNC_KEY]: s });
  },
};

/** Call back when the stored settings change, from the site or another panel. */
export function onStoredSettingsChange(listener: () => void): void {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes[SYNC_KEY]) listener();
  });
}
