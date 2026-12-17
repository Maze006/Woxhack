import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SETTINGS_KEY, SETTINGS_SAVED_EVENT, localStorageBackend, sanitize, DEFAULT_SETTINGS } from '../core/settings';
import { profileSettings } from '../core/profile';
import { SYNC_KEY, chromeBackend, copySiteSettings, isStemSenseSite, pullExtensionSettingsToSite } from './settings-sync';

function area() {
  const data: Record<string, unknown> = {};
  return { data, get: async (k: string) => (k in data ? { [k]: data[k] } : {}), set: async (v: object) => void Object.assign(data, v) };
}

describe('sharing settings with the extension', () => {
  let sync: ReturnType<typeof area>;
  beforeEach(() => {
    localStorage.clear();
    sync = area();
    vi.stubGlobal('chrome', { storage: { sync, local: area() } });
  });

  it('uses the same storage key as the web app', () => expect(SYNC_KEY).toBe(SETTINGS_KEY));

  it('copies a choice made on the site into the side panel settings', async () => {
    const saved = vi.fn();
    document.addEventListener(SETTINGS_SAVED_EVENT, saved, { once: true });
    await localStorageBackend.save({ ...DEFAULT_SETTINGS, ...profileSettings('steps', false) });
    expect(saved).toHaveBeenCalledOnce();
    expect(await copySiteSettings()).toBe(true);
    const s = sanitize(await chromeBackend.load());
    expect(s.profile).toBe('steps');
    expect(s.outputMode).toBe('screenreader');
  });

  it('does not undo a later change made in the panel when the site is only reloaded', async () => {
    await localStorageBackend.save({ ...DEFAULT_SETTINGS, ...profileSettings('steps', true) });
    await copySiteSettings();
    await chromeBackend.save({ ...DEFAULT_SETTINGS, ...profileSettings('reading', true) });
    expect(await copySiteSettings()).toBe(false);
    expect(sanitize(await chromeBackend.load()).profile).toBe('reading');
  });

  it('ignores damaged or missing data', async () => {
    expect(await copySiteSettings()).toBe(false);
    localStorage.setItem(SETTINGS_KEY, '{oops');
    expect(await copySiteSettings()).toBe(false);
    expect(sync.data).toEqual({});
  });

  it('only trusts its own pages', () => {
    for (const ok of ['http://localhost:5173/', 'http://127.0.0.1:4173/x', 'https://maze006.github.io/Woxhack/']) expect(isStemSenseSite(ok)).toBe(true);
    for (const no of ['https://example.com/', 'http://localhost:3000/', 'https://maze006.github.io/other/', 'https://maze006.github.io.evil.com/Woxhack/'])
      expect(isStemSenseSite(no)).toBe(false);
  });

  it('restores extension preferences into the site when the site has no saved profile yet', async () => {
    await chromeBackend.save({ ...DEFAULT_SETTINGS, ...profileSettings('listen', true), rate: 1.4 });
    expect(await pullExtensionSettingsToSite()).toBe(true);
    const loaded = sanitize(await localStorageBackend.load());
    expect(loaded.profile).toBe('listen');
    expect(loaded.rate).toBe(1.4);
  });
});
