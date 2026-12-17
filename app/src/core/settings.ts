/**
 * User settings, persisted through a pluggable storage backend so the web app can use
 * localStorage and the extension can use chrome.storage (plan.md §6.10).
 */
import { useSyncExternalStore } from 'react';
import type { Verbosity } from './navnode';
import type { Profile } from './profile';

export type OutputMode = 'voice' | 'screenreader';
export type Theme = 'auto' | 'light' | 'dark';

export interface Settings {
  /** What the user picked on the start page; null until they have chosen. */
  profile: Profile | null;
  /** 'voice' = our TTS speaks; 'screenreader' = silent, text goes to aria-label + live region. */
  outputMode: OutputMode;
  /** Speech rate, 0.5–2.5. */
  rate: number;
  /** Speech pitch, 0.5–1.5. */
  pitch: number;
  /** SpeechSynthesisVoice.voiceURI, or '' for automatic choice. */
  voiceURI: string;
  verbosity: Verbosity;
  earcons: boolean;
  /** 0–1. */
  earconVolume: number;
  mathStyle: 'clearspeak' | 'mathspeak';
  /** Neurodivergent mode (plan.md §6.7). */
  ndMode: boolean;
  ndFont: 'atkinson' | 'opendyslexic' | 'system';
  ndCream: boolean;
  theme: Theme;
  /** Speak position ("2 of 5") on focus. */
  announcePosition: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  profile: null,
  outputMode: 'voice',
  rate: 1,
  pitch: 1,
  voiceURI: '',
  verbosity: 'normal',
  earcons: true,
  earconVolume: 0.4,
  mathStyle: 'clearspeak',
  ndMode: false,
  ndFont: 'atkinson',
  ndCream: false,
  theme: 'auto',
  announcePosition: true,
};

export interface SettingsStorage {
  load(): Promise<Partial<Settings> | null>;
  save(settings: Settings): Promise<void>;
}

export const SETTINGS_KEY = 'stemsense.settings.v1';
/** Fired on `document` after the web app saves, so the extension's content script can copy it. */
export const SETTINGS_SAVED_EVENT = 'stemsense:settings-saved';

export const localStorageBackend: SettingsStorage = {
  async load() {
    try {
      const raw = globalThis.localStorage?.getItem(SETTINGS_KEY);
      return raw ? (JSON.parse(raw) as Partial<Settings>) : null;
    } catch {
      return null;
    }
  },
  async save(s) {
    try {
      globalThis.localStorage?.setItem(SETTINGS_KEY, JSON.stringify(s));
      globalThis.document?.dispatchEvent(new Event(SETTINGS_SAVED_EVENT));
    } catch {
      /* storage full or blocked: settings simply don't persist */
    }
  },
};

export function memoryBackend(initial: Partial<Settings> | null = null): SettingsStorage {
  let stored = initial;
  return {
    async load() {
      return stored;
    },
    async save(s) {
      stored = { ...s };
    },
  };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Drop unknown keys and wrong types so a corrupted store can never break the app. */
export function sanitize(raw: Partial<Settings> | null | undefined): Settings {
  const s: Settings = { ...DEFAULT_SETTINGS };
  if (!raw || typeof raw !== 'object') return s;
  const pick = <K extends keyof Settings>(k: K, ok: (v: unknown) => boolean) => {
    if (k in raw && ok(raw[k])) s[k] = raw[k] as Settings[K];
  };
  const oneOf = (...vals: unknown[]) => (v: unknown) => vals.includes(v);
  const isNum = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  const isBool = (v: unknown) => typeof v === 'boolean';
  pick('profile', oneOf(null, 'listen', 'reading', 'steps'));
  pick('outputMode', oneOf('voice', 'screenreader'));
  pick('rate', isNum);
  pick('pitch', isNum);
  pick('voiceURI', (v) => typeof v === 'string');
  pick('verbosity', oneOf('brief', 'normal', 'verbose'));
  pick('earcons', isBool);
  pick('earconVolume', isNum);
  pick('mathStyle', oneOf('clearspeak', 'mathspeak'));
  pick('ndMode', isBool);
  pick('ndFont', oneOf('atkinson', 'opendyslexic', 'system'));
  pick('ndCream', isBool);
  pick('theme', oneOf('auto', 'light', 'dark'));
  pick('announcePosition', isBool);
  s.rate = clamp(s.rate, 0.5, 2.5);
  s.pitch = clamp(s.pitch, 0.5, 1.5);
  s.earconVolume = clamp(s.earconVolume, 0, 1);
  return s;
}

type Listener = () => void;

export class SettingsStore {
  private state: Settings = { ...DEFAULT_SETTINGS };
  private listeners = new Set<Listener>();
  private backend: SettingsStorage;
  private ready: Promise<void>;

  constructor(backend: SettingsStorage) {
    this.backend = backend;
    this.ready = this.reload();
  }

  /** Read the stored settings again, e.g. after another page changed them. */
  async reload(): Promise<void> {
    this.state = sanitize(await this.backend.load());
    this.emit();
  }

  whenReady(): Promise<void> {
    return this.ready;
  }

  get(): Settings {
    return this.state;
  }

  set(patch: Partial<Settings>): void {
    this.state = sanitize({ ...this.state, ...patch });
    this.emit();
    void this.backend.save(this.state);
  }

  subscribe = (l: Listener): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  private emit() {
    for (const l of this.listeners) l();
  }
}

export function useSettings(store: SettingsStore): Settings {
  return useSyncExternalStore(store.subscribe, () => store.get(), () => store.get());
}
