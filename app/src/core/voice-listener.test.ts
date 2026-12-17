import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isOwnVoice, VoiceListener, type VoiceCommand } from './voice-commands';

const saying = 'Deterministic finite automaton with 3 states, starts at q0, accepting state q0. The next state is decided by the symbol.';

describe('telling the user from our own voice', () => {
  it('lets the user talk over us with a command', () => {
    for (const t of ['previous', 'go inside', 'Repeat.', 'go to q2', 'simulate 1 1 0', 'stop']) expect(isOwnVoice(t, saying, true), t).toBe(false);
  });
  it('drops our own words, also when they arrive just after we finish', () => {
    expect(isOwnVoice('finite automaton with 3 states', saying, true)).toBe(true);
    expect(isOwnVoice('the next state is decided by this symbol', saying, false)).toBe(true);
    expect(isOwnVoice('something half heard about next', saying, true)).toBe(true);
  });
  it('takes everything else when we are quiet', () => {
    for (const t of ['next', 'please go to the next one', 'banana']) expect(isOwnVoice(t, '', false), t).toBe(false);
    expect(isOwnVoice('next', saying, false)).toBe(false);
  });
});

describe('VoiceListener', () => {
  type Rec = { onresult: (e: object) => void; onerror: (e: object) => void; onend: () => void; start: () => void };
  let rec: Rec;
  let starts = 0;
  const cmds: VoiceCommand[] = [];
  const states: Array<[boolean, string?]> = [];
  const hearing = vi.fn();
  const listener = () =>
    new VoiceListener({ onCommand: (c) => cmds.push(c), onState: (on, e) => states.push(e === undefined ? [on] : [on, e]), ignore: () => false, onHearing: hearing });
  beforeEach(() => {
    starts = cmds.length = states.length = 0;
    hearing.mockClear();
    vi.stubGlobal(
      'webkitSpeechRecognition',
      class {
        constructor() {
          rec = this as unknown as Rec;
        }
        start() {
          starts++;
        }
        abort() {}
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());
  const result = (transcript: string, isFinal: boolean) => ({ resultIndex: 0, results: [Object.assign([{ transcript }], { isFinal })] });

  it('shows words while they are heard and acts once, on the final result', () => {
    listener().start();
    rec.onresult(result('nex', false));
    rec.onresult(result(' next', true));
    expect(hearing.mock.calls).toEqual([['nex'], ['next']]);
    expect(cmds).toEqual([{ type: 'key', key: 'ArrowDown', say: 'Next' }]);
  });

  it('explains a blocked or missing microphone and does not restart', () => {
    for (const error of ['not-allowed', 'audio-capture']) {
      starts = states.length = 0;
      listener().start();
      rec.onerror({ error });
      rec.onend();
      expect(states).toHaveLength(2);
      expect(states[1][0]).toBe(false);
      expect(states[1][1]).toMatch(/microphone/);
      expect(starts).toBe(1);
    }
  });

  it('restarts after silence, but gives up when it keeps ending at once', () => {
    listener().start();
    rec.onerror({ error: 'no-speech' });
    rec.onend();
    expect(starts).toBe(2);
    for (let i = 0; i < 6; i++) rec.onend();
    expect(starts).toBe(5);
    expect(states.at(-1)?.[1]).toMatch(/keep stopping/);
  });
});
