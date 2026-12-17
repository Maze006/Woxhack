/// <reference types="chrome" />
/**
 * One choice for both shells. The web app keeps its settings in localStorage (+ local machine
 * preferences); on STEMSense's own pages the content script syncs settings both ways between the
 * site and extension storage so the user never has to repeat onboarding in either place.
 * No React or core runtime imports here: this is bundled into the content script.
 */
import type { SettingsStorage } from '../core/settings';

/** Same key as SETTINGS_KEY in core/settings (checked by a test). */
export const SYNC_KEY = 'stemsense.settings.v1';
const SAVED_EVENT = 'stemsense:settings-saved';
const EXTERNAL_EVENT = 'stemsense:settings-external';
/** The last text copied from the site, so reloading it doesn't undo changes made in the panel. */
const COPIED_KEY = 'stemsense.settings.copied';
const LOCAL_PREFS_URL = 'http://127.0.0.1:8000/preferences';

/** Only STEMSense's own pages may exchange settings with the extension. */
export function isStemSenseSite(url: string): boolean {
  const u = new URL(url);
  if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') {
    return u.port === '5173' || u.port === '5174' || u.port === '4173' || u.port === '8000';
  }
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

/**
 * Copy the extension's saved settings back to the site when the site hasn't chosen a profile yet
 * or when the user updates settings in the extension while the site is open.
 */
export async function pullExtensionSettingsToSite(storage: Storage = localStorage, force = false): Promise<boolean> {
  const r = await chrome.storage.sync.get(SYNC_KEY);
  const ext = r[SYNC_KEY] as Record<string, unknown> | undefined;
  if (!ext || typeof ext !== 'object' || ext.profile == null) return false;
  if (!force) {
    const raw = storage.getItem(SYNC_KEY);
    if (raw) {
      try {
        const cur = JSON.parse(raw) as Record<string, unknown>;
        if (cur && typeof cur === 'object' && cur.profile != null) return false;
      } catch {
        /* overwrite damaged data */
      }
    }
  }
  const serialized = JSON.stringify(ext);
  if (storage.getItem(SYNC_KEY) === serialized) return false;
  storage.setItem(SYNC_KEY, serialized);
  await chrome.storage.local.set({ [COPIED_KEY]: serialized });
  document.dispatchEvent(new Event(EXTERNAL_EVENT));
  return true;
}

export function startSiteSync(): void {
  if (!isStemSenseSite(location.href)) return;
  const syncInitial = async () => {
    const pulled = await pullExtensionSettingsToSite().catch(() => false);
    if (!pulled) await copySiteSettings().catch(() => undefined);
  };
  void syncInitial();
  document.addEventListener(SAVED_EVENT, () => void copySiteSettings().catch(() => undefined));
  chrome.storage.onChanged?.addListener((changes, area) => {
    if (area === 'sync' && changes[SYNC_KEY]?.newValue) {
      void pullExtensionSettingsToSite(localStorage, true).catch(() => undefined);
    }
  });
}

function isExtensionRuntime(): boolean {
  return globalThis.location?.protocol === 'chrome-extension:';
}

/** Side panel settings live in extension storage (with local-machine fallback in real extension runtime). */
export const chromeBackend: SettingsStorage = {
  async load() {
    const r = await chrome.storage.sync.get(SYNC_KEY);
    const stored = (r[SYNC_KEY] as Awaited<ReturnType<SettingsStorage['load']>>) ?? null;
    if (stored && stored.profile != null) return stored;
    if (isExtensionRuntime() && typeof globalThis.fetch === 'function') {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 500);
      try {
        const resp = await fetch(LOCAL_PREFS_URL, { signal: ctrl.signal });
        if (resp.ok) {
          const remote = (await resp.json()) as Record<string, unknown>;
          if (remote && typeof remote === 'object' && remote.profile != null) {
            await chrome.storage.sync.set({ [SYNC_KEY]: remote });
            return remote as Awaited<ReturnType<SettingsStorage['load']>>;
          }
        }
      } catch {
        /* local service not running */
      } finally {
        clearTimeout(timer);
      }
    }
    return stored;
  },
  async save(s) {
    await chrome.storage.sync.set({ [SYNC_KEY]: s });
    if (isExtensionRuntime() && typeof globalThis.fetch === 'function') {
      fetch(LOCAL_PREFS_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(s),
      }).catch(() => undefined);
    }
  },
};

/** Call back when the stored settings change, from the site or another panel. */
export function onStoredSettingsChange(listener: () => void): void {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes[SYNC_KEY]) listener();
  });
}
