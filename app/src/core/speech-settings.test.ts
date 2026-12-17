import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, memoryBackend, sanitize, SettingsStore } from './settings';
import { chunkText, pickVoice } from './speech';

describe('settings', () => {
  it('sanitizes bad stored data back to defaults and clamps ranges', () => {
    expect(sanitize(null)).toEqual(DEFAULT_SETTINGS);
    const s = sanitize({ rate: 99, outputMode: 'loud' as never, verbosity: 'verbose', earconVolume: -1 } as never);
    expect(s.rate).toBe(2.5);
    expect(s.outputMode).toBe('voice');
    expect(s.verbosity).toBe('verbose');
    expect(s.earconVolume).toBe(0);
  });

  it('persists through the storage backend and notifies subscribers', async () => {
    const backend = memoryBackend({ rate: 1.5 });
    const store = new SettingsStore(backend);
    await store.whenReady();
    expect(store.get().rate).toBe(1.5);
    let calls = 0;
    const unsub = store.subscribe(() => calls++);
    store.set({ ndMode: true });
    expect(calls).toBe(1);
    expect((await backend.load())?.ndMode).toBe(true);
    unsub();
  });
});

describe('speech helpers', () => {
  it('keeps short text whole and splits long text under the limit', () => {
    expect(chunkText('  Hello   world. ')).toEqual(['Hello world.']);
    const long = Array.from({ length: 30 }, (_, i) => `Sentence number ${i} is here.`).join(' ');
    const chunks = chunkText(long, 100);
    expect(chunks.length).toBeGreaterThan(5);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(100);
    expect(chunks.join(' ')).toBe(long);
  });

  it('splits a single huge sentence on commas and spaces', () => {
    const s = Array.from({ length: 60 }, (_, i) => `item${i}`).join(', ');
    const chunks = chunkText(s, 50);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(50);
    expect(chunks.join(' ').replace(/\s+/g, ' ')).toBe(s);
  });

  it('prefers natural English voices, but honours an explicit choice', () => {
    const v = (name: string, lang: string, extra: Partial<SpeechSynthesisVoice> = {}) =>
      ({ name, lang, voiceURI: name, localService: true, default: false, ...extra }) as SpeechSynthesisVoice;
    const voices = [v('Hindi', 'hi-IN'), v('Microsoft David', 'en-US'), v('Microsoft Aria Online (Natural)', 'en-US', { localService: false })];
    expect(pickVoice(voices, '')?.name).toBe('Microsoft Aria Online (Natural)');
    expect(pickVoice(voices, 'Hindi')?.name).toBe('Hindi');
    expect(pickVoice(voices, '', true)?.name).toBe('Microsoft David');
    expect(pickVoice(voices, 'Hindi', true)?.name).toBe('Hindi');
    expect(pickVoice([], '')).toBeNull();
  });
});
