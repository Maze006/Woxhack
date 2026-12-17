/**
 * Speech engine (plan.md §6.1). Two output modes:
 *  - 'voice': our own text-to-speech through the Web Speech API.
 *  - 'screenreader': silent; text goes to the aria-live announcer so NVDA/JAWS read it
 *    in the user's own voice (avoids two voices talking at once).
 */
import type { Announcer } from './live-region';
import type { Settings } from './settings';

export function speechSupported(): boolean {
  return typeof globalThis.speechSynthesis !== 'undefined' && typeof globalThis.SpeechSynthesisUtterance !== 'undefined';
}

/** Split long text into sentence-sized chunks: Chrome stops long utterances after ~15 s. */
export function chunkText(text: string, max = 180): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  if (clean.length <= max) return [clean];
  const sentences = clean.match(/[^.!?;:]+[.!?;:]*\s*/g) ?? [clean];
  const out: string[] = [];
  let cur = '';
  const pushWords = (s: string) => {
    // A single sentence longer than max: split on commas, then on spaces.
    const parts = s.split(/(?<=,)\s+/);
    for (const p of parts) {
      if ((cur + ' ' + p).trim().length <= max) cur = (cur + ' ' + p).trim();
      else {
        if (cur) out.push(cur);
        if (p.length <= max) cur = p;
        else {
          cur = '';
          for (const w of p.split(' ')) {
            if ((cur + ' ' + w).trim().length > max) {
              if (cur) out.push(cur);
              cur = w;
            } else cur = (cur + ' ' + w).trim();
          }
        }
      }
    }
  };
  for (const s of sentences) {
    const t = s.trim();
    if (!t) continue;
    if ((cur + ' ' + t).trim().length <= max) cur = (cur + ' ' + t).trim();
    else if (t.length <= max) {
      if (cur) out.push(cur);
      cur = t;
    } else pushWords(t);
  }
  if (cur) out.push(cur);
  return out;
}

/** Rank voices: a natural/online English voice beats a robotic local one. */
export function pickVoice(voices: SpeechSynthesisVoice[], preferredURI: string): SpeechSynthesisVoice | null {
  if (voices.length === 0) return null;
  if (preferredURI) {
    const v = voices.find((x) => x.voiceURI === preferredURI);
    if (v) return v;
  }
  const lang = (globalThis.navigator?.language ?? 'en-US').toLowerCase();
  const score = (v: SpeechSynthesisVoice) => {
    let s = 0;
    const vl = v.lang.toLowerCase().replace('_', '-');
    if (vl.startsWith('en')) s += 10;
    if (vl === lang) s += 3;
    if (/natural/i.test(v.name)) s += 8;
    if (/online|neural|google/i.test(v.name)) s += 4;
    if (v.localService) s += 1; // works offline
    if (v.default) s += 1;
    return s;
  };
  return [...voices].sort((a, b) => score(b) - score(a))[0];
}

export interface SpeechListener {
  (speaking: boolean): void;
}

export class SpeechEngine {
  private announcer: Announcer;
  private getSettings: () => Settings;
  private voices: SpeechSynthesisVoice[] = [];
  /** Keep references so Chrome doesn't garbage-collect utterances mid-speech (drops onend). */
  private live = new Set<SpeechSynthesisUtterance>();
  private listeners = new Set<SpeechListener>();
  private voicesListeners = new Set<() => void>();

  constructor(announcer: Announcer, getSettings: () => Settings) {
    this.announcer = announcer;
    this.getSettings = getSettings;
    if (speechSupported()) {
      const load = () => {
        this.voices = globalThis.speechSynthesis.getVoices();
        for (const l of this.voicesListeners) l();
      };
      load();
      globalThis.speechSynthesis.addEventListener?.('voiceschanged', load);
    }
  }

  getVoices(): SpeechSynthesisVoice[] {
    return this.voices;
  }

  onVoicesChanged(l: () => void): () => void {
    this.voicesListeners.add(l);
    return () => this.voicesListeners.delete(l);
  }

  onSpeakingChange(l: SpeechListener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  /** Speak now, interrupting anything already being said. */
  speak(text: string): void {
    this.say(text, true);
  }

  /** Speak after whatever is currently queued. */
  speakQueued(text: string): void {
    this.say(text, false);
  }

  stop(): void {
    if (speechSupported()) globalThis.speechSynthesis.cancel();
    this.live.clear();
    this.emit(false);
  }

  private say(text: string, interrupt: boolean): void {
    const t = text.trim();
    if (!t) return;
    const s = this.getSettings();
    if (s.outputMode === 'screenreader' || !speechSupported()) {
      this.announcer.announce(t, 'polite');
      return;
    }
    const synth = globalThis.speechSynthesis;
    if (interrupt) {
      synth.cancel();
      this.live.clear();
    }
    const voice = pickVoice(this.voices, s.voiceURI);
    for (const chunk of chunkText(t)) {
      const u = new SpeechSynthesisUtterance(chunk);
      if (voice) {
        u.voice = voice;
        u.lang = voice.lang;
      }
      u.rate = s.rate;
      u.pitch = s.pitch;
      u.onstart = () => this.emit(true);
      const done = () => {
        this.live.delete(u);
        if (this.live.size === 0) this.emit(false);
      };
      u.onend = done;
      u.onerror = done;
      this.live.add(u);
      synth.speak(u);
    }
    // Chrome sometimes leaves the queue paused after a cancel; make sure it runs.
    if (synth.paused) synth.resume();
  }

  private emit(speaking: boolean) {
    for (const l of this.listeners) l(speaking);
  }
}
