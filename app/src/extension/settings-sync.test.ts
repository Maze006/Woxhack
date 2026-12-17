import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SETTINGS_KEY, SETTINGS_SAVED_EVENT, SettingsStore, localStorageBackend, sanitize, DEFAULT_SETTINGS } from '../core/settings';
import { profileSettings } from '../core/profile';
import { SYNC_KEY, chromeBackend, isStemSenseSite, syncSettings } from './settings-sync';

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
    expect(await syncSettings()).toBe('extension');
    const s = sanitize(await chromeBackend.load());
    expect(s.profile).toBe('steps');
    expect(s.outputMode).toBe('screenreader');
  });

  const at = (savedAt: number, p: 'listen' | 'reading' | 'steps') => ({ ...DEFAULT_SETTINGS, ...profileSettings(p, true), savedAt });
  const both = async () => [sanitize(await localStorageBackend.load()).profile, sanitize(await chromeBackend.load()).profile];

  it('keeps the newest choice on both sides, whichever side it was made on', async () => {
    await localStorageBackend.save(at(1, 'steps'));
    await chromeBackend.save(at(2, 'reading'));
    expect(await syncSettings()).toBe('site');
    expect(await both()).toEqual(['reading', 'reading']);
    await localStorageBackend.save(at(3, 'listen'));
    expect(await syncSettings()).toBe('extension');
    expect(await both()).toEqual(['listen', 'listen']);
    expect(await syncSettings()).toBeNull();
  });

  it('never lets an unchosen default replace a choice', async () => {
    await chromeBackend.save({ ...DEFAULT_SETTINGS, savedAt: 9 });
    await localStorageBackend.save(at(1, 'steps'));
    expect(await syncSettings()).toBe('extension');
    expect(await both()).toEqual(['steps', 'steps']);
  });

  it('stamps every change, so settings other than the mode travel too', async () => {
    const store = new SettingsStore(chromeBackend);
    await store.whenReady();
    store.set({ ...profileSettings('reading', true) });
    store.set({ ndFont: 'opendyslexic', rate: 1.3 });
    await syncSettings();
    expect(sanitize(await localStorageBackend.load())).toMatchObject({ profile: 'reading', ndFont: 'opendyslexic', rate: 1.3 });
  });

  it('ignores damaged or missing data', async () => {
    expect(await syncSettings()).toBeNull();
    localStorage.setItem(SETTINGS_KEY, '{oops');
    expect(await syncSettings()).toBeNull();
    expect(sync.data).toEqual({});
  });

  it('only trusts its own pages', () => {
    for (const ok of ['http://localhost:5173/', 'http://127.0.0.1:4173/x', 'https://maze006.github.io/Woxhack/']) expect(isStemSenseSite(ok)).toBe(true);
    for (const no of ['https://example.com/', 'http://localhost:3000/', 'https://maze006.github.io/other/', 'https://maze006.github.io.evil.com/Woxhack/'])
      expect(isStemSenseSite(no)).toBe(false);
  });

  it('restores extension preferences into the site when the site has no saved profile yet', async () => {
    await chromeBackend.save({ ...DEFAULT_SETTINGS, ...profileSettings('listen', true), rate: 1.4 });
    expect(await syncSettings()).toBe('site');
    const loaded = sanitize(await localStorageBackend.load());
    expect(loaded.profile).toBe('listen');
    expect(loaded.rate).toBe(1.4);
  });
});
