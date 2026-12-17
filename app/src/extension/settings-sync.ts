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
const LOCAL_PREFS_URL = 'http://127.0.0.1:8000/preferences';

/** Only STEMSense's own pages may exchange settings with the extension. */
export function isStemSenseSite(url: string): boolean {
  const u = new URL(url);
  if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') {
    return u.port === '5173' || u.port === '5174' || u.port === '4173' || u.port === '8000';
  }
  return u.protocol === 'https:' && u.hostname === 'maze006.github.io' && /^\/Woxhack(\/|$)/i.test(u.pathname);
}

interface Saved extends Record<string, unknown> {
  profile: string;
  savedAt?: number;
}

/** Settings count once a mode was chosen; defaults must never replace a real choice. */
function chosen(v: unknown): Saved | null {
  return v && typeof v === 'object' && (v as Saved).profile != null ? (v as Saved) : null;
}

function readSite(storage: Storage): Saved | null {
  try {
    return chosen(JSON.parse(storage.getItem(SYNC_KEY) ?? 'null'));
  } catch {
    return null;
  }
}

/**
 * Give the site and the extension the same settings: whichever was changed last wins, in both
 * directions, so a choice is only ever made once. Returns which side was updated.
 */
export async function syncSettings(storage: Storage = localStorage): Promise<'site' | 'extension' | null> {
  const ext = chosen((await chrome.storage.sync.get(SYNC_KEY))[SYNC_KEY]);
  // Read after waiting: the user may have changed something meanwhile.
  const site = readSite(storage);
  if (!ext && !site) return null;
  if (ext && site && JSON.stringify(sorted(ext)) === JSON.stringify(sorted(site))) return null;
  if (site && (!ext || (site.savedAt ?? 0) >= (ext.savedAt ?? 0))) {
    await chrome.storage.sync.set({ [SYNC_KEY]: site });
    return 'extension';
  }
  storage.setItem(SYNC_KEY, JSON.stringify(ext));
  document.dispatchEvent(new Event(EXTERNAL_EVENT));
  return 'site';
}

/** Chrome storage returns keys in its own order. */
const sorted = (o: object) => Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1));

export function startSiteSync(): void {
  if (!isStemSenseSite(location.href)) return;
  const sync = () => void syncSettings().catch(() => undefined);
  sync();
  document.addEventListener(SAVED_EVENT, sync);
  chrome.storage.onChanged?.addListener((changes, area) => {
    if (area === 'sync' && changes[SYNC_KEY]) sync();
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
