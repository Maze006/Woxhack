/**
 * The bundle of core services one shell (web app or extension side panel) creates once.
 */
import { Earcons } from './earcons';
import { Announcer } from './live-region';
import { SettingsStore, type SettingsStorage } from './settings';
import { SpeechEngine } from './speech';

export interface CoreServices {
  settings: SettingsStore;
  announcer: Announcer;
  speech: SpeechEngine;
  earcons: Earcons;
  /** Stop speech and every registered sound source (plot playback, simulations). */
  stopAll(): void;
  onStopAll(listener: () => void): () => void;
  destroy(): void;
}

export function createCoreServices(storage: SettingsStorage, doc: Document = document): CoreServices {
  const settings = new SettingsStore(storage);
  const announcer = new Announcer(doc);
  const speech = new SpeechEngine(announcer, () => settings.get());
  const earcons = new Earcons();
  const syncEarcons = () => {
    const s = settings.get();
    earcons.enabled = s.earcons;
    earcons.volume = s.earconVolume;
  };
  syncEarcons();
  const unsub = settings.subscribe(syncEarcons);
  const stopListeners = new Set<() => void>();

  return {
    settings,
    announcer,
    speech,
    earcons,
    stopAll() {
      speech.stop();
      announcer.clear();
      for (const l of stopListeners) {
        try {
          l();
        } catch (e) {
          console.error('stopAll listener failed', e);
        }
      }
    },
    onStopAll(l) {
      stopListeners.add(l);
      return () => stopListeners.delete(l);
    },
    destroy() {
      unsub();
      speech.stop();
      announcer.destroy();
      stopListeners.clear();
    },
  };
}
